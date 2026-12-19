// Moving people to another service (the platform owner only), for example a class that grows up into the next year's service.
// The owner picks the people and the service they move to. The new record carries the same QR code, so the printed card keeps
// working, and the old record stays here marked "moved" with its history (see lib/transfer.js).
import { html, pluralAr } from '../lib/util.js';
import { icon, spinner, emptyState, avatar, statusBadge } from '../ui/kit.js';
import { searchTokens, matchesTokens } from '../lib/arabic.js';
import { whyNotMovable } from '../lib/transfer.js';
import { field, byName, personSub } from './common.js';

const PAGE = 150;
// What the screen remembers while it is open. `keep` lets the "move" button of a profile arrive with a person already ticked.
const ui = { q: '', to: '', picked: new Set(), result: null, limit: PAGE, keep: false };

/** Opens the screen with these people already ticked (the "move to another service" button of a person's profile). */
export function startTransfer(ctx, ids) {
  Object.assign(ui, { q: '', to: '', picked: new Set(ids), result: null, limit: PAGE, keep: true });
  ctx.nav('transfer');
}

const movable = (st) => st.members.filter((m) => !whyNotMovable(m));
const filtered = (st) => {
  const tokens = searchTokens(ui.q);
  const all = movable(st);
  return (tokens.length ? all.filter((m) => matchesTokens(st.search.get(m.id) || '', tokens)) : all).sort(byName);
};
const targetsOf = (st) => st.services.filter((x) => x.id !== st.serviceId).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));
const countWord = (n) => pluralAr(n, 'مخدوم واحد', 'مخدومان', 'مخدومين', 'مخدوماً');

const row = (m) => html`<label class="item pick-row">
  <input type="checkbox" class="pick-box" data-ch="pick" value="${m.id}" ${ui.picked.has(m.id) ? 'checked' : ''} aria-label="${m.name}">
  ${avatar(m.name)}
  <div class="item-main"><div class="item-title">${m.name}</div><div class="item-sub">${personSub(m)}</div></div>
  <div class="item-trail">${m.status && m.status !== 'active' ? statusBadge(m.status) : ''}</div>
</label>`;

function listHtml({ st }) {
  const rows = filtered(st);
  if (!rows.length) return html`<div class="card"><div class="empty small">${ui.q.trim() ? 'لا توجد نتائج مطابقة.' : 'لا يوجد مخدومون يمكن نقلهم في هذه الخدمة.'}</div></div>`;
  return html`<div class="list card">${rows.slice(0, ui.limit).map(row)}</div>
    ${rows.length > ui.limit ? html`<button type="button" class="btn soft block" data-act="more">عرض المزيد (${rows.length - ui.limit})</button>` : ''}`;
}

/** The count, the select buttons and the main button: redrawn on every tick without touching the form fields above. */
function barHtml({ st }) {
  const all = movable(st);
  const n = all.filter((m) => ui.picked.has(m.id)).length;
  const shown = filtered(st).length;
  return html`<div class="between" style="gap:10px">
      <span class="muted small">${n ? `محدَّد: ${n}` : 'لم تحدّد أحداً بعد'}</span>
      <span class="cluster"><button type="button" class="btn sm soft" data-act="all">تحديد الكل${ui.q.trim() ? ` (${shown})` : ''}</button><button type="button" class="btn sm ghost" data-act="none" ${n ? '' : 'disabled'}>إلغاء التحديد</button></span>
    </div>`;
}

const goHtml = ({ st }) => {
  const n = movable(st).filter((m) => ui.picked.has(m.id)).length;
  return html`<button type="button" class="btn primary block" data-act="go" ${n && ui.to ? '' : 'disabled'}>${icon('arrowOut', 20)} ${n ? `نقل ${countWord(n)}` : 'اختر من تريد نقلهم'}</button>`;
};

function resultHtml() {
  const r = ui.result;
  if (!r) return '';
  return html`<div class="banner ok">${icon('check')}<div class="grow">
      <b>تم نقل ${countWord(r.moved.length)} إلى «${r.toName}»</b>
      <div class="small">بقيت أسماؤهم هنا بحالة «انتقل لخدمة أخرى» مع سجلّهم السابق، وكروتهم المطبوعة تعمل في الخدمة الجديدة.</div>
      ${r.skipped.length ? html`<div class="small">لم يُنقل ${r.skipped.length}: ${r.skipped.map((x) => `${x.name || 'غير معروف'} (${x.reason})`).join('، ')}</div>` : ''}
      <div class="cluster" style="margin-top:8px"><button type="button" class="btn sm primary" data-act="open-target" data-id="${r.toId}">${icon('folder', 16)} فتح «${r.toName}»</button><button type="button" class="btn sm ghost" data-act="dismiss">إخفاء</button></div>
    </div></div>`;
}

/** Redraws the parts that depend on the ticks, leaving the form fields alone (the keyboard stays open while typing). */
function refresh(ctx) {
  const set = (id, content) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = String(content);
  };
  set('tlist', listHtml(ctx));
  set('tbar', barHtml(ctx));
  set('tgo', goHtml(ctx));
}

