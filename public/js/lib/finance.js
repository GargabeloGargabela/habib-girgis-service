// Finance logic: pure functions, no UI and no database (unit-tested in tests/finance.test.js).
//
// Model (all of it is visible to administrators only):
//   * ledger entries: payment (a servant's monthly subscription for a given month), donation, expense.
//     Each has a calendar date ("YYYY-MM-DD", the day the money moved) and an amount > 0.
//   * config: the default monthly amount (with dated changes), the first month of collection, the opening balance.
//   * plans: one servant's own arrangement (different amount, exemptions, first/last month).
// The balance is cumulative: opening + payments + donations - expenses. There is NO month closing.
// Money is handled in integer piasters internally so that 0.1 + 0.2 style errors never reach the screen.
import { isValidISO, isoFromMs, weekdayOf, WEEKDAYS_AR, MONTHS_AR } from './dates.js';
import { toLatinDigits, normalizeArabic, searchTokens, matchesTokens } from './arabic.js';
import { LEDGER_TYPES, EXPENSE_CATEGORIES, DONOR_TYPES } from './labels.js';

export const MAX_AMOUNT = 10000000;
export const DEFAULT_MONTHLY_AMOUNT = 100;
export const MAX_AMOUNT_CHANGES = 60; // firestore.rules allows at most 60
export const PAYER_STATUSES = ['active', 'irregular']; // servants who are expected to pay (moved / lapsed ones are not)

// ------------------------------------------------------------------ months ("YYYY-MM")
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
export const isMonthKey = (s) => typeof s === 'string' && MONTH_RE.test(s);
export const monthOf = (iso) => String(iso || '').slice(0, 7);
const mIndex = (k) => {
  const m = MONTH_RE.exec(k);
  return m ? Number(m[1]) * 12 + (Number(m[2]) - 1) : NaN;
};
const fromIndex = (i) => `${String(Math.floor(i / 12)).padStart(4, '0')}-${String((i % 12) + 1).padStart(2, '0')}`;
export const addMonths = (k, n) => fromIndex(mIndex(k) + n);
/** a - b in whole months. */
export const diffMonths = (a, b) => mIndex(a) - mIndex(b);
/** Every month from `from` to `to`, inclusive (empty when `to` is earlier). */
export function monthRange(from, to, cap = 600) {
  const out = [];
  if (!isMonthKey(from) || !isMonthKey(to)) return out;
  for (let i = mIndex(from); i <= mIndex(to) && out.length < cap; i++) out.push(fromIndex(i));
  return out;
}
export const maxMonth = (a, b) => (!a ? b || null : !b ? a : a >= b ? a : b);
export const minMonth = (a, b) => (!a ? b || null : !b ? a : a <= b ? a : b);
export function formatMonthAr(k, { year = true } = {}) {
  const m = MONTH_RE.exec(k);
  return m ? `${MONTHS_AR[Number(m[2]) - 1]}${year ? ' ' + m[1] : ''}` : '';
}

// ------------------------------------------------------------------ money
export const toCents = (x) => Math.round(Number(x) * 100);
export const fromCents = (c) => Math.round(c) / 100;
export const round2 = (x) => fromCents(toCents(x));

/**
 * Reads an amount typed by a person: Arabic-Indic or Latin digits, an Arabic decimal separator or "." or ","
 * as the decimal mark, and thousands separators (Latin or Arabic). Returns NaN when it is not a plain number.
 */
