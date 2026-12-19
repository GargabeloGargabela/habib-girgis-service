// Monthly dues: who paid and who did not, month by month (administrators only).
import { html } from '../lib/util.js';
import { icon, avatar } from '../ui/kit.js';
import { formatDateAr } from '../lib/dates.js';
import { PAY_STATUS } from '../lib/labels.js';
import { addMonths, formatMonthAr, monthOf, monthStatement } from '../lib/finance.js';
import { chipRow, emptyList } from './common.js';
import { finAfter, financeGate, finNav, money, monthChoices, monthOptions, PAY_TONE } from './finance-common.js';
import { finActions } from './finance-sheets.js';

let month = null;
let filter = 'all';

const FILTERS = [
  { id: 'all', label: 'الكل' },
  { id: 'unpaid', label: 'لم يدفعوا' },
  { id: 'partial', label: 'جزئي' },
  { id: 'paid', label: 'مسدّد' },
  { id: 'other', label: 'معفى / إضافي' },
];
const inFilter = (r, f) => f === 'all' || (f === 'paid' ? r.status === 'paid' || r.status === 'over' : f === 'other' ? r.status === 'exempt' || r.status === 'extra' : r.status === f);

export default {
  title: 'شهريات الخدام',
  parent: 'finance',
  admin: true,
  after: finAfter,

  enter({ st }) {
    month = monthOf(st.today);
    filter = 'all';
  },

  render(ctx) {
    const gate = financeGate(ctx);
    if (gate) return html`<div class="stack">${gate}</div>`;
    const { st, store } = ctx;
    const fin = store.finance();
    month ||= monthOf(st.today);
    const stmt = monthStatement({ month, servants: fin.servants, plans: fin.plans, config: fin.config, payments: fin.payments });
    const rows = stmt.rows.filter((r) => inFilter(r, filter));
    const choices = monthChoices(fin, st.today, [month]);
    const n = (f) => stmt.rows.filter((r) => inFilter(r, f)).length;
    const items = FILTERS.map((f) => ({ id: f.id, label: f.id === 'all' ? f.label : `${f.label} (${n(f.id)})` }));

    return html`<div class="stack">
      ${finNav('finance/dues')}
      <div class="month-nav">
        <button type="button" class="icon-btn" data-act="prev-month" aria-label="الشهر السابق">${icon('back', 22)}</button>
        <select class="select" data-ch="month" aria-label="الشهر">${monthOptions(choices, month)}</select>
        <button type="button" class="icon-btn" data-act="next-month" aria-label="الشهر التالي"><span class="flip">${icon('back', 22)}</span></button>
      </div>

      <div class="tiles">
        <div class="tile fin"><b>${money(stmt.totals.expected)}</b><span>المطلوب</span></div>
        <div class="tile fin"><b style="color:var(--ok)">${money(stmt.totals.collected)}</b><span>المحصّل</span></div>
        <div class="tile fin ${stmt.totals.remaining > 0 ? 'hot' : ''}"><b>${money(stmt.totals.remaining)}</b><span>المتبقي</span></div>
      </div>

      ${chipRow(items, filter, 'filter')}

      ${rows.length
        ? html`<div class="list card">${rows.map((r) => {
            const sub =
              r.status === 'exempt'
                ? 'معفى في هذا الشهر'
                : r.status === 'extra'
                  ? html`دفع ${money(r.paid)} ج.م (دفعة إضافية)`
                  : html`المطلوب ${money(r.due)} · المدفوع ${money(r.paid)}${r.lastDate ? ` · آخر دفعة ${formatDateAr(r.lastDate, { year: false })}` : ''}`;
            return html`<div class="item">
              <button type="button" class="row-main" data-act="open-servant" data-id="${r.member.id}">${avatar(r.member.name)}<div class="item-main"><div class="item-title">${r.member.name}</div><div class="item-sub">${sub}</div></div></button>
              <div class="item-trail"><span class="badge ${PAY_TONE[r.status]}">${PAY_STATUS[r.status]}</span>${r.remaining > 0 ? html`<button type="button" class="btn sm primary" data-act="add-payment" data-member="${r.member.id}" data-month="${month}">دفع</button>` : ''}</div>
            </div>`;
          })}</div>`
        : html`<div class="card">${emptyList(stmt.rows.length ? 'لا يوجد أحد في هذا التصنيف.' : `لا يوجد خدام عليهم اشتراك في ${formatMonthAr(month)}.`)}</div>`}
      <p class="hint">اضغط على اسم الخادم لرؤية حسابه كله (الشهور المتأخرة والمدفوع مقدماً) أو لتحديد مبلغ خاص به أو إعفائه.</p>
      <button type="button" class="btn soft block" data-act="export-finance">${icon('download', 18)} تصدير جدول الشهريات إلى Excel</button>
    </div>`;
  },

  changes: {
    month(ctx, el) {
      month = el.value;
      ctx.rerender();
    },
  },

  actions: {
    ...finActions,
    'prev-month'(ctx) {
      month = addMonths(month || monthOf(ctx.st.today), -1);
      ctx.rerender();
    },
    'next-month'(ctx) {
      month = addMonths(month || monthOf(ctx.st.today), 1);
      ctx.rerender();
    },
    filter(ctx, el) {
      filter = el.dataset.v;
      ctx.rerender();
    },
  },
};
