// Finance settings (administrators only): the monthly amount, when collection starts, the opening balance,
// and each servant's own arrangement (a different amount, exemptions).
import { html } from '../lib/util.js';
import { icon, avatar } from '../ui/kit.js';
import { STATUS } from '../lib/labels.js';
import { defaultAmountFor, describePlan, formatMonthAr, monthOf } from '../lib/finance.js';
import { sectionTitle, emptyList, byName } from './common.js';
import { finAfter, financeGate, finNav, money } from './finance-common.js';
import { finActions, openAmountSheet, openPlanSheet, openStartSheet } from './finance-sheets.js';

export default {
  title: 'إعدادات الماليات',
  parent: 'finance',
  admin: true,
  after: finAfter,

  render(ctx) {
    const gate = financeGate(ctx);
    if (gate) return html`<div class="stack">${gate}</div>`;
    const { st, store } = ctx;
    const fin = store.finance();
    const cfg = fin.config;
    const cur = monthOf(st.today);
    const servants = [...fin.servants].sort(byName);
    const changes = [...(cfg.changes || [])].sort((a, b) => (a.from < b.from ? -1 : 1));

    return html`<div class="stack">
      ${finNav('finance/settings')}

      <section class="card pad stack">
        <div class="between"><h2>المبلغ الشهري لكل خادم</h2><b class="big">${money(defaultAmountFor(cfg, cur), { cur: true })}</b></div>
        <ul class="plain small">
          <li>من ${formatMonthAr(cfg.startMonth)}: ${money(cfg.defaultAmount, { cur: true })}</li>
          ${changes.map((c) => html`<li class="between"><span>من ${formatMonthAr(c.from)}: ${money(c.amount, { cur: true })}</span><button type="button" class="btn sm danger" data-act="del-change" data-from="${c.from}" aria-label="حذف هذا التغيير">${icon('trash', 16)}</button></li>`)}
        </ul>
        <button type="button" class="btn primary" data-act="amount">${icon('edit', 18)} تغيير المبلغ الشهري</button>
        <p class="hint">تغيير المبلغ يسري من الشهر الذي تختاره فصاعداً، والشهور السابقة تحتفظ بمبلغها. ولأي خادم معيّن يمكنك تحديد مبلغ آخر من القائمة أدناه.</p>
      </section>

      <section class="card pad stack">
        <h2>بداية التحصيل والرصيد الافتتاحي</h2>
        <dl class="kv">
          <dt>يبدأ التحصيل من</dt><dd>${formatMonthAr(cfg.startMonth)}</dd>
          <dt>الرصيد الافتتاحي</dt><dd>${money(cfg.openingBalance, { cur: true })}</dd>
        </dl>
        <button type="button" class="btn soft" data-act="start">${icon('edit', 18)} تعديل</button>
      </section>

      <section class="card pad stack">
        <h2>تصدير الماليات</h2>
        <p class="muted small">كشف العمليات بالأيام، الملخص اليومي والشهري، وجدول الشهريات لكل خادم، لأي فترة تختارها.</p>
        <button type="button" class="btn soft" data-act="export-finance">${icon('download', 18)} تصدير إلى Excel</button>
      </section>

      <div>
        ${sectionTitle('ترتيبات خاصة بالخدام')}
        <p class="hint" style="margin:0 2px 8px">لتحديد مبلغ مختلف لخادم، أو إعفائه كلياً أو في شهور معيّنة، اضغط على اسمه. الخادم الجديد يظهر هنا تلقائياً بمجرد إضافته من «المزيد ← الفريق والصلاحيات».</p>
        ${servants.length
          ? html`<div class="list card">${servants.map((m) => {
              const plan = fin.plans.get(m.id);
              return html`<button type="button" class="item" data-act="plan" data-id="${m.id}">
                ${avatar(m.name)}
                <div class="item-main"><div class="item-title">${m.name}</div><div class="item-sub wrap">${plan ? describePlan(plan) || 'ترتيبات خاصة' : 'المبلغ العام'}</div></div>
                <div class="item-trail">${m.status && m.status !== 'active' ? html`<span class="badge">${STATUS[m.status]}</span>` : ''}${plan ? html`<span class="badge accent">خاص</span>` : ''}</div>
              </button>`;
            })}</div>`
          : html`<div class="card">${emptyList('لا يوجد خدام بعد.')}</div>`}
      </div>
    </div>`;
  },

  actions: {
    ...finActions,
    amount: (ctx) => openAmountSheet(ctx),
    start: (ctx) => openStartSheet(ctx),
    plan: (ctx, el) => openPlanSheet(ctx, el.dataset.id),
    async 'del-change'(ctx, el) {
      const from = el.dataset.from;
      const yes = await ctx.confirmDialog({
        title: 'حذف تغيير المبلغ؟',
        message: `سيعود المبلغ الشهري إلى ما كان عليه قبل ${formatMonthAr(from)}، ويُعاد حساب المطلوب من الشهور منذ ذلك الشهر. المدفوعات المسجّلة لا تتغير.`,
        confirmLabel: 'حذف',
        danger: true,
      });
      if (!yes) return;
      const res = ctx.store.actions.deleteAmountChange(from);
      ctx.toast(res.ok ? 'تم حذف التغيير' : res.error, { kind: res.ok ? 'ok' : 'bad' });
    },
  },
};