export function parseAmount(input) {
  if (typeof input === 'number') return Number.isFinite(input) ? input : NaN;
  let s = toLatinDigits(input).replace(/[\s ٬_]/g, '').replace(/٫/g, '.');
  if (!s) return NaN;
  const dots = (s.match(/\./g) || []).length;
  const commas = (s.match(/,/g) || []).length;
  if (dots && commas) {
    // the later of the two is the decimal mark, the other one groups thousands
    const decimal = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
    const group = decimal === '.' ? ',' : '.';
    if ((s.match(new RegExp('\\' + decimal, 'g')) || []).length > 1) return NaN;
    s = s.split(group).join('').replace(decimal, '.');
  } else if (commas) {
    // "1,250" groups thousands; "12,5" is a decimal comma
    s = commas === 1 && !/^\d{1,3},\d{3}$/.test(s) ? s.replace(',', '.') : s.split(',').join('');
  } else if (dots > 1) {
    return NaN;
  }
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

/** 1250 -> "1,250"; 12.5 -> "12.50"; -3 -> "-3" (Latin digits; the screens wrap it in an LTR run). */
export function formatMoney(n) {
  const v = round2(Number(n) || 0);
  const abs = Math.abs(v);
  const frac = toCents(abs) % 100 !== 0;
  const s = abs.toLocaleString('en-US', { minimumFractionDigits: frac ? 2 : 0, maximumFractionDigits: 2 });
  return (v < 0 ? '-' : '') + s;
}

/** Plain number for spreadsheets: no grouping, "." decimal, no trailing zeros. */
export const csvMoney = (n) => round2(Number(n) || 0);

// ------------------------------------------------------------------ settings
/** The monthly amount in force for `month`: the base amount, replaced by the latest dated change on or before it. */
export function defaultAmountFor(config, month) {
  let amount = Number(config?.defaultAmount ?? DEFAULT_MONTHLY_AMOUNT);
  const changes = [...(config?.changes || [])].filter((c) => isMonthKey(c?.from)).sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  for (const c of changes) if (c.from <= month) amount = Number(c.amount);
  return amount;
}

/**
 * New { defaultAmount, changes } after setting the monthly amount from `fromMonth` onward.
 * Earlier months keep the amount they had, so changing the amount never rewrites history.
 */
export function setDefaultAmount(config, amount, fromMonth) {
  const value = round2(amount);
  const start = config?.startMonth || null;
  let defaultAmount = Number(config?.defaultAmount ?? DEFAULT_MONTHLY_AMOUNT);
  let changes = [...(config?.changes || [])].filter((c) => isMonthKey(c?.from)).map((c) => ({ from: c.from, amount: Number(c.amount) }));
  if (!fromMonth || (start && fromMonth <= start)) {
    defaultAmount = value;
    changes = changes.filter((c) => c.from > (fromMonth || start || '0000-00'));
  } else {
    changes = changes.filter((c) => c.from !== fromMonth);
    changes.push({ from: fromMonth, amount: value });
  }
  changes.sort((a, b) => (a.from < b.from ? -1 : 1));
  return { defaultAmount, changes };
}

export function removeAmountChange(config, from) {
  return { defaultAmount: config.defaultAmount, changes: (config.changes || []).filter((c) => c.from !== from) };
}

// ------------------------------------------------------------------ who owes what
export const servantsOf = (members) => members.filter((m) => m.kind === 'servant');

/** First month a servant is expected to pay: their own plan, else the collection start (or later for servants who joined afterwards). */
export function liabilityStart(member, plan, config) {
  if (isMonthKey(plan?.startMonth)) return plan.startMonth;
  const base = isMonthKey(config?.startMonth) ? config.startMonth : null;
  if (base && config?.setupAt && member?.createdAt && member.createdAt > config.setupAt) {
    return maxMonth(base, monthOf(isoFromMs(member.createdAt)));
  }
  return base;
}

/** What `member` owes for `month`: { liable, exempt, amount }. */
export function dueFor({ member, plan, config }, month) {
  const start = liabilityStart(member, plan, config);
  if (!start || month < start) return { liable: false, exempt: false, amount: 0 };
  if (isMonthKey(plan?.endMonth) && month > plan.endMonth) return { liable: false, exempt: false, amount: 0 };
  if (plan?.exempt === true || (plan?.exemptMonths || []).includes(month)) return { liable: true, exempt: true, amount: 0 };
  let amount = defaultAmountFor(config, month);
  if (plan && plan.amount != null && Number.isFinite(Number(plan.amount)) && (!isMonthKey(plan.amountFrom) || month >= plan.amountFrom)) amount = Number(plan.amount);
  return { liable: true, exempt: amount === 0, amount: round2(amount) };
}

/** none = not part of this month; extra = money came in although nothing was due (exempt / outside the period). */
export function statusOf(dueC, paidC, liable) {
  if (!liable || dueC === 0) return paidC > 0 ? 'extra' : liable ? 'exempt' : 'none';
  if (paidC <= 0) return 'unpaid';
  if (paidC < dueC) return 'partial';
  return paidC === dueC ? 'paid' : 'over';
}

const STATUS_ORDER = { unpaid: 0, partial: 1, over: 2, paid: 3, extra: 4, exempt: 5, none: 6 };
const collator = new Intl.Collator('ar');
const planOf = (plans, id) => (plans instanceof Map ? plans.get(id) : plans?.[id]) || null;

function paymentsByMember(payments, month = null) {
  const map = new Map();
  for (const p of payments) {
    if (p.type !== 'payment' || (month && p.month !== month)) continue;
    if (!map.has(p.memberId)) map.set(p.memberId, []);
    map.get(p.memberId).push(p);
  }
  return map;
}
const sumC = (list) => list.reduce((t, e) => t + toCents(e.amount), 0);
const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.createdAt || 0) - (b.createdAt || 0));

