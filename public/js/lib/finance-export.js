// Spreadsheet rows for the finance exports (pure functions, unit-tested in tests/finance-export.test.js).
// Every number is a real number (not text) so Excel can add it up; dates are "YYYY-MM-DD" like the attendance export.
import { DONOR_TYPES, EXPENSE_CATEGORIES, LEDGER_TYPES, STATUS } from './labels.js';
import {
  csvMoney,
  entryLabel,
  formatMonthAr,
  fromCents,
  isMonthKey,
  maxMonth,
  minMonth,
  monthOf,
  monthRange,
  servantAccount,
  signOf,
  toCents,
  totals,
  weekdayAr,
} from './finance.js';

const collator = new Intl.Collator('ar');
const num = (cents) => csvMoney(fromCents(cents));
const inRange = (date, from, to) => (!from || date >= from) && (!to || date <= to);

/** Entries in the range (oldest first) and the balance, in piasters, just before the range starts. */
function slice(fin, { from = '', to = '' } = {}) {
  let bal = toCents(fin.config?.openingBalance || 0);
  const list = [];
  for (const e of fin.entries) {
    if (from && e.date < from) bal += signOf(e) * toCents(e.amount);
    else if (inRange(e.date, from, to)) list.push(e);
  }
  return { list, before: bal };
}

const periodLabel = (from, to) => (from || to ? `${from || 'البداية'} إلى ${to || 'اليوم'}` : 'كل الفترة');

/**
 * One row per operation, oldest first, with the balance after each one.
 * Starts with the opening balance (or the balance before `from`) and ends with the totals of the period.
 */
export function ledgerRows(fin, { from = '', to = '', staffName = (x) => x } = {}) {
  const { list, before } = slice(fin, { from, to });
  const header = ['التاريخ', 'اليوم', 'النوع', 'البيان / الاسم', 'التصنيف', 'عن شهر', 'وارد (ج.م)', 'منصرف (ج.م)', 'الرصيد بعد العملية (ج.م)', 'ملاحظات', 'سجّلها', 'آخر تعديل بواسطة'];
  const rows = [[from || '', '', from ? 'رصيد قبل الفترة' : 'رصيد افتتاحي', '', '', '', '', '', num(before), '', '', '']];
  let bal = before;
  let inC = 0;
  let outC = 0;
  for (const e of list) {
    const c = toCents(e.amount);
    const sign = signOf(e);
    bal += sign * c;
    if (sign > 0) inC += c;
    else outC += c;
    const category = e.type === 'donation' ? DONOR_TYPES[e.donorType] || DONOR_TYPES.other : e.type === 'expense' ? EXPENSE_CATEGORIES[e.category] || EXPENSE_CATEGORIES.other : '';
    rows.push([
      e.date,
      weekdayAr(e.date),
      LEDGER_TYPES[e.type] || '',
      entryLabel(e),
      category,
      e.type === 'payment' ? formatMonthAr(e.month) : '',
      sign > 0 ? num(c) : '',
      sign < 0 ? num(c) : '',
      num(bal),
      e.note || '',
      staffName(e.createdBy) || '',
      e.updatedBy ? staffName(e.updatedBy) : '',
    ]);
  }
  rows.push(['', '', `إجمالي ${periodLabel(from, to)}`, `${list.length} عملية`, '', '', num(inC), num(outC), num(bal), '', '', '']);
  return [header, ...rows];
}

/** One row per day that had operations, oldest first: what came in, what went out, and the balance at the end of the day. */
export function dailyRows(fin, { from = '', to = '' } = {}) {
  const header = ['التاريخ', 'اليوم', 'عدد العمليات', 'شهريات الخدام', 'تبرعات', 'مصروفات', 'إجمالي الوارد', 'إجمالي المنصرف', 'صافي اليوم', 'الرصيد آخر اليوم'];
  const days = [...fin.days].reverse().filter((d) => inRange(d.date, from, to));
  const rows = days.map((d) => {
    const t = totals(d.entries, 0);
    return [d.date, weekdayAr(d.date), d.entries.length, csvMoney(t.payments), csvMoney(t.donations), csvMoney(t.expenses), csvMoney(d.in), csvMoney(d.out), csvMoney(d.net), csvMoney(d.balance)];
  });
  const sum = (i) => csvMoney(rows.reduce((t, r) => t + toCents(r[i]), 0) / 100);
  rows.push([`إجمالي ${periodLabel(from, to)}`, '', rows.reduce((t, r) => t + r[2], 0), sum(3), sum(4), sum(5), sum(6), sum(7), sum(8), rows.length ? rows[rows.length - 1][9] : csvMoney(fin.totals.opening)]);
  return [header, ...rows];
}

