// Bottom sheets used from several screens: quick add (at the door) and a follow-up entry.
import { html } from '../lib/util.js';
import { addDays } from '../lib/dates.js';
import { FU_TYPES, FU_OUTCOMES } from '../lib/labels.js';
import { field, showErrors, waitForMember } from './common.js';

const options = (map, current) => Object.entries(map).map(([k, v]) => html`<option value="${k}" ${k === current ? 'selected' : ''}>${v}</option>`);

/** Name + phone only; the rest can be completed later from the profile. */
export function openQuickAdd(ctx, { name = '', meetingId = null, onDone } = {}) {
  const { store } = ctx;
  const sheet = ctx.openSheet({
    title: 'إضافة شخص جديد',
    body: html`<form id="qa" class="stack" novalidate>
      ${field('الاسم', html`<input class="input" name="name" autocomplete="off" value="${name}">`)}
      ${field('رقم الموبايل', html`<input class="input" name="phone" dir="ltr" inputmode="tel" autocomplete="off" placeholder="01012345678">`)}
      <p class="hint">يمكن استكمال باقي البيانات (تاريخ الميلاد، المنطقة...) لاحقاً من ملفه.</p>
      ${meetingId ? html`<label class="check"><input type="checkbox" name="mark" checked> تسجيل حضوره الآن</label>` : ''}
    </form>`,
    foot: html`<button type="button" class="btn ghost" data-close>إلغاء</button><button type="submit" form="qa" class="btn primary">إضافة</button>`,
  });
  const form = sheet.$('#qa');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const input = { name: fd.get('name'), phone: fd.get('phone'), kind: 'member' };
    const dupes = store.actions.findDuplicates(input);
    if (dupes.length) {
      const ok = await ctx.confirmDialog({
        title: 'يوجد شخص مشابه',
        message: `«${dupes[0].name}» مسجّل بنفس الاسم أو رقم الموبايل. هل تريد الإضافة رغم ذلك؟`,
        confirmLabel: 'إضافة رغم ذلك',
      });
      if (!ok) return;
    }
    const res = store.actions.addMember(input);
    if (!res.ok) return showErrors(form, res.errors);
    sheet.close();
    ctx.toast('تمت إضافة ' + String(fd.get('name')).trim(), { kind: 'ok' });
    if (fd.get('mark') && meetingId) {
      await waitForMember(store, res.id);
      store.actions.markAttendance({ meetingId, memberId: res.id, method: 'manual' });
    }
    onDone?.(res.id);
  });
}

/** Records a call/visit and (optionally) when to follow up next. */
export function openFollowUpSheet(ctx, member, { onSaved } = {}) {
  const { store, st } = ctx;
  const today = st.today;
  const quick = [
    ['غداً', 1],
    ['بعد 3 أيام', 3],
    ['بعد أسبوع', 7],
    ['بعد أسبوعين', 14],
  ];
  const sheet = ctx.openSheet({
    title: `متابعة: ${member.name}`,
    body: html`<form id="fu" class="stack" novalidate>
      <div class="cluster" style="flex-wrap:nowrap">
        <div style="flex:1">${field('نوع التواصل', html`<select class="select" name="type">${options(FU_TYPES, 'call')}</select>`)}</div>
        <div style="flex:1">${field('التاريخ', html`<input class="input" type="date" name="date" value="${today}" max="${today}">`)}</div>
      </div>
      ${field('النتيجة', html`<select class="select" name="outcome">${options(FU_OUTCOMES, 'reached')}</select>`)}
      ${field('ملخص المتابعة', html`<textarea class="textarea" name="summary" placeholder="ماذا دار؟ ما احتياجاته أو مشاكله؟ ما المطلوب لاحقاً؟"></textarea>`)}
      ${field('موعد المتابعة القادمة (اختياري)', html`<input class="input" type="date" name="nextAt" min="${today}">`)}
      <div class="chips">${quick.map(([label, n]) => html`<button type="button" class="chip" data-next="${n}">${label}</button>`)}</div>
    </form>`,
    foot: html`<button type="button" class="btn ghost" data-close>إلغاء</button><button type="submit" form="fu" class="btn primary">حفظ المتابعة</button>`,
  });
  const form = sheet.$('#fu');
  form.addEventListener('click', (e) => {
    const b = e.target.closest('[data-next]');
    if (b) form.elements.nextAt.value = addDays(today, Number(b.dataset.next));
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(form));
    const res = store.actions.addFollowUp(member.id, { ...fd, nextAt: fd.nextAt || null });
    if (!res.ok) return showErrors(form, res.errors || {});
    sheet.close();
    ctx.toast('تم تسجيل المتابعة', { kind: 'ok' });
    onSaved?.(res.doc);
  });
}