/**
 * Who paid and who did not for one month.
 * rows: { member, due, paid, remaining, status, payments, lastDate }; totals in pounds.
 */
export function monthStatement({ month, servants, plans, config, payments }) {
  const mine = paymentsByMember(payments, month);
  const rows = [];
  let expectedC = 0;
  let collectedC = 0;
  let remainingC = 0;
  const counts = { unpaid: 0, partial: 0, paid: 0, over: 0, exempt: 0, extra: 0 };
  for (const member of servants) {
    const list = (mine.get(member.id) || []).slice().sort(byDate);
    const payer = PAYER_STATUSES.includes(member.status || 'active');
    const due = dueFor({ member, plan: planOf(plans, member.id), config }, month);
    const expected = payer && due.liable;
    if (!expected && !list.length) continue; // not part of this month
    const dueC = expected ? toCents(due.amount) : 0;
    const paidC = sumC(list);
    const status = statusOf(dueC, paidC, expected);
    const leftC = Math.max(0, dueC - paidC);
    rows.push({ member, due: fromCents(dueC), paid: fromCents(paidC), remaining: fromCents(leftC), status, exempt: due.exempt, payments: list, lastDate: list.length ? list[list.length - 1].date : null });
    expectedC += dueC;
    collectedC += paidC;
    remainingC += leftC;
    counts[status]++;
  }
  rows.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || collator.compare(a.member.name || '', b.member.name || ''));
  return { month, rows, counts, totals: { expected: fromCents(expectedC), collected: fromCents(collectedC), remaining: fromCents(remainingC) } };
}

/** One servant's months from the first one they owe up to now (and any month they paid ahead). */
export function servantAccount({ member, plan, config, payments, today }) {
  const mine = (paymentsByMember(payments).get(member.id) || []).slice().sort(byDate);
  const paidBy = new Map();
  for (const p of mine) paidBy.set(p.month, (paidBy.get(p.month) || 0) + toCents(p.amount));
  const cur = monthOf(today);
  const paidMonths = [...paidBy.keys()].sort();
  const start = liabilityStart(member, plan, config);
  const first = minMonth(start, paidMonths[0]) || cur;
  const last = maxMonth(cur, paidMonths[paidMonths.length - 1]);
  const rows = monthRange(first, last, 240).map((month) => {
    const due = dueFor({ member, plan, config }, month);
    const dueC = toCents(due.amount);
    const paidC = paidBy.get(month) || 0;
    return { month, due: due.amount, paid: fromCents(paidC), remaining: fromCents(Math.max(0, dueC - paidC)), status: statusOf(dueC, paidC, due.liable), exempt: due.exempt, liable: due.liable, future: month > cur };
  });
  let owedC = 0;
  let advanceC = 0;
  let paidC = 0;
  let dueC = 0;
  for (const r of rows) {
    const d = toCents(r.due);
    const p = toCents(r.paid);
    paidC += p;
    if (r.month <= cur) {
      dueC += d;
      owedC += Math.max(0, d - p);
      advanceC += Math.max(0, p - d);
    } else advanceC += p;
  }
  return { start, rows, payments: mine, totals: { due: fromCents(dueC), paid: fromCents(paidC), owed: fromCents(owedC), advance: fromCents(advanceC) } };
}

