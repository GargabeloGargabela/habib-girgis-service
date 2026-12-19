// "More": the account, admin tools, and install / sign-out.
import { html } from '../lib/util.js';
import { icon, avatar } from '../ui/kit.js';
import { maintenanceActions, updateCard } from '../ui/maintenance.js';
import { accountActions, demoSwitcher, menuLink as link, roleLabel } from './common.js';

const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

export default {
  title: 'المزيد',

  render({ st, can, store }) {
    const me = st.me;
    return html`<div class="stack">
      <section class="card pad">
        <div class="cluster" style="flex-wrap:nowrap;gap:14px">
          ${avatar(me.name, 52)}
          <div class="grow"><b>${me.name}</b><div class="muted small"><bdi dir="ltr">${me.email}</bdi></div></div>
          <span class="badge brand">${roleLabel(me)}</span>
        </div>
      </section>

      ${st.owner
        ? html`<button type="button" class="btn soft block" data-act="leave-service">${icon('folder', 18)} العودة لصفحة الخدمات</button>`
        : st.memberships.length > 1
          ? html`<button type="button" class="btn soft block" data-act="leave-service">${icon('folder', 18)} تبديل الخدمة (أنت عضو في ${st.memberships.length} خدمات)</button>`
          : ''}

      ${st.updateReady ? updateCard(st) : ''}

      <div class="list card">
        ${link('#/meetings', 'calendar', 'اللقاءات', can.manageMeetings ? 'جدولة اللقاءات وتعديلها' : 'قائمة اللقاءات والحضور')}
        ${can.finance ? link('#/finance', 'wallet', 'الماليات', 'الشهريات والتبرعات والمصروفات والرصيد') : ''}
        ${can.admin ? link('#/team', 'users', 'الفريق والصلاحيات', 'إضافة الخدام وتحديد من يدخل التطبيق') : ''}
        ${can.admin ? link('#/members/import', 'upload', 'استيراد مخدومين من ملف', 'إضافة قائمة كاملة دفعة واحدة') : ''}
        ${can.printCards ? link('#/qrcards', 'printer', 'طباعة بطاقات QR', 'بطاقات الحضور للمخدومين والخدام') : ''}
        ${can.manageSettings ? link('#/settings', 'settings', 'الإعدادات والتصدير', 'اسم الخدمة وشعارها، حدّ الغياب، النسخ الاحتياطي') : ''}
        ${can.owner ? link('#/transfer', 'arrowOut', 'نقل مخدومين إلى خدمة أخرى', 'مثلاً فصل يكبر وينتقل لخدمة السنة التالية') : ''}
        ${link('#/system', 'info', 'معلومات النظام', 'الإصدار وحالة المزامنة والعمل دون إنترنت')}
      </div>

      ${st.updateReady ? '' : updateCard(st)}

      ${!standalone()
        ? html`<section class="card pad stack">
            <b>ثبّت التطبيق على هاتفك</b>
            <p class="muted small">يعمل بعد التثبيت كأي تطبيق، ويفتح بسرعة حتى بدون إنترنت.</p>
            ${window.__installPrompt ? html`<button type="button" class="btn primary" data-act="install">${icon('download', 18)} تثبيت التطبيق</button>` : html`<p class="hint">أندرويد (Chrome): القائمة ⋮ ثم «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية». آيفون (Safari): زر المشاركة ثم «إضافة إلى الشاشة الرئيسية».</p>`}
          </section>`
        : ''}

      ${demoSwitcher(st, store, me)}

      <button type="button" class="btn ghost block" data-act="logout">${icon('logout', 18)} تسجيل الخروج</button>
    </div>`;
  },

  actions: {
    ...maintenanceActions,

    async install(ctx) {
      const p = window.__installPrompt;
      if (!p) return;
      p.prompt();
      try {
        await p.userChoice;
      } catch (_) {
        /* dismissed */
      }
      window.__installPrompt = null;
      ctx.rerender();
    },

    ...accountActions,
  },
};
