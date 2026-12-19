// Attendance: pick the meeting, scan members' QR codes with the camera, or tick people by hand.
import { html } from '../lib/util.js';
import { icon, spinner, avatar, emptyState, kindBadge } from '../ui/kit.js';
import { attKey, expectedFor, meetingSummary } from '../lib/absence.js';
import { searchTokens, matchesTokens } from '../lib/arabic.js';
import { formatTimeAr } from '../lib/dates.js';
import { startScanner, cameraProblem, scanImageFile } from '../lib/qr-scan.js';
import { meetingLabel, byName, profileHref, emptyList } from './common.js';
import { openQuickAdd } from './sheets.js';

const ui = { meetingId: null, q: '', filter: 'todo' };
let wantScan = false;
let sc = null; // the open scanner overlay: { close }

const READY = 'وجّه الكاميرا نحو كود المخدوم';

function pickMeeting({ store }) {
  const list = store.actions.selectableMeetings().filter((m) => m.status !== 'cancelled');
  const chosen = list.find((m) => m.id === ui.meetingId);
  if (chosen) return { meeting: chosen, list };
  const cur = store.actions.currentMeeting();
  return { meeting: (cur && list.find((m) => m.id === cur.id)) || list[0] || null, list };
}

const recOf = (st, meeting, id) => st.attIndex.get(attKey(meeting.id, id));

/** Everyone the meeting expects, plus anyone who came without being expected. */
function poolOf(st, meeting) {
  const expected = expectedFor(meeting, st.members);
  const ids = new Set(expected.map((p) => p.id));
  const extra = st.members.filter((p) => !ids.has(p.id) && st.attIndex.has(attKey(meeting.id, p.id)));
  return [...expected, ...extra];
}

function rowHtml(st, meeting, p) {
  const rec = recOf(st, meeting, p.id);
  const pend = rec?._pending ? html`<span class="muted" title="بانتظار الإرسال">${icon('clock', 15)}</span>` : '';
  let trail;
  const mine = st.can.admin || rec?.by === st.me.email; // servants can only undo their own records
  if (rec?.state === 'present') {
    trail = html`<span class="badge ok">${icon('check', 14)} حاضر</span>${pend}${mine ? html`<button type="button" class="btn sm ghost" data-act="unmark" data-id="${p.id}">إلغاء</button>` : ''}`;
  } else if (rec?.state === 'excused') {
    trail = html`<span class="badge warn">معتذر</span>${pend}<button type="button" class="btn sm primary" data-act="mark" data-id="${p.id}">حضر</button>`;
  } else {
    trail = html`<button type="button" class="btn sm primary" data-act="mark" data-id="${p.id}">حضر</button><button type="button" class="btn sm soft" data-act="excuse" data-id="${p.id}">معتذر</button>`;
  }
  return html`<div class="item">
    <a href="${profileHref(p.id)}" aria-label="ملف ${p.name}">${avatar(p.name)}</a>
    <div class="item-main"><div class="item-title wrap">${p.name} ${kindBadge(p.kind)}</div><div class="item-sub">${p.area || ''}</div></div>
    <div class="item-trail">${trail}</div>
  </div>`;
}

function listHtml(ctx) {
  const { st } = ctx;
  const { meeting } = pickMeeting(ctx);
  if (!meeting) return '';
  const tokens = searchTokens(ui.q);
  let rows;
  if (tokens.length) {
    rows = st.members.filter((p) => matchesTokens(st.search.get(p.id) || '', tokens)).sort(byName);
  } else {
    const pool = poolOf(st, meeting);
    if (ui.filter === 'present') {
      rows = pool.filter((p) => recOf(st, meeting, p.id)?.state === 'present').sort((a, b) => (recOf(st, meeting, b.id).at || 0) - (recOf(st, meeting, a.id).at || 0));
    } else if (ui.filter === 'todo') rows = pool.filter((p) => recOf(st, meeting, p.id)?.state !== 'present').sort(byName);
    else rows = pool.sort(byName);
  }
  const total = rows.length;
  rows = rows.slice(0, 60);
  const add = tokens.length ? html`<button type="button" class="btn soft block" data-act="add-new">${icon('userPlus', 18)} إضافة «${ui.q.trim()}» كشخص جديد</button>` : '';
  if (!rows.length) {
    const msg = tokens.length ? 'لا توجد نتائج مطابقة.' : ui.filter === 'present' ? 'لم يُسجَّل حضور أحد بعد.' : 'تم تسجيل الجميع.';
    return html`<div class="card">${emptyList(msg)}</div>${add}`;
  }
  return html`<div class="list card">${rows.map((p) => rowHtml(st, meeting, p))}</div>
    ${total > rows.length ? html`<p class="hint">يعرض أول ${rows.length} من ${total}. اكتب في البحث لتضييق النتائج.</p>` : ''}${add}`;
}