/** The month a new payment should default to: the oldest unpaid one up to now, else the next one that is not fully paid. */
export function suggestMonth({ member, plan, config, payments, today }) {
  const cur = monthOf(today);
  const acc = servantAccount({ member, plan, config, payments, today });
  const open = acc.rows.find((r) => r.month <= cur && r.remaining > 0);
  if (open) return open.month;
  const paidBy = new Map(acc.rows.map((r) => [r.month, toCents(r.paid)]));
  for (let i = 0, m = cur; i < 60; i++, m = addMonths(m, 1)) {
    const due = dueFor({ member, plan, config }, m);
    if (toCents(due.amount) > (paidBy.get(m) || 0)) return m;
  }
  return cur;
}

/**
 * Spreads one payment over the months it settles, oldest first, starting at `startMonth`.
 * Paying less than a month's due leaves that month partial; paying more rolls into the following months.
 * Months that need nothing (already paid, exempt, outside the period) are skipped.
 */
export function allocatePayment({ amount, startMonth, dueOf, paidOf, maxMonths = 36 }) {
  let remaining = toCents(amount);
  const parts = [];
  let month = startMonth;
  for (let i = 0; i < maxMonths && remaining > 0; i++, month = addMonths(month, 1)) {
    const need = Math.max(0, toCents(dueOf(month)) - toCents(paidOf(month)));
    if (need <= 0) continue;
    const take = Math.min(need, remaining);
    parts.push({ month, amount: fromCents(take) });
    remaining -= take;
  }
  if (remaining > 0) {
    // nothing left to settle in the horizon: the rest sits on the last month (or the chosen one) as an overpayment
    if (parts.length) parts[parts.length - 1].amount = fromCents(toCents(parts[parts.length - 1].amount) + remaining);
    else parts.push({ month: startMonth, amount: fromCents(remaining) });
  }
  return parts;
}

// ------------------------------------------------------------------ the ledger
const SIGN = { payment: 1, donation: 1, expense: -1 };
export const signOf = (e) => SIGN[e.type] ?? 0;
export const compareEntries = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.createdAt || 0) - (b.createdAt || 0) || (String(a.id) < String(b.id) ? -1 : 1));
export const sortEntries = (entries) => [...entries].sort(compareEntries);

export function donorLabel(e) {
  if (e.donorType === 'servant') return e.memberName || e.donorName || 'خادم';
  if (e.donorType === 'priest') return e.donorName || DONOR_TYPES.priest;
  return e.donorName || 'تبرع عام';
}

/** The main line of an entry in lists. */
export function entryLabel(e) {
  if (e.type === 'payment') return e.memberName || 'خادم';
  if (e.type === 'donation') return donorLabel(e);
  return e.title || EXPENSE_CATEGORIES[e.category] || 'مصروف';
}

/** The second line: what kind of entry it is. */
export function entryKind(e) {
  if (e.type === 'payment') return `شهرية ${formatMonthAr(e.month)}`;
  if (e.type === 'donation') return `تبرع من ${DONOR_TYPES[e.donorType] || DONOR_TYPES.other}`;
  return `مصروف · ${EXPENSE_CATEGORIES[e.category] || EXPENSE_CATEGORIES.other}`;
}

