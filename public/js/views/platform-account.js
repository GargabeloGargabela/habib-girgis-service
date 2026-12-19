// The owner's "More" tab (no service open): the account, the login-index check, the app update card and sign-out.
import { html, pluralAr } from '../lib/util.js';
import { icon, avatar } from '../ui/kit.js';
import { maintenanceActions, updateCard } from '../ui/maintenance.js';
import { accountActions, demoSwitcher, roleLabel } from './common.js';

// What the check is doing or has reported. It lives here, not in the page, so the answer survives a redraw.
const ui = { busy: false, result: null };

const peopleWord = (n) => pluralAr(n, 'شخص واحد', 'شخصان', 'أشخاص', 'شخصاً');
const entryWord = (n) => pluralAr(n, 'سطر واحد', 'سطران', 'أسطر', 'سطراً');
const serviceWord = (n) => pluralAr(n, 'خدمة واحدة', 'خدمتين', 'خدمات', 'خدمة');
const accountWord = (n) => pluralAr(n, 'حساب واحد', 'حسابان', 'حسابات', 'حساباً');

function resultHtml() {
  const r = ui.result;
  if (!r) return '';
  if (!r.ok) return html`<div class="banner bad" id="idxResult">${icon('alert')}<div class="grow">${r.error}</div></div>`;
  return html`<div class="banner ok" id="idxResult">${icon('check')}<div class="grow">
      <b>${r.repaired ? `أُضيف إلى الفهرس ${entryWord(r.repaired)}` : 'الفهرس سليم: لا ينقص أحد'}</b>
      <div class="small">فُحص ${peopleWord(r.people)} في ${serviceWord(r.services)}.${r.repaired ? ' سيجد هؤلاء خدماتهم عند الدخول.' : ''}</div>
      ${r.skipped ? html`<div class="small">لم يُفحص ${accountWord(r.skipped)} لأن بريده مكتوب بحروف كبيرة أو بمسافات. احذفه من صفحة فريق خدمته ثم أضفه من جديد.</div>` : ''}
    </div></div>`;
}

export default {
  title: 'المزيد',

  render({ st, store }) {
    const me = st.me;
    return html`<div class="stack">
      <section class="card pad">
        <div class="cluster" style="flex-wrap:nowrap;gap:14px">
          ${avatar(me.name, 52)}
          <div class="grow"><b>${me.name}</b><div class="muted small"><bdi dir="ltr">${me.email}</bdi></div></div>
          <span class="badge brand">${roleLabel(me)}</span>
        </div>
      </section>

      <section class="card pad stack">
        <b>أنت مالك المنصة</b>
        <p class="muted small">تدخل أي خدمة من تبويب «الخدمات» وتعمل فيها كأنك أمينها. كل ما تفعله داخل الخدمة يُسجَّل باسمك وبريدك.</p>
      </section>

      <section class="card pad stack">
        <b>فهرس الدخول</b>
        <p class="muted small">هو الذي يوصّل كل خادم إلى خدمته عند فتح التطبيق. من أُضيف قبل ظهور المنصة، أو أُضيف من لوحة Firebase مباشرة، قد لا يكون له سطر فيه فتظهر له رسالة «غير مضاف». هذا الزر يقرأ فريق كل الخدمات ويكمّل السطور الناقصة فقط، ولا يحذف ولا يغيّر شيئاً موجوداً.</p>
        <div id="idxBox">${resultHtml()}</div>
        <button type="button" class="btn soft block" data-act="rebuild-index" ${ui.busy ? 'disabled' : ''}>${icon('refresh', 18)} ${ui.busy ? 'جارٍ الفحص…' : 'فحص الفهرس وإكمال الناقص'}</button>
      </section>

      ${updateCard(st)}
      ${demoSwitcher(st, store, me)}

      <button type="button" class="btn ghost block" data-act="logout">${icon('logout', 18)} تسجيل الخروج</button>
    </div>`;
  },

  actions: {
    ...maintenanceActions,
    ...accountActions,

    async 'rebuild-index'(ctx) {
      if (ui.busy) return;
      Object.assign(ui, { busy: true, result: null });
      ctx.rerender();
      try {
        ui.result = await ctx.store.actions.rebuildLoginIndex();
      } finally {
        ui.busy = false;
      }
      ctx.rerender();
    },
  },
};
