// Finance home (administrators only): the balance, quick buttons to record things, this month's dues, the latest operations.
import { html } from '../lib/util.js';
import { icon, avatar } from '../ui/kit.js';
import { formatMonthAr, monthOf, monthStatement } from '../lib/finance.js';
import { sectionTitle, emptyList } from './common.js';
import { entryRow, finAfter, financeGate, finNav, money } from './finance-common.js';
import { finActions } from './finance-sheets.js';

export default {
  title: 'الماليات',
  admin: true,
  after: finAfter,

  render(ctx) {
    const gate = financeGate(ctx);
    if (gate) return html`<div class="stack">${gate}</div>`;
    const { st, store } = ctx;
    const fin = store.finance();
    const t = fin.totals;
    const month = monthOf(st.today);
    const stmt = monthStatement({ month, servants: fin.servants, plans: fin.plans, config: fin.config, payments: fin.payments });
    const pct = stmt.totals.expected > 0 ? Math.min(100, Math.round((stmt.totals.collected / stmt.totals.expected) * 100)) : 0;
    const open = stmt.rows.filter((r) => r.status === 'unpaid' || r.status === 'partial');
    const c = stmt.counts;
    const recent = fin.days.flatMap((d) => [...d.entries].reverse()).slice(0, 6);

    return html`<div class="stack">
      ${finNav('finance')}

      <section class="card accent pad stack balance-card" aria-label="الرصيد">
        <div class="muted">الرصيد الحالي</div>
        <div class="balance">${money(t.balance, { tone: true })} <span class="cur">ج.م</span></div>
        <dl class="breakdown">
          <div><dt>رصيد افتتاحي</dt><dd>${money(t.opening)}</dd></div>
          <div><dt>+ شهريات الخدام</dt><dd>${money(t.payments)}</dd></div>
          <div><dt>+ تبرعات</dt><dd>${money(t.donations)}</dd></div>
          <div><dt>− مصروفات</dt><dd>${money(t.expenses)}</dd></div>
        </dl>
        <p class="hint">الرصيد = الافتتاحي + الشهريات + التبرعات − المصروفات. يتراكم تلقائياً بدون تقفيل للشهر.</p>
      </section>

      <div class="quick">
        <button type="button" class="qbtn pay" data-act="add-payment">${icon('coins', 26)}<span>تسجيل شهرية</span></button>
        <button type="button" class="qbtn in" data-act="add-donation">${icon('heart', 26)}<span>إضافة تبرع</span></button>
        <button type="button" class="qbtn out" data-act="add-expense">${icon('arrowOut', 26)}<span>إضافة مصروف</span></button>
      </div>

      <section class="card pad stack" aria-label="شهرية هذا الشهر">
        <div class="between"><h2>شهرية ${formatMonthAr(month)}</h2><a class="btn sm soft" href="#/finance/dues">كل الخدام</a></div>
        ${stmt.rows.length
          ? html`<div class="progress" aria-hidden="true"><i style="width:${pct}%"></i></div>
              <div class="between small"><span>تم تحصيل ${money(stmt.totals.collected)} من ${money(stmt.totals.expected)} ج.م</span><b>${pct}%</b></div>
              <div class="cluster">
                <span class="badge ok">مسدّد ${c.paid + c.over}</span>
                ${c.partial ? html`<span class="badge warn">جزئي ${c.partial}</span>` : ''}
                <span class="badge ${c.unpaid ? 'bad' : ''}">لم يدفع ${c.unpaid}</span>
                ${c.exempt ? html`<span class="badge">معفى ${c.exempt}</span>` : ''}
              </div>
              ${open.length
                ? html`<div class="list">${open.slice(0, 4).map(
                    (r) => html`<div class="item">
                      <button type="button" class="row-main" data-act="open-servant" data-id="${r.member.id}">${avatar(r.member.name, 36)}<div class="item-main"><div class="item-title">${r.member.name}</div><div class="item-sub">${r.status === 'partial' ? 'دفع جزءاً، ' : ''}متبقي ${money(r.remaining)} ج.م</div></div></button>
                      <button type="button" class="btn sm primary" data-act="add-payment" data-member="${r.member.id}" data-month="${month}">دفع</button>
                    </div>`,
                  )}</div>${open.length > 4 ? html`<a class="small" href="#/finance/dues">و ${open.length - 4} آخرين لم يكملوا…</a>` : ''}`
                : html`<p class="small" style="color:var(--ok)">${icon('check', 16)} الكل مسدّد هذا الشهر.</p>`}`
          : html`<p class="muted">لا يوجد خدام عليهم اشتراك هذا الشهر. أضف الخدام من «المزيد ← الفريق والصلاحيات» فيظهرون هنا تلقائياً.</p>`}
      </section>

      <div>
        ${sectionTitle('آخر العمليات', html`<a href="#/finance/ledger">كل العمليات</a>`)}
        ${recent.length ? html`<div class="list card">${recent.map((e) => entryRow(e, { balance: e.balance }))}</div>` : html`<div class="card">${emptyList('لا توجد عمليات بعد. ابدأ بتسجيل شهرية أو تبرع أو مصروف.')}</div>`}
      </div>

      <section class="card pad stack" aria-label="تصدير">
        <div><b>تصدير الماليات</b><div class="muted small">كل عملية بتاريخها والرصيد بعدها، وملخص كل يوم وكل شهر، وجدول الشهريات لكل خادم (ملفات Excel).</div></div>
        <button type="button" class="btn soft block" data-act="export-finance">${icon('download', 18)} تصدير إلى Excel</button>
      </section>
    </div>`;
  },

  actions: { ...finActions },
};