/** Entries grouped by day, newest day first; each day carries its in / out / net and the balance at its end. */
export function ledgerDays(entries, opening = 0) {
  let bal = toCents(opening);
  const days = [];
  let cur = null;
  for (const e of sortEntries(entries)) {
    if (!cur || cur.date !== e.date) {
      cur = { date: e.date, entries: [], inC: 0, outC: 0, balC: bal };
      days.push(cur);
    }
    const c = toCents(e.amount);
    if (signOf(e) > 0) cur.inC += c;
    else cur.outC += c;
    bal += signOf(e) * c;
    cur.balC = bal;
    cur.entries.push({ ...e, balance: fromCents(bal) });
  }
  return days
    .map((d) => ({ date: d.date, entries: d.entries, in: fromCents(d.inC), out: fromCents(d.outC), net: fromCents(d.inC - d.outC), balance: fromCents(d.balC) }))
    .reverse();
}

export function totals(entries, opening = 0) {
  let pay = 0;
  let don = 0;
  let exp = 0;
  const byCategory = {};
  const byDonor = {};
  for (const e of entries) {
    const c = toCents(e.amount);
    if (e.type === 'payment') pay += c;
    else if (e.type === 'donation') {
      don += c;
      byDonor[e.donorType || 'other'] = (byDonor[e.donorType || 'other'] || 0) + c;
    } else if (e.type === 'expense') {
      exp += c;
      byCategory[e.category || 'other'] = (byCategory[e.category || 'other'] || 0) + c;
    }
  }
  const per = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, fromCents(v)]));
  return {
    opening: round2(opening),
    payments: fromCents(pay),
    donations: fromCents(don),
    expenses: fromCents(exp),
    income: fromCents(pay + don),
    balance: fromCents(toCents(opening) + pay + don - exp),
    byCategory: per(byCategory),
    byDonor: per(byDonor),
    count: entries.length,
  };
}

/** Cash movement per calendar month (by the date money moved), with the balance at each month's end. Informational: nothing is ever closed. */
export function monthlySummary(entries, opening = 0) {
  let bal = toCents(opening);
  const months = new Map();
  for (const e of sortEntries(entries)) {
    const key = monthOf(e.date);
    if (!months.has(key)) months.set(key, { month: key, inC: 0, outC: 0, balC: bal });
    const m = months.get(key);
    const c = toCents(e.amount);
    if (signOf(e) > 0) m.inC += c;
    else m.outC += c;
    bal += signOf(e) * c;
    m.balC = bal;
  }
  return [...months.values()].map((m) => ({ month: m.month, in: fromCents(m.inC), out: fromCents(m.outC), net: fromCents(m.inC - m.outC), balance: fromCents(m.balC) }));
}

export function entrySearchText(e) {
  return normalizeArabic([entryLabel(e), e.memberName, e.donorName, e.title, e.note, LEDGER_TYPES[e.type], EXPENSE_CATEGORIES[e.category], DONOR_TYPES[e.donorType], e.month ? formatMonthAr(e.month) : '', e.date, e.amount].filter((x) => x !== undefined && x !== null && x !== '').join(' '));
}

export function filterEntries(entries, { type = 'all', month = null, from = null, to = null, query = '' } = {}) {
  const tokens = searchTokens(query);
  return entries.filter(
    (e) =>
      (type === 'all' || e.type === type) &&
      (!month || monthOf(e.date) === month) &&
      (!from || e.date >= from) &&
      (!to || e.date <= to) &&
      (!tokens.length || matchesTokens(entrySearchText(e), tokens)),
  );
}

export const weekdayAr = (iso) => (isValidISO(iso) ? WEEKDAYS_AR[weekdayOf(iso)] : '');

// ------------------------------------------------------------------ validation (mirrors firestore.rules)
/**
 * Cleans what a form produced into the document to store. `servants` resolves memberId -> name.
 * Returns { value, errors } where errors is { fieldName: message }.
 */