// ---------- feedback ----------
let audio = null;
function beep(good) {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.frequency.value = good ? 880 : 300;
    g.gain.value = 0.07;
    o.connect(g);
    g.connect(audio.destination);
    o.start();
    o.stop(audio.currentTime + (good ? 0.09 : 0.22));
  } catch (_) {
    /* sound is optional */
  }
}
const buzz = (p) => {
  try {
    navigator.vibrate?.(p);
  } catch (_) {
    /* optional */
  }
};

// ---------- scanner overlay ----------
function openScanner(ctx) {
  if (sc) return;
  const { meeting } = pickMeeting(ctx);
  if (!meeting) return ctx.toast('لا يوجد لقاء مفتوح لتسجيل الحضور', { kind: 'bad' });
  const { st } = ctx;

  const el = document.createElement('div');
  el.className = 'scanner';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'مسح كود الحضور');
  el.innerHTML = String(html`
    <video muted playsinline></video>
    <div class="scan-top">
      <button type="button" class="icon-btn" style="color:#fff" data-s="close" aria-label="إغلاق">${icon('x')}</button>
      <div class="grow"><b>${meetingLabel(meeting, st.today)}</b><div class="small" data-s="count"></div></div>
      <button type="button" class="icon-btn" style="color:#fff" data-s="torch" aria-label="الفلاش" hidden>${icon('flash')}</button>
    </div>
    <div class="scan-frame" data-s="frame"></div>
    <div class="scan-msg" data-s="msg">جارٍ تشغيل الكاميرا...</div>
    <div class="scan-bottom">
      <div class="scan-result" data-s="result">${READY}</div>
      <div class="cluster" style="justify-content:center">
        <button type="button" class="btn soft" data-s="manual">${icon('search', 18)} بحث يدوي</button>
        <label class="btn soft">${icon('qr', 18)} من صورة<input type="file" accept="image/*" capture="environment" data-s="file" hidden></label>
      </div>
    </div>`);
  const q = (name) => el.querySelector(`[data-s="${name}"]`);
  let engine = null;
  let torchOn = false;
  let timer = 0;
  let closed = false;

  const updateCount = () => {
    const s = meetingSummary(meeting, st.members, st.attIndex);
    q('count').textContent = `${s.present} حاضر من ${s.expected}`;
  };
  const show = (kind, title, sub = '', who = null) => {
    clearTimeout(timer);
    q('frame').className = `scan-frame ${kind}`;
    q('result').className = `scan-result ${kind}`;
    q('result').innerHTML = String(html`${who ? avatar(who.name, 40) : ''}<div><div>${title}</div>${sub ? html`<div class="small" style="opacity:.92;font-weight:500">${sub}</div>` : ''}</div>`);
    timer = setTimeout(() => {
      q('frame').className = 'scan-frame';
      q('result').className = 'scan-result';
      q('result').textContent = READY;
    }, 3200);
  };

  const onCode = (text) => {
    const res = ctx.store.actions.markByQr(meeting.id, text);
    const who = res.member;
    const sub = who ? (who.kind === 'servant' ? 'خادم' : who.area || '') : '';
    switch (res.status) {
      case 'created':
      case 'updated':
        beep(true);
        buzz(70);
        show('ok', `تم تسجيل حضور ${who.name}`, sub, who);
        break;
      case 'duplicate': {
        beep(false);
        buzz([40, 60, 40]);
        const when = res.record?.at ? `الساعة ${formatTimeAr(res.record.at)}` : '';
        const by = res.record?.byName ? ` · بواسطة ${res.record.byName}` : '';
        show('warn', `${who.name} مسجَّل بالفعل`, when + by, who);
        break;
      }
      case 'moved':
        beep(false);
        buzz([40, 60, 40]);
        show('warn', `${who.name} انتقل لخدمة أخرى`, 'لا يُسجَّل حضوره هنا، فكارته يعمل في خدمته الجديدة', who);
        break;
      case 'unknown':
        beep(false);
        show('bad', 'هذا الكود غير مسجَّل في الخدمة', 'قد يكون كوداً قديماً أو لشخص محذوف');
        break;
      case 'foreign':
        beep(false);
        show('bad', 'هذا ليس كود حضور تابعاً للخدمة');
        break;
      default:
        show('bad', 'تعذّر تسجيل الحضور', 'تأكد أن اللقاء غير ملغي');
    }
    updateCount();
  };

  const onPop = () => close(true);
  const onKey = (e) => e.key === 'Escape' && close();
  function close(fromPop = false) {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    engine?.stop();
    el.remove();
    window.removeEventListener('popstate', onPop);
    document.removeEventListener('keydown', onKey);
    document.body.classList.remove('noscroll');
    sc = null;
    if (!fromPop && history.state?.scanner) history.back();
    ctx.rerender();
  }
  sc = { close };

  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-s]');
    if (!b) return;
    const act = b.dataset.s;
    if (act === 'close' || act === 'manual') close();
    else if (act === 'torch' && engine) {
      torchOn = !torchOn;
      if (!(await engine.setTorch(torchOn))) torchOn = false;
    }
  });
  q('file').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const text = await scanImageFile(f);
      if (text) onCode(text);
      else show('bad', 'لم يتم العثور على كود في الصورة', 'جرّب صورة أوضح وأقرب');
    } catch (_) {
      show('bad', 'تعذّرت قراءة الصورة');
    }
  });

  document.getElementById('overlays').appendChild(el);
  document.body.classList.add('noscroll');
  history.pushState({ scanner: 1 }, '');
  window.addEventListener('popstate', onPop);
  document.addEventListener('keydown', onKey);
  updateCount();

  (async () => {
    try {
      engine = await startScanner({ video: el.querySelector('video'), onCode });
      if (closed) return engine.stop();
      q('msg').textContent = '';
      q('torch').hidden = !engine.supportsTorch;
    } catch (err) {
      q('msg').textContent = cameraProblem(err);
    }
  })();
}

