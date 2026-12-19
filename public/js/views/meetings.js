// Meetings: the schedule. Everyone sees it; the administration creates, edits and cancels meetings.
import { html } from '../lib/util.js';
import { icon, spinner } from '../ui/kit.js';
import { WEEKDAYS_AR, formatDateAr, nextWeekdayOnOrAfter } from '../lib/dates.js';
import { MEETING_TYPES, MEETING_STATUS, AUDIENCE, MEETING_COUNTS_DEFAULT } from '../lib/labels.js';
import { meetingSummary } from '../lib/absence.js';
import { meetingTitle, sectionTitle, emptyList, field, showErrors } from './common.js';

const options = (map, current) => Object.entries(map).map(([k, v]) => html`<option value="${k}" ${k === current ? 'selected' : ''}>${v}</option>`);

function rowHtml(m, { st, can }, loaded) {
  const sum = loaded.has(m.id) && m.status !== 'cancelled' ? meetingSummary(m, st.members, st.attIndex) : null;
  const badge =
    m.status === 'cancelled'
      ? html`<span class="badge bad">ملغي</span>`
      : m.status === 'closed'
        ? html`<span class="badge ok">منتهي</span>`
        : m.date === st.today
          ? html`<span class="badge brand">اليوم</span>`
          : '';
  return html`<div class="item">
    <div class="item-main">
      <div class="item-title">${meetingTitle(m)} ${badge}</div>
      <div class="item-sub wrap">${formatDateAr(m.date, { weekday: true })} · ${AUDIENCE[m.audience] || AUDIENCE.all}${m.countsForAbsence === false ? ' · لا يُحتسب في الغياب' : ''}</div>
    </div>
    <div class="item-trail">
      ${sum ? html`<span class="badge">${sum.present}/${sum.expected}</span><a class="btn sm soft" href="#/attendance?meeting=${encodeURIComponent(m.id)}">الحضور</a>` : ''}
      ${can.manageMeetings ? html`<button type="button" class="btn sm ghost" data-act="edit" data-id="${m.id}" aria-label="تعديل اللقاء">${icon('edit', 18)}</button>` : ''}
    </div>
  </div>`;
}

function openCreate(ctx) {
  const { st, store } = ctx;
  const defaultDate = nextWeekdayOnOrAfter(st.today, st.settings.meetingWeekday);
  const sheet = ctx.openSheet({
    title: 'لقاء جديد',
    body: html`<form id="mc" class="stack" novalidate>
      ${field('التاريخ', html`<input class="input" type="date" name="date" value="${defaultDate}">`)}
      ${field('النوع', html`<select class="select" name="type">${options(MEETING_TYPES, 'regular')}</select>`)}
      ${field('عنوان (اختياري)', html`<input class="input" name="title" placeholder="مثال: رحلة دير الأنبا بيشوي">`)}
      ${field('الحضور المتوقع', html`<select class="select" name="audience"><option value="">حسب النوع</option>${options(AUDIENCE, '')}</select>`)}
      <label class="check"><input type="checkbox" name="counts" checked> يُحتسب الغياب عنه في «الغياب المتكرر»</label>
    </form>`,
    foot: html`<button type="button" class="btn ghost" data-close>إلغاء</button><button type="submit" form="mc" class="btn primary">إنشاء اللقاء</button>`,
  });
  const form = sheet.$('#mc');
  // The default for "counts towards absence" follows the type (a trip normally doesn't count).
  form.elements.type.addEventListener('change', () => {
    form.elements.counts.checked = !!MEETING_COUNTS_DEFAULT[form.elements.type.value];
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const res = store.actions.createMeeting({
      date: fd.get('date'),
      type: fd.get('type'),
      title: fd.get('title'),
      audience: fd.get('audience') || undefined,
      countsForAbsence: fd.get('counts') === 'on',
    });
    if (!res.ok) return showErrors(form, { date: res.error });
    sheet.close();
    ctx.toast(res.existed ? 'هذا اللقاء موجود بالفعل' : 'تم إنشاء اللقاء', { kind: res.existed ? '' : 'ok' });
  });
}