export function cleanEntry(input, type, { servantName = () => '' } = {}) {
  const errors = {};
  const date = String(input.date || '').trim();
  if (!isValidISO(date)) errors.date = 'اختر تاريخاً صحيحاً';
  const amount = parseAmount(input.amount);
  if (!(amount > 0)) errors.amount = 'اكتب مبلغاً أكبر من صفر';
  else if (amount > MAX_AMOUNT) errors.amount = 'المبلغ كبير جداً';
  const value = { type, date, amount: round2(amount) };
  const note = String(input.note || '').trim();
  if (note) value.note = note.slice(0, 500);

  if (type === 'payment') {
    const memberId = String(input.memberId || '');
    if (!memberId) errors.member = 'اختر الخادم';
    else value.memberName = String(servantName(memberId) || input.memberName || '').slice(0, 120);
    value.memberId = memberId;
    if (!isMonthKey(input.month)) errors.month = 'اختر الشهر';
    value.month = input.month;
  } else if (type === 'donation') {
    const donorType = Object.hasOwn(DONOR_TYPES, input.donorType) ? input.donorType : 'other';
    value.donorType = donorType;
    if (donorType === 'servant') {
      const memberId = String(input.memberId || '');
      if (!memberId) errors.member = 'اختر الخادم';
      else {
        value.memberId = memberId;
        value.memberName = String(servantName(memberId) || input.memberName || '').slice(0, 120);
      }
    } else {
      const name = String(input.donorName || '').trim().slice(0, 120);
      value.donorName = name || (donorType === 'priest' ? DONOR_TYPES.priest : 'تبرع عام');
    }
  } else if (type === 'expense') {
    const category = Object.hasOwn(EXPENSE_CATEGORIES, input.category) ? input.category : null;
    if (!category) errors.category = 'اختر نوع المصروف';
    value.category = category || 'other';
    value.title = String(input.title || '').trim().slice(0, 200) || EXPENSE_CATEGORIES[value.category];
  } else errors.type = 'نوع غير معروف';
  return { value, errors };
}

/** A servant's arrangement, cleaned. Empty arrangements return { empty: true } (the document is then removed). */
export function cleanPlan(input) {
  const errors = {};
  const out = {};
  const custom = input.custom === true || input.custom === 'on';
  if (custom) {
    const amount = parseAmount(input.amount);
    if (!(amount >= 0) || amount > 1000000) errors.amount = 'اكتب مبلغاً صحيحاً (صفر أو أكثر)';
    else out.amount = round2(amount);
    if (isMonthKey(input.amountFrom)) out.amountFrom = input.amountFrom;
  }
  if (input.exempt === true || input.exempt === 'on') out.exempt = true;
  const months = [...new Set((input.exemptMonths || []).filter(isMonthKey))].sort();
  if (months.length) out.exemptMonths = months.slice(0, 240);
  if (isMonthKey(input.startMonth)) out.startMonth = input.startMonth;
  if (isMonthKey(input.endMonth)) out.endMonth = input.endMonth;
  if (out.startMonth && out.endMonth && out.endMonth < out.startMonth) errors.endMonth = 'شهر النهاية قبل شهر البداية';
  const note = String(input.note || '').trim();
  if (note) out.note = note.slice(0, 300);
  return { value: out, errors, empty: !Object.keys(out).length };
}

/** Like parseAmount but accepts a leading minus (an opening balance can be negative). */
export function parseSigned(input) {
  const s = toLatinDigits(input).trim();
  const neg = /^[-−–]/.test(s);
  const n = parseAmount(neg ? s.slice(1) : s);
  return neg ? -n : n;
}