/** The months a servants-by-months table should cover: from the first month anything is due or paid to the current one. */
export function duesMonths(fin, { from = '', to = '', today }) {
  const cur = monthOf(today);
  const paid = fin.payments.map((p) => p.month).filter(isMonthKey).sort();
  const first = minMonth(fin.config?.startMonth, paid[0]) || cur;
  const last = maxMonth(cur, paid[paid.length - 1]);
  const lo = from ? maxMonth(first, monthOf(from)) : first;
  const hi = to ? minMonth(last, monthOf(to)) : last;
  return monthRange(lo, hi, 120);
}

/**
 * Servants down the side, months across the top. A cell is what that servant paid for that month (0 = did not pay,
 * empty = nothing due yet or not part of the period, the Arabic word for "exempt" = exempt). The last columns total the months shown.
 */
export function duesRows(fin, { months, today }) {
  const cur = monthOf(today);
  const header = ['الخادم', 'الحالة', ...months.map((m) => formatMonthAr(m)), 'إجمالي المدفوع', 'المطلوب حتى الآن', 'المتأخر', 'مدفوع مقدماً'];
  const colC = months.map(() => 0);
  const rows = [...fin.servants]
    .sort((a, b) => collator.compare(a.name || '', b.name || ''))
    .map((member) => {
      const acc = servantAccount({ member, plan: fin.plans.get(member.id) || null, config: fin.config, payments: fin.payments, today });
      const byMonth = new Map(acc.rows.map((r) => [r.month, r]));
      let paidC = 0;
      let dueC = 0;
      let owedC = 0;
      let advC = 0;
      const cells = months.map((m, i) => {
        const r = byMonth.get(m);
        if (!r) return '';
        const p = toCents(r.paid);
        const d = toCents(r.due);
        paidC += p;
        colC[i] += p;
        if (m <= cur) {
          dueC += d;
          owedC += Math.max(0, d - p);
          advC += Math.max(0, p - d);
        } else advC += p;
        if (!r.liable && p === 0) return '';
        if (r.exempt && p === 0) return 'معفى';
        if (m > cur && p === 0) return ''; // a month that has not started: nothing is late yet, so no "0"
        return num(p);
      });
      return [member.name, STATUS[member.status || 'active'] || '', ...cells, num(paidC), num(dueC), num(owedC), num(advC)];
    });
  const col = (i) => num(rows.reduce((t, r) => t + toCents(r[i] === '' || typeof r[i] === 'string' ? 0 : r[i]), 0));
  const totalsRow = ['الإجمالي', '', ...months.map((_, i) => num(colC[i])), col(2 + months.length), col(3 + months.length), col(4 + months.length), col(5 + months.length)];
  return [header, ...rows, totalsRow];
}

/** One row per calendar month (by the date the money moved) with income by kind, expenses by category and the balance at month end. Not a closing: nothing is locked. */
export function monthlyRows(fin, { from = '', to = '' } = {}) {
  const { list, before } = slice(fin, { from, to });
  const cats = Object.keys(EXPENSE_CATEGORIES);
  const header = ['الشهر', 'شهريات الخدام', 'تبرعات', ...cats.map((c) => `مصروفات: ${EXPENSE_CATEGORIES[c]}`), 'إجمالي الوارد', 'إجمالي المنصرف', 'الصافي', 'الرصيد آخر الشهر'];
  const months = new Map();
  let bal = before;
  for (const e of list) {
    const key = monthOf(e.date);
    if (!months.has(key)) months.set(key, { pay: 0, don: 0, cat: Object.fromEntries(cats.map((c) => [c, 0])), inC: 0, outC: 0, bal });
    const m = months.get(key);
    const c = toCents(e.amount);
    if (e.type === 'payment') m.pay += c;
    else if (e.type === 'donation') m.don += c;
    else m.cat[Object.hasOwn(EXPENSE_CATEGORIES, e.category) ? e.category : 'other'] += c;
    if (signOf(e) > 0) m.inC += c;
    else m.outC += c;
    bal += signOf(e) * c;
    m.bal = bal;
  }
  const rows = [...months.entries()].map(([key, m]) => [formatMonthAr(key), num(m.pay), num(m.don), ...cats.map((c) => num(m.cat[c])), num(m.inC), num(m.outC), num(m.inC - m.outC), num(m.bal)]);
  return [header, ...rows];
}

/** File names of the exports (date = the day the file is made). */
export const exportName = (kind, today) => `${{ ledger: 'ledger', daily: 'ledger-daily', dues: 'dues', monthly: 'finance-monthly' }[kind] || kind}-${today}.csv`;