function openSchedule(ctx) {
  const { st, store } = ctx;
  const sheet = ctx.openSheet({
    title: 'جدولة لقاءات أسبوعية',
    body: html`<form id="ms" class="stack" novalidate>
      <p class="muted">ينشئ لقاءً لكل أسبوع قادم في اليوم المحدد، دون تكرار ما هو موجود. يمكن تعديل أي لقاء أو إلغاؤه لاحقاً (إجازة، عيد...).</p>
      ${field('يوم الاجتماع', html`<select class="select" name="weekday">${WEEKDAYS_AR.map((d, i) => html`<option value="${i}" ${i === st.settings.meetingWeekday ? 'selected' : ''}>${d}</option>`)}</select>`)}
      ${field('عدد الأسابيع', html`<select class="select" name="weeks"><option value="4">4 أسابيع</option><option value="8" selected>8 أسابيع</option><option value="12">12 أسبوعاً</option></select>`)}
    </form>`,
    foot: html`<button type="button" class="btn ghost" data-close>إلغاء</button><button type="submit" form="ms" class="btn primary">إنشاء</button>`,
  });
  const form = sheet.$('#ms');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const { created } = store.actions.scheduleWeekly({ weekday: Number(fd.get('weekday')), weeks: Number(fd.get('weeks')) });
    sheet.close();
    ctx.toast(created ? `تم إنشاء ${created} لقاء` : 'كل هذه اللقاءات موجودة بالفعل', { kind: created ? 'ok' : '' });
  });
}

function openEdit(ctx, m) {
  const { store } = ctx;
  const sheet = ctx.openSheet({
    title: 'تعديل اللقاء',
    body: html`<form id="me" class="stack" novalidate>
      <p class="muted">${formatDateAr(m.date, { weekday: true })} · ${MEETING_TYPES[m.type] || ''}</p>
      ${field('عنوان (اختياري)', html`<input class="input" name="title" value="${m.title || ''}">`)}
      ${field('الحالة', html`<select class="select" name="status">${options(MEETING_STATUS, m.status || 'open')}</select>`, { hint: '«منتهي» يُحتسب الغياب عنه فوراً. «ملغي» لا يُحتسب ولا يمكن تسجيل حضور عليه.' })}
      ${field('الحضور المتوقع', html`<select class="select" name="audience">${options(AUDIENCE, m.audience || 'all')}</select>`)}
      <label class="check"><input type="checkbox" name="counts" ${m.countsForAbsence === false ? '' : 'checked'}> يُحتسب الغياب عنه في «الغياب المتكرر»</label>
    </form>`,
    foot: html`<button type="button" class="btn ghost" data-close>إلغاء</button><button type="submit" form="me" class="btn primary">حفظ</button>`,
  });
  const form = sheet.$('#me');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    store.actions.updateMeeting(m.id, {
      title: String(fd.get('title') || '').trim().slice(0, 120),
      status: fd.get('status'),
      audience: fd.get('audience'),
      countsForAbsence: fd.get('counts') === 'on',
    });
    sheet.close();
    ctx.toast('تم حفظ التعديل', { kind: 'ok' });
  });
}

export default {
  parent: 'more',
  title: 'اللقاءات',

  render(ctx) {
    const { st, store, can } = ctx;
    if (!st.loaded.meetings) return spinner();
    const loaded = new Set(store.actions.selectableMeetings().map((m) => m.id));
    const all = st.meetings.slice();
    const today = all.filter((m) => m.date === st.today).sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const upcoming = all.filter((m) => m.date > st.today).sort((a, b) => a.date.localeCompare(b.date));
    const past = all.filter((m) => m.date < st.today).sort((a, b) => b.date.localeCompare(a.date));
    const section = (title, list) =>
      list.length ? html`<div>${sectionTitle(title)}<div class="list card">${list.map((m) => rowHtml(m, ctx, loaded))}</div></div>` : '';
    return html`<div class="stack">
      ${can.manageMeetings
        ? html`<div class="cluster"><button type="button" class="btn primary" data-act="create">${icon('plus', 18)} لقاء جديد</button><button type="button" class="btn soft" data-act="schedule">${icon('calendar', 18)} جدولة أسبوعية</button></div>`
        : ''}
      ${all.length ? '' : html`<div class="card">${emptyList(can.manageMeetings ? 'لا توجد لقاءات بعد. ابدأ بجدولة اللقاءات الأسبوعية.' : 'لا توجد لقاءات بعد.')}</div>`}
      ${section('اليوم', today)}
      ${section('القادمة', upcoming)}
      ${section('السابقة', past)}
    </div>`;
  },

  actions: {
    create: (ctx) => openCreate(ctx),
    schedule: (ctx) => openSchedule(ctx),
    edit(ctx, el) {
      const m = ctx.st.meetings.find((x) => x.id === el.dataset.id);
      if (m) openEdit(ctx, m);
    },
  },
};