export function cleanConfig(input) {
  const errors = {};
  const amount = parseAmount(input.defaultAmount);
  if (!(amount >= 0) || amount > 1000000) errors.defaultAmount = 'اكتب مبلغاً صحيحاً (صفر أو أكثر)';
  const raw = input.openingBalance;
  const opening = raw === '' || raw == null ? 0 : parseSigned(raw);
  if (!Number.isFinite(opening) || Math.abs(opening) > MAX_AMOUNT) errors.openingBalance = 'اكتب رقماً صحيحاً (يمكن أن يكون بالسالب)';
  if (!isMonthKey(input.startMonth)) errors.startMonth = 'اختر الشهر الذي يبدأ منه التحصيل';
  return { value: { defaultAmount: round2(amount), startMonth: input.startMonth, openingBalance: round2(opening) }, errors };
}

// ------------------------------------------------------------------ describing changes (change log)
const FIELD_LABELS = { amount: 'المبلغ', date: 'التاريخ', month: 'عن شهر', memberName: 'الخادم', donorType: 'نوع المتبرع', donorName: 'المتبرع', category: 'النوع', title: 'البيان', note: 'ملاحظات' };
const shown = (k, v) => {
  if (v === undefined || v === null || v === '') return 'فارغ';
  if (k === 'amount') return `${formatMoney(v)} ج.م`;
  if (k === 'month') return formatMonthAr(v);
  if (k === 'category') return EXPENSE_CATEGORIES[v] || v;
  if (k === 'donorType') return DONOR_TYPES[v] || v;
  return String(v);
};

/** One-line description of an entry, used in the change log. */
export function describeEntry(e) {
  const money = `${formatMoney(e.amount)} ج.م`;
  if (e.type === 'payment') return `شهرية ${e.memberName || ''} — ${money} عن ${formatMonthAr(e.month)} (${e.date})`.replace(/\s+/g, ' ');
  if (e.type === 'donation') return `تبرع من ${donorLabel(e)} — ${money} (${e.date})`;
  const cat = EXPENSE_CATEGORIES[e.category] || '';
  const title = e.title && e.title !== cat ? `: ${e.title}` : '';
  return `مصروف ${cat}${title} — ${money} (${e.date})`.replace(/\s+/g, ' ');
}

/** Arabic change lines such as "amount: 50 EGP -> 70 EGP" for the user-facing fields that changed. */
export function diffEntries(before, after) {
  const out = [];
  for (const k of Object.keys(FIELD_LABELS)) {
    const a = before?.[k] ?? '';
    const b = after?.[k] ?? '';
    if (a !== b) out.push(`${FIELD_LABELS[k]}: ${shown(k, before?.[k])} ← ${shown(k, after?.[k])}`);
  }
  return out;
}

export function describePlan(plan) {
  if (!plan) return '';
  const parts = [];
  if (plan.exempt) parts.push('معفى من الاشتراك');
  if (plan.amount != null) parts.push(`مبلغ خاص ${formatMoney(plan.amount)} ج.م${plan.amountFrom ? ' من ' + formatMonthAr(plan.amountFrom) : ''}`);
  if (plan.exemptMonths?.length) parts.push(`معفى في ${plan.exemptMonths.length} ${plan.exemptMonths.length > 10 ? 'شهراً' : 'شهور'}`);
  if (plan.startMonth) parts.push(`يبدأ من ${formatMonthAr(plan.startMonth)}`);
  if (plan.endMonth) parts.push(`ينتهي في ${formatMonthAr(plan.endMonth)}`);
  return parts.join(' · ');
}

/** Everything the screens need, computed once per data change. */
export function buildFinanceView({ ledger, plans, config, members, today }) {
  const configured = !!config;
  const cfg = config ? { ...config, changes: config.changes || [] } : null;
  const opening = Number(cfg?.openingBalance || 0);
  const servants = servantsOf(members);
  const planMap = new Map(plans.map((p) => [p.id, p]));
  return {
    configured,
    config: cfg,
    plans: planMap,
    servants,
    entries: sortEntries(ledger),
    days: ledgerDays(ledger, opening),
    totals: totals(ledger, opening),
    payments: ledger.filter((e) => e.type === 'payment'),
    today,
  };
}
