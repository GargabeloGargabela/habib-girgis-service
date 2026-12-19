// Settings and exports (administration only).
import { html } from '../lib/util.js';
import { icon, spinner } from '../ui/kit.js';
import { WEEKDAYS_AR } from '../lib/dates.js';
import { csvBlob } from '../lib/csv.js';
import { downloadBlob } from '../lib/util.js';
import { field, showErrors, clearOnEdit, sectionTitle } from './common.js';
import { logoField, bindLogoField } from './logo-field.js';
import { membersRows, attendanceRows, backupJson } from './exports.js';
import { openExportSheet } from './finance-sheets.js';

const view = {
  parent: 'more',
  admin: true,
  static: true, // the form is never redrawn under the user's fingers
  title: 'الإعدادات والتصدير',

  render({ st, config, can }) {
    if (!st.loaded.service) {
      view._force = true;
      return spinner();
    }
    const th = st.settings.absenceThreshold;
    return html`<div class="stack">
      <form class="card pad stack" data-form="prefs" novalidate>
        ${field('اسم الخدمة', html`<input class="input" name="name" value="${st.service?.name || config.serviceName}" autocomplete="off">`)}
        ${field('السطر الأول على كارت الحضور', html`<input class="input" name="cardTitle" value="${config.card.title || ''}" autocomplete="off">`)}
        ${field('السطر الثاني على الكارت', html`<input class="input" name="cardSubtitle" value="${config.card.subtitle || ''}" autocomplete="off">`, { hint: 'الاسم والسطران والشعار تظهر على كروت الحضور وفي أعلى التطبيق.' })}
        ${logoField(st.logo)}
        ${field('عدد مرات الغياب المتتالية قبل اعتبار الحالة «غياباً متكرراً»', html`<select class="select" name="threshold">${[2, 3, 4, 5, 6].map((n) => html`<option value="${n}" ${n === th ? 'selected' : ''}>${n} مرات</option>`)}</select>`)}
        ${field('يوم الاجتماع الأسبوعي (للجدولة)', html`<select class="select" name="weekday">${WEEKDAYS_AR.map((d, i) => html`<option value="${i}" ${i === st.settings.meetingWeekday ? 'selected' : ''}>${d}</option>`)}</select>`)}
        <button type="submit" class="btn primary">حفظ الإعدادات</button>
      </form>

      <div>
        ${sectionTitle('تصدير ونسخ احتياطي')}
        <div class="card pad stack">
          <p class="muted small">الملفات تُنزَّل على هذا الجهاز. تحتوي أرقام هواتف وملاحظات شخصية وأرقام الماليات، فاحتفظ بها في مكان آمن ولا ترسلها لغير الإدارة.</p>
          <button type="button" class="btn soft" data-act="export-members">${icon('download', 18)} قائمة المخدومين (Excel)</button>
          <button type="button" class="btn soft" data-act="export-attendance">${icon('download', 18)} جدول الحضور لكل اللقاءات (Excel)</button>
          ${can.finance ? html`<button type="button" class="btn soft" data-act="export-finance">${icon('download', 18)} الماليات بالأيام والتواريخ (Excel)</button>` : ''}
          <button type="button" class="btn ghost" data-act="export-backup">${icon('folder', 18)} نسخة احتياطية كاملة (JSON)</button>
        </div>
      </div>
    </div>`;
  },

  // The form is drawn once; the logo block is wired the first time it appears (and a stored logo that arrives later is shown in it).
  after({ st }, main) {
    const form = main.querySelector('form[data-form="prefs"]');
    if (!form) return;
    if (!form._logo) {
      clearOnEdit(form);
      form._logo = bindLogoField(form, st.logo);
    }
    form._logo.setStored(st.logo);
  },

  forms: {
    prefs(ctx, form) {
      const fd = new FormData(form);
      const res = ctx.store.actions.saveSettings({
        name: fd.get('name'),
        cardTitle: fd.get('cardTitle'),
        cardSubtitle: fd.get('cardSubtitle'),
        settings: { absenceThreshold: Number(fd.get('threshold')), meetingWeekday: Number(fd.get('weekday')) },
      });
      if (!res.ok) return showErrors(form, res.errors || {});
      const change = form._logo?.change;
      if (change !== undefined) {
        const saved = ctx.store.actions.saveLogo(ctx.st.serviceId, change);
        if (!saved.ok) return ctx.toast(saved.error || 'تعذّر حفظ الشعار', { kind: 'bad' });
      }
      ctx.toast('تم حفظ الإعدادات', { kind: 'ok' });
    },
  },

  actions: {
    'export-finance': (ctx) => openExportSheet(ctx),

    'export-members': (ctx) => {
      downloadBlob(`members-${ctx.st.today}.csv`, csvBlob(membersRows(ctx.st.members, ctx.st.staff)));
      ctx.toast('تم تنزيل قائمة المخدومين', { kind: 'ok' });
    },

    async 'export-attendance'(ctx, el) {
      el.disabled = true;
      try {
        const data = await ctx.store.actions.exportAll();
        downloadBlob(`attendance-${ctx.st.today}.csv`, csvBlob(attendanceRows({ members: ctx.st.members, meetings: data.meetings, attendance: data.attendance }, ctx.st.today)));
        ctx.toast('تم تنزيل جدول الحضور', { kind: 'ok' });
      } catch (e) {
        ctx.toast(ctx.st.online ? 'تعذّر التصدير' : 'التصدير الكامل يحتاج اتصالاً بالإنترنت', { kind: 'bad' });
      } finally {
        el.disabled = false;
      }
    },

    async 'export-backup'(ctx, el) {
      el.disabled = true;
      try {
        const data = await ctx.store.actions.exportAll();
        const text = backupJson(data, { serviceId: ctx.store.backend.serviceId || ctx.config.serviceId });
        downloadBlob(`backup-${ctx.st.today}.json`, new Blob([text], { type: 'application/json' }));
        ctx.toast('تم تنزيل النسخة الاحتياطية', { kind: 'ok' });
      } catch (e) {
        ctx.toast(ctx.st.online ? 'تعذّر إنشاء النسخة' : 'النسخة الكاملة تحتاج اتصالاً بالإنترنت', { kind: 'bad' });
      } finally {
        el.disabled = false;
      }
    },
  },
};

export default view;
