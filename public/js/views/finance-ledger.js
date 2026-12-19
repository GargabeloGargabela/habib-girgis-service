// Every operation, day by day, with the running balance (administrators only).
import { html } from '../lib/util.js';
import { icon } from '../ui/kit.js';
import { filterEntries, formatMonthAr, monthOf, totals } from '../lib/finance.js';
import { chipRow, emptyList } from './common.js';
import { dayHead, entryRow, finAfter, financeGate, finNav, money } from './finance-common.js';
import { finActions } from './finance-sheets.js';

const PAGE = 14; // days per page
let f = { type: 'all', q: '', month: '', limit: PAGE };

const TYPES = [
  { id: 'all', label: 'الكل' },
  { id: 'payment', label: 'الشهريات' },
  { id: 'donation', label: 'التبرعات' },
  { id: 'expense', label: 'المصروفات' },
];

export default {
  title: 'العمليات',
  parent: 'finance',
  admin: true,
  after: finAfter,

  enter({ params }) {
    f = { type: 'all', q: params?.q || '', month: '', limit: PAGE };
  },

  render(ctx) {
    const gate = financeGate(ctx);
    if (gate) return html`<div class="stack">${gate}</div>`;
    const fin = ctx.store.finance();
    const filtering = f.type !== 'all' || !!f.q.trim() || !!f.month;
    const days = fin.days
      .map((d) => ({ ...d, entries: filterEntries(d.entries, { type: f.type, month: f.month, query: f.q }).reverse() })) // newest first inside a day
      .filter((d) => d.entries.length);
    const shown = days.flatMap((d) => d.entries);
    const sums = totals(shown, 0);
    const months = [...new Set(fin.entries.map((e) => monthOf(e.date)))].sort().reverse();
    const page = days.slice(0, f.limit);

    return html`<div class="stack">
      ${finNav('finance/ledger')}
      <div class="quick">
        <button type="button" class="qbtn pay" data-act="add-payment">${icon('coins', 24)}<span>شهرية</span></button>
        <button type="button" class="qbtn in" data-act="add-donation">${icon('heart', 24)}<span>تبرع</span></button>
        <button type="button" class="qbtn out" data-act="add-expense">${icon('arrowOut', 24)}<span>مصروف</span></button>
      </div>

      ${chipRow(TYPES, f.type, 'type')}
      <div class="cluster" style="flex-wrap:nowrap">
        <div class="search grow">${icon('search', 18)}<input id="finQ" class="input" data-in="q" type="search" autocomplete="off" placeholder="ابحث بالاسم أو البيان أو المبلغ" value="${f.q}"></div>
        <select class="select" data-ch="month" aria-label="الفترة" style="width:auto;min-width:118px">
          <option value="">كل الفترات</option>${months.map((m) => html`<option value="${m}" ${m === f.month ? 'selected' : ''}>${formatMonthAr(m)}</option>`)}
        </select>
      </div>

      ${filtering ? html`<div class="banner">${icon('search')}<div class="grow">${shown.length} عملية · وارد ${money(sums.income)} · مصروف ${money(sums.expenses)}</div><button type="button" class="btn sm ghost" data-act="clear-filters">مسح</button></div>` : ''}

      ${page.length
        ? html`${page.map((d) => html`<section class="day">${dayHead(d, { totals: !filtering })}<div class="list card">${d.entries.map((e) => entryRow(e, { balance: e.balance }))}</div></section>`)}
          ${days.length > page.length ? html`<button type="button" class="btn ghost block" data-act="more">عرض أيام أقدم (${days.length - page.length})</button>` : ''}
          ${!filtering ? html`<div class="card pad between"><span class="muted">رصيد افتتاحي</span><b>${money(fin.totals.opening, { cur: true })}</b></div>` : ''}`
        : html`<div class="card">${emptyList(filtering ? 'لا توجد عمليات مطابقة.' : 'لا توجد عمليات بعد. ابدأ بتسجيل شهرية أو تبرع أو مصروف.')}</div>`}

      <button type="button" class="btn soft block" data-act="export-finance" data-month="${f.month}">${icon('download', 18)} تصدير ${f.month ? formatMonthAr(f.month) : 'العمليات'} إلى Excel</button>
    </div>`;
  },

  inputs: {
    q(ctx, el) {
      f.q = el.value;
      f.limit = PAGE;
      ctx.rerender();
    },
  },
  changes: {
    month(ctx, el) {
      f.month = el.value;
      f.limit = PAGE;
      ctx.rerender();
    },
  },
  actions: {
    ...finActions,
    type(ctx, el) {
      f.type = el.dataset.v;
      f.limit = PAGE;
      ctx.rerender();
    },
    more(ctx) {
      f.limit += PAGE;
      ctx.rerender();
    },
    'clear-filters'(ctx) {
      f = { type: 'all', q: '', month: '', limit: PAGE };
      ctx.rerender();
    },
  },
};