// ---------- view ----------
export default {
  title: 'الحضور',

  enter({ params }) {
    ui.q = '';
    ui.filter = 'todo';
    wantScan = params.scan === '1';
    if (params.meeting) ui.meetingId = params.meeting;
  },

  render(ctx) {
    const { st, can } = ctx;
    if (!st.loaded.members || !st.loaded.meetings) return spinner();
    const { meeting, list } = pickMeeting(ctx);
    if (!meeting) {
      return html`<div class="stack">${emptyState('calendar', 'لا يوجد لقاء لتسجيل الحضور', can.manageMeetings ? 'افتح لقاء اليوم لتبدأ.' : 'اطلب من الإدارة فتح لقاء اليوم.')}
        ${can.manageMeetings ? html`<button type="button" class="btn primary block" data-act="open-today">${icon('calendar', 18)} فتح لقاء اليوم</button>` : ''}</div>`;
    }
    const sum = meetingSummary(meeting, st.members, st.attIndex);
    const pool = poolOf(st, meeting);
    const nPresent = pool.filter((p) => recOf(st, meeting, p.id)?.state === 'present').length;
    const pct = sum.expected ? Math.min(100, Math.round((sum.present / sum.expected) * 100)) : 0;
    const seg = [
      ['todo', `لم يحضروا (${pool.length - nPresent})`],
      ['present', `الحاضرون (${nPresent})`],
      ['all', 'الكل'],
    ];
    return html`<div class="stack">
      <select id="meetingSel" class="select" data-ch="meeting" aria-label="اللقاء">
        ${list.map((m) => html`<option value="${m.id}" ${m.id === meeting.id ? 'selected' : ''}>${meetingLabel(m, st.today)}</option>`)}
      </select>
      ${meeting.date > st.today ? html`<div class="banner warn">${icon('info')}<div class="grow">هذا اللقاء بعد اليوم. تأكد أنك اخترت اللقاء الصحيح.</div></div>` : ''}
      <section class="card pad stack">
        <div class="between"><span><b style="font-size:1.8rem;line-height:1">${sum.present}</b> <span class="muted">حاضر من ${sum.expected}</span></span>${sum.excused ? html`<span class="badge warn">${sum.excused} معتذر</span>` : ''}</div>
        <div class="progress"><i style="width:${pct}%"></i></div>
        <button type="button" class="btn primary lg block" data-act="scan">${icon('scan', 22)} مسح QR بالكاميرا</button>
      </section>
      <div class="search">${icon('search', 20)}<input id="q" class="input" data-in="search" type="search" inputmode="search" autocomplete="off" placeholder="بحث بالاسم أو الموبايل لتسجيل الحضور يدوياً" value="${ui.q}"></div>
      <div class="seg" role="tablist">${seg.map(([id, label]) => html`<button type="button" class="${ui.filter === id ? 'on' : ''}" data-act="filter" data-v="${id}">${label}</button>`)}</div>
      <div id="list" class="stack">${listHtml(ctx)}</div>
      <button type="button" class="btn ghost block" data-act="add-new-blank">${icon('userPlus', 20)} إضافة شخص جديد</button>
    </div>`;
  },

  after(ctx) {
    if (wantScan && ctx.st.loaded.members && ctx.st.loaded.meetings) {
      wantScan = false;
      openScanner(ctx);
    }
  },

  inputs: {
    // Only the list is redrawn while typing, so the keyboard and caret are never disturbed.
    search(ctx, el) {
      ui.q = el.value;
      const box = document.getElementById('list');
      if (box) box.innerHTML = String(listHtml(ctx));
    },
  },

  changes: {
    meeting(ctx, el) {
      ui.meetingId = el.value;
      ctx.rerender();
    },
  },

  actions: {
    scan: (ctx) => openScanner(ctx),
    filter(ctx, el) {
      ui.filter = el.dataset.v;
      ctx.rerender();
    },
    mark(ctx, el) {
      const { meeting } = pickMeeting(ctx);
      const res = ctx.store.actions.markAttendance({ meetingId: meeting.id, memberId: el.dataset.id, state: 'present', method: 'manual' });
      if (res.status === 'error') ctx.toast('تعذّر تسجيل الحضور', { kind: 'bad' });
      else if (res.status === 'duplicate') ctx.toast(`${res.member.name} مسجَّل بالفعل`);
    },
    excuse(ctx, el) {
      const { meeting } = pickMeeting(ctx);
      ctx.store.actions.markAttendance({ meetingId: meeting.id, memberId: el.dataset.id, state: 'excused', method: 'manual' });
    },
    unmark(ctx, el) {
      const { meeting } = pickMeeting(ctx);
      const id = el.dataset.id;
      const prev = recOf(ctx.st, meeting, id);
      ctx.store.actions.unmarkAttendance(meeting.id, id);
      ctx.toast('تم إلغاء التسجيل', {
        action: { label: 'تراجع', run: () => prev && ctx.store.actions.markAttendance({ meetingId: meeting.id, memberId: id, state: prev.state, method: prev.method || 'manual' }) },
      });
    },
    'add-new': (ctx) => openQuickAdd(ctx, { name: ui.q.trim(), meetingId: pickMeeting(ctx).meeting?.id }),
    'add-new-blank': (ctx) => openQuickAdd(ctx, { meetingId: pickMeeting(ctx).meeting?.id }),
    'open-today'(ctx) {
      const res = ctx.store.actions.createMeeting({ date: ctx.st.today });
      ctx.toast(res.ok ? 'تم فتح لقاء اليوم' : res.error, { kind: res.ok ? 'ok' : 'bad' });
    },
  },
};