export default {
  parent: 'more',
  admin: true,
  title: 'نقل مخدومين إلى خدمة أخرى',

  enter() {
    if (ui.keep) ui.keep = false;
    else Object.assign(ui, { q: '', to: '', picked: new Set(), result: null, limit: PAGE });
  },

  render(ctx) {
    const { st } = ctx;
    if (!st.can.owner) return emptyState('shield', 'هذه الصفحة لمالك المنصة فقط');
    if (!st.loaded.members || !st.loaded.services) return spinner();
    const targets = targetsOf(st);
    if (!targets.length) return emptyState('folder', 'لا توجد خدمة أخرى', 'أنشئ الخدمة التي سينتقلون إليها أولاً من صفحة الخدمات، ثم ارجع هنا.');
    if (ui.to && !targets.some((x) => x.id === ui.to)) ui.to = '';
    return html`<div class="stack">
      <div id="tresult">${resultHtml()}</div>
      <div class="banner">${icon('info')}<div class="grow small">يظهر كل شخص تحدده في الخدمة الجديدة <b>بنفس كود الحضور</b>، فتظل كروته المطبوعة صالحة. ويبقى هنا بحالة «انتقل لخدمة أخرى» مع سجلّه السابق. <b>لا يُنقل</b> سجل الحضور والافتقاد ولا يُسنَد لأحد من خدام الخدمة الجديدة، لكن تنتقل بياناته واحتياجاته وملاحظاته.</div></div>
      <div class="card pad stack">
        ${field('الخدمة التي سينتقلون إليها', html`<select class="select" name="to" data-ch="to"><option value="">اختر الخدمة</option>${targets.map((x) => html`<option value="${x.id}" ${x.id === ui.to ? 'selected' : ''}>${x.name}${x.paused ? ' (متوقفة)' : ''}</option>`)}</select>`)}
      </div>
      <div class="search">${icon('search', 20)}<input id="q" class="input" data-in="search" type="search" inputmode="search" autocomplete="off" placeholder="ابحث بالاسم أو الموبايل" value="${ui.q}"></div>
      <div id="tbar">${barHtml(ctx)}</div>
      <div id="tlist" class="stack">${listHtml(ctx)}</div>
      <div class="sticky-action" id="tgo">${goHtml(ctx)}</div>
    </div>`;
  },

  inputs: {
    search(ctx, el) {
      ui.q = el.value;
      ui.limit = PAGE;
      refresh(ctx);
    },
  },

  changes: {
    to(ctx, el) {
      ui.to = el.value;
      refresh(ctx);
    },
    pick(ctx, el) {
      if (el.checked) ui.picked.add(el.value);
      else ui.picked.delete(el.value);
      const set = (id, content) => {
        const box = document.getElementById(id);
        if (box) box.innerHTML = String(content);
      };
      set('tbar', barHtml(ctx)); // the list itself is left alone: the box the finger just touched is already right
      set('tgo', goHtml(ctx));
    },
  },

  actions: {
    all(ctx) {
      for (const m of filtered(ctx.st)) ui.picked.add(m.id);
      refresh(ctx);
    },
    none(ctx) {
      ui.picked.clear();
      refresh(ctx);
    },
    more(ctx) {
      ui.limit += PAGE;
      refresh(ctx);
    },
    dismiss(ctx) {
      ui.result = null;
      ctx.rerender();
    },
    'open-target'(ctx, el) {
      const res = ctx.store.actions.openService(el.dataset.id);
      if (!res.ok) return ctx.toast(res.error || 'تعذّر فتح الخدمة', { kind: 'bad' });
      ctx.nav('members', { replace: true });
    },

    async go(ctx) {
      const { st } = ctx;
      const to = targetsOf(st).find((x) => x.id === ui.to);
      const ids = movable(st).filter((m) => ui.picked.has(m.id)).map((m) => m.id);
      if (!to) return ctx.toast('اختر الخدمة التي سينتقلون إليها', { kind: 'bad' });
      if (!ids.length) return ctx.toast('حدّد شخصاً واحداً على الأقل', { kind: 'bad' });
      const ok = await ctx.confirmDialog({
        title: `نقل ${countWord(ids.length)} إلى «${to.name}»؟`,
        message: 'سيظهرون في الخدمة الجديدة بنفس أكوادهم، فتظل كروتهم المطبوعة صالحة. ويبقون هنا بحالة «انتقل لخدمة أخرى» مع سجلّهم السابق. إن أخطأت فافتح الخدمة الجديدة وانقلهم منها إلى هنا مرة أخرى.',
        confirmLabel: 'نقل',
      });
      if (!ok) return;
      const res = ctx.store.actions.transferMembers(ids, to.id);
      if (!res.ok) return ctx.toast(res.error || 'تعذّر النقل', { kind: 'bad' });
      ui.result = { moved: res.moved, skipped: res.skipped, toName: res.toName, toId: to.id };
      ui.picked.clear();
      ctx.rerender();
      window.scrollTo(0, 0);
    },
  },
};
