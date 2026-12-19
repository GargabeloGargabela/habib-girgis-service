// Add / edit a person. Any servant can add; only the administration edits existing records.
import { html } from '../lib/util.js';
import { spinner, emptyState } from '../ui/kit.js';
import { STATUS, KIND } from '../lib/labels.js';
import { field, showErrors, waitForMember } from './common.js';

const view = {
  static: true, // never redraw under the user's fingers while they type
  parent: ({ args }) => (args[0] ? `member/${encodeURIComponent(args[0])}` : 'members'),
  title: ({ args }) => (args[0] ? 'تعديل البيانات' : 'إضافة شخص'),

  render(ctx) {
    const { st, can, args } = ctx;
    const id = args[0];
    let m = {};
    if (id) {
      if (!can.editMember) return emptyState('shield', 'تعديل البيانات للإدارة فقط');
      if (!st.loaded.members) {
        view._force = true; // draw again as soon as the data arrives
        return spinner();
      }
      m = st.byId.get(id);
      if (!m) return emptyState('users', 'لم يتم العثور على هذا الشخص');
    }
    const val = (k) => m[k] ?? '';
    const input = (name, label, o = {}) =>
      field(label, html`<input class="input" name="${name}" type="${o.type || 'text'}" value="${val(name)}" ${o.dir ? html`dir="${o.dir}"` : ''} ${o.mode ? html`inputmode="${o.mode}"` : ''} ${o.max ? html`max="${o.max}"` : ''} ${o.placeholder ? html`placeholder="${o.placeholder}"` : ''} autocomplete="off">`, { hint: o.hint });
    const staff = st.staff.filter((s) => s.active !== false).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));

    return html`<form class="stack" data-form="member" novalidate>
      ${input('name', 'الاسم الكامل')}
      ${input('phone', 'رقم الموبايل', { dir: 'ltr', mode: 'tel', placeholder: '01012345678' })}
      <div class="cluster" style="flex-wrap:nowrap">
        <div style="flex:1">${input('birthDate', 'تاريخ الميلاد', { type: 'date', max: st.today })}</div>
        <div style="flex:1">${input('gradYear', 'سنة التخرج', { type: 'number', mode: 'numeric', placeholder: '2024' })}</div>
      </div>
      ${input('area', 'المنطقة / العنوان')}
      ${input('college', 'الكلية / المؤهل')}
      ${input('job', 'الوظيفة')}
      ${input('confessor', 'أب الاعتراف')}
      ${field('احتياجاته ومشاكله', html`<textarea class="textarea" name="needs">${val('needs')}</textarea>`, { hint: 'يراها جميع الخدام لتساعدهم في الافتقاد.' })}
      ${field('ملاحظات', html`<textarea class="textarea" name="notes">${val('notes')}</textarea>`)}
      ${can.createServantProfile
        ? html`<div class="card pad stack">
            <b>إعدادات الإدارة</b>
            ${field('النوع', html`<select class="select" name="kind" data-ch="kind">${Object.entries(KIND).map(([k, v]) => html`<option value="${k}" ${k === (m.kind || 'member') ? 'selected' : ''}>${v}</option>`)}</select>`)}
            <div id="dutyBox" class="stack" ${(m.kind || 'member') === 'servant' ? '' : 'hidden'}>
              ${input('duty', 'الخدمة / المسؤولية')}
              ${input('email', 'بريد Google للخادم (اختياري)', { type: 'email', dir: 'ltr', mode: 'email', placeholder: 'name@gmail.com', hint: 'يربط هذا الملف بحسابه في «الفريق والصلاحيات».' })}
            </div>
            ${field('الحالة', html`<select class="select" name="status">${Object.entries(STATUS).map(([k, v]) => html`<option value="${k}" ${k === (m.status || 'active') ? 'selected' : ''}>${v}</option>`)}</select>`)}
            ${field('الخادم المسؤول عن افتقاده', html`<select class="select" name="assignedTo"><option value="">— بدون —</option>${staff.map((s) => html`<option value="${s.id}" ${s.id === m.assignedTo ? 'selected' : ''}>${s.name || s.id}</option>`)}</select>`)}
          </div>`
        : ''}
      <button type="submit" class="btn primary lg block">${id ? 'حفظ التعديلات' : 'إضافة'}</button>
    </form>`;
  },

  changes: {
    kind(ctx, el) {
      const box = document.getElementById('dutyBox');
      if (box) box.hidden = el.value !== 'servant';
    },
  },

  forms: {
    async member(ctx, form) {
      const { store } = ctx;
      const id = ctx.args[0];
      const data = Object.fromEntries(new FormData(form));
      const btn = form.querySelector('[type="submit"]');
      btn.disabled = true;
      try {
        const dupes = store.actions.findDuplicates(data, id || null);
        if (dupes.length) {
          const ok = await ctx.confirmDialog({
            title: 'يوجد شخص مشابه',
            message: `«${dupes[0].name}» مسجَّل بنفس الاسم أو رقم الموبايل. هل تريد المتابعة رغم ذلك؟`,
            confirmLabel: 'متابعة',
          });
          if (!ok) return;
        }
        const res = id ? store.actions.updateMember(id, data) : store.actions.addMember(data);
        if (!res.ok) return showErrors(form, res.errors);
        ctx.toast(id ? 'تم حفظ التعديلات' : 'تمت الإضافة', { kind: 'ok' });
        if (!id) await waitForMember(store, res.id);
        ctx.nav(`member/${encodeURIComponent(res.id)}`, { replace: true });
      } finally {
        btn.disabled = false;
      }
    },
  },
};

export default view;
