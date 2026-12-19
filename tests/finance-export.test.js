// The finance exports: every figure in the files must agree with the screens (same balances, same totals),
// numbers must stay real numbers so Excel can add them up, and each export must follow the date range asked for.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../public/js/lib/finance.js';
import * as X from '../public/js/lib/finance-export.js';
import { csvCell, parseCSV, toCSV } from '../public/js/lib/csv.js';
import { LEDGER_TYPES } from '../public/js/lib/labels.js';

const TODAY = '2026-12-10';
const CONFIG = { defaultAmount: 100, changes: [], startMonth: '2026-10', openingBalance: 500, setupAt: Date.parse('2026-10-05T10:00:00Z') };
const servant = (id, name, extra = {}) => ({ id, name, kind: 'servant', status: 'active', createdAt: Date.parse('2026-09-01T10:00:00Z'), ...extra });
let seq = 0;
const base = (extra) => ({ createdAt: ++seq, createdBy: 'u-amin', ...extra });
const pay = (memberId, memberName, month, amount, date, extra = {}) => ({ id: `p${seq + 1}`, type: 'payment', memberId, memberName, month, amount, date, ...base(extra) });
const don = (donorType, donorName, amount, date, extra = {}) => ({ id: `d${seq + 1}`, type: 'donation', donorType, donorName, amount, date, ...base(extra) });
const exp = (category, title, amount, date, extra = {}) => ({ id: `x${seq + 1}`, type: 'expense', category, title, amount, date, ...base(extra) });

const members = [
  servant('a', 'أندرو'),
  servant('b', 'بيشوي'),
  servant('c', 'رامي'),
  servant('d', 'هبة'),
  { id: 'm1', name: 'مخدوم عادي', kind: 'member', status: 'active', createdAt: 1 },
];
const plans = [
  { id: 'b', exempt: true },
  { id: 'c', amount: 50 },
];
// Deliberately out of date order, with two operations on one day (2026-11-03).
const ledger = [
  pay('a', 'أندرو', '2026-11', 100, '2026-11-03'),
  pay('a', 'أندرو', '2026-10', 100, '2026-10-05'),
  exp('bookings', 'حجز الأتوبيس', 20, '2026-11-03'),
  pay('c', 'رامي', '2026-10', 50, '2026-10-07'),
  don('priest', 'أبونا', 300, '2026-10-10', { note: 'من أبونا' }),
  exp('food', 'عشاء', 150, '2026-10-20'),
  don('servant', 'مينا', 200, '2026-11-15', { updatedBy: 'u-assist' }),
  pay('d', 'هبة', '2026-11', 60, '2026-11-20'),
  exp('gifts', 'هدية', 80.5, '2026-11-22'),
  exp('drinks', 'مشروبات', 45.25, '2026-12-01'),
  pay('a', 'أندرو', '2027-01', 100, '2026-12-02'), // paid ahead
];
const fin = F.buildFinanceView({ ledger, plans, config: CONFIG, members, today: TODAY });
const staffName = (uid) => ({ 'u-amin': 'الأمين', 'u-assist': 'المساعد' })[uid] || uid;

// Independent arithmetic (not taken from the code under test).
const SUM_PAYMENTS = 100 + 100 + 50 + 60 + 100;
const SUM_DONATIONS = 300 + 200;
const SUM_EXPENSES = 20 + 150 + 80.5 + 45.25;
const FINAL_BALANCE = 500 + SUM_PAYMENTS + SUM_DONATIONS - SUM_EXPENSES;

const col = (rows, name) => rows[0].indexOf(name);
const cents = (n) => Math.round(n * 100);

test('fixture sanity: the totals the exports must agree with', () => {
  assert.equal(fin.totals.payments, SUM_PAYMENTS);
  assert.equal(fin.totals.donations, SUM_DONATIONS);
  assert.equal(fin.totals.expenses, SUM_EXPENSES);
  assert.equal(fin.totals.balance, FINAL_BALANCE);
  assert.equal(FINAL_BALANCE, 1114.25);
});

test('ledger export: opening row, one row per operation in date order, balance after each, totals row', () => {
  const rows = X.ledgerRows(fin, { staffName });
  const [header, opening, ...rest] = rows;
  assert.equal(header.length, 12);
  assert.ok(rows.every((r) => r.length === header.length), 'every row has the same number of columns');
  const totalsRow = rest.pop();
  assert.equal(rest.length, ledger.length);

  assert.equal(opening[2], 'رصيد افتتاحي');
  assert.equal(opening[col(rows, 'الرصيد بعد العملية (ج.م)')], 500);

  // Dates ascend; the two operations on 2026-11-03 keep the order they were entered in.
  const dates = rest.map((r) => r[0]);
  assert.deepEqual(dates, [...dates].sort());
  assert.ok(dates.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)));
  assert.equal(rest[4][3], 'أندرو');
  assert.equal(rest[5][3], 'حجز الأتوبيس');

  // The balance column is an independent running sum from the opening balance.
  const inCol = col(rows, 'وارد (ج.م)');
  const outCol = col(rows, 'منصرف (ج.م)');
  const balCol = col(rows, 'الرصيد بعد العملية (ج.م)');
  let bal = 500;
  for (const r of rest) {
    bal = (cents(bal) + cents(r[inCol] || 0) - cents(r[outCol] || 0)) / 100;
    assert.equal(r[balCol], bal, `balance after ${r[0]} ${r[3]}`);
    assert.ok((r[inCol] === '') !== (r[outCol] === ''), 'an operation is either money in or money out, never both');
  }
  assert.equal(bal, FINAL_BALANCE);
  assert.equal(rest[rest.length - 1][balCol], fin.days[0].balance, 'the last balance is what the ledger screen shows');

  // Totals row.
  assert.equal(totalsRow[inCol], SUM_PAYMENTS + SUM_DONATIONS);
  assert.equal(totalsRow[outCol], SUM_EXPENSES);
  assert.equal(totalsRow[balCol], FINAL_BALANCE);
  assert.equal(totalsRow[3], `${ledger.length} عملية`);

  // Every amount cell is a real number (not text), so Excel can add it up.
  for (const r of [opening, ...rest, totalsRow]) for (const i of [inCol, outCol, balCol]) assert.ok(r[i] === '' || typeof r[i] === 'number', `${r[0]} column ${i} is a number`);
});

test('ledger export: labels, categories, months, notes and who made / changed each operation', () => {
  const rows = X.ledgerRows(fin, { staffName });
  const byLabel = (label) => rows.find((r) => r[3] === label);
  const donationFromServant = byLabel('مينا');
  assert.equal(donationFromServant[2], LEDGER_TYPES.donation);
  assert.equal(donationFromServant[4], 'خادم', 'category of a donation = who gave');
  assert.equal(donationFromServant[11], 'المساعد', 'last editor');
  const donationFromPriest = byLabel('أبونا');
  assert.equal(donationFromPriest[4], 'أبونا');
  assert.equal(donationFromPriest[9], 'من أبونا', 'note');
  assert.equal(donationFromPriest[10], 'الأمين', 'recorded by');
  assert.equal(donationFromPriest[11], '', 'never edited');
  const gift = byLabel('هدية');
  assert.equal(gift[2], LEDGER_TYPES.expense);
  assert.equal(gift[4], 'هدايا');
  assert.equal(gift[7], 80.5);
  assert.equal(gift[6], '');
  const payment = rows.find((r) => r[3] === 'هبة');
  assert.equal(payment[2], LEDGER_TYPES.payment);
  assert.equal(payment[5], 'نوفمبر 2026', 'which month the payment is for');
  assert.ok(/\S/.test(payment[1]), 'weekday name');
  // Rows of other kinds leave the month column empty.
  assert.equal(gift[5], '');
});

test('ledger export for a date range starts from the balance just before it', () => {
  const rows = X.ledgerRows(fin, { from: '2026-11-01', to: '2026-11-30', staffName });
  const balCol = col(rows, 'الرصيد بعد العملية (ج.م)');
  const inCol = col(rows, 'وارد (ج.م)');
  const outCol = col(rows, 'منصرف (ج.م)');
  assert.equal(rows[1][2], 'رصيد قبل الفترة');
  assert.equal(rows[1][balCol], 500 + 100 + 50 + 300 - 150, 'everything before November');
  const data = rows.slice(2, -1);
  assert.deepEqual(data.map((r) => r[0]), ['2026-11-03', '2026-11-03', '2026-11-15', '2026-11-20', '2026-11-22']);
  const totalsRow = rows[rows.length - 1];
  assert.equal(totalsRow[inCol], 100 + 200 + 60);
  assert.equal(totalsRow[outCol], 20 + 80.5);
  assert.equal(totalsRow[balCol], 800 + 360 - 100.5);
  assert.match(totalsRow[2], /2026-11-01.*2026-11-30/);
  // Open-ended ranges.
  assert.equal(X.ledgerRows(fin, { from: '2026-12-01' }).length, 5, 'header + balance row + 2 December operations + totals');
  assert.equal(X.ledgerRows(fin, { to: '2026-10-07' }).length, 5, 'header + opening row + 2 operations + totals');
  assert.equal(X.ledgerRows(fin, { from: '2030-01-01' }).length, 3, 'a range with nothing in it still has the header, the balance row and the totals');
});

test('ledger export with nothing recorded: opening balance only, and a negative one stays a number', () => {
  const empty = F.buildFinanceView({ ledger: [], plans: [], config: { ...CONFIG, openingBalance: -250 }, members, today: TODAY });
  const rows = X.ledgerRows(empty);
  assert.equal(rows.length, 3);
  const balCol = col(rows, 'الرصيد بعد العملية (ج.م)');
  assert.equal(rows[1][balCol], -250);
  assert.equal(rows[2][balCol], -250);
  const csv = toCSV(rows);
  assert.ok(csv.includes(',-250,'), 'a negative balance is written as -250, not as text');
  assert.ok(!csv.includes("'-250"), 'no apostrophe in front of a negative number');
});

test('daily export: one row per day with income, expenses and the balance at the end of the day', () => {
  const rows = X.dailyRows(fin);
  const [header, ...rest] = rows;
  const totalsRow = rest.pop();
  assert.ok(rows.every((r) => r.length === header.length));
  assert.deepEqual(rest.map((r) => r[0]), ['2026-10-05', '2026-10-07', '2026-10-10', '2026-10-20', '2026-11-03', '2026-11-15', '2026-11-20', '2026-11-22', '2026-12-01', '2026-12-02']);
  const nov3 = rest.find((r) => r[0] === '2026-11-03');
  assert.equal(nov3[col(rows, 'عدد العمليات')], 2);
  assert.equal(nov3[col(rows, 'شهريات الخدام')], 100);
  assert.equal(nov3[col(rows, 'مصروفات')], 20);
  assert.equal(nov3[col(rows, 'صافي اليوم')], 80);
  // The balance at the end of each day equals the ledger export's balance after that day's last operation.
  const ledgerAll = X.ledgerRows(fin);
  const ledgerData = ledgerAll.slice(2, -1);
  for (const r of rest) {
    const last = ledgerData.filter((l) => l[0] === r[0]).pop();
    assert.equal(r[col(rows, 'الرصيد آخر اليوم')], last[col(ledgerAll, 'الرصيد بعد العملية (ج.م)')], r[0]);
  }
  // Totals agree with the screen.
  assert.equal(totalsRow[col(rows, 'شهريات الخدام')], SUM_PAYMENTS);
  assert.equal(totalsRow[col(rows, 'تبرعات')], SUM_DONATIONS);
  assert.equal(totalsRow[col(rows, 'مصروفات')], SUM_EXPENSES);
  assert.equal(totalsRow[col(rows, 'إجمالي الوارد')], SUM_PAYMENTS + SUM_DONATIONS);
  assert.equal(totalsRow[col(rows, 'إجمالي المنصرف')], SUM_EXPENSES);
  assert.equal(totalsRow[col(rows, 'الرصيد آخر اليوم')], FINAL_BALANCE);
  assert.equal(totalsRow[2], ledgerData.length);
});

test('daily export follows the date range and has a sensible totals row when nothing is in range', () => {
  const rows = X.dailyRows(fin, { from: '2026-11-15', to: '2026-12-01' });
  assert.deepEqual(rows.slice(1, -1).map((r) => r[0]), ['2026-11-15', '2026-11-20', '2026-11-22', '2026-12-01']);
  assert.equal(rows[rows.length - 1][col(rows, 'الرصيد آخر اليوم')], 1014.25, 'balance at the end of 1 December (the later 100 paid ahead is outside the range)');
  const none = X.dailyRows(fin, { from: '2031-01-01' });
  assert.equal(none.length, 2);
  assert.equal(none[1][col(none, 'عدد العمليات')], 0);
  assert.equal(none[1][col(none, 'الرصيد آخر اليوم')], 500, 'with no days in range the balance column shows the opening balance');
});

test('dues months: from the first month anyone owes or paid, to the current month or the last month paid ahead', () => {
  assert.deepEqual(X.duesMonths(fin, { today: TODAY }), ['2026-10', '2026-11', '2026-12', '2027-01']);
  assert.deepEqual(X.duesMonths(fin, { today: TODAY, from: '2026-11-15', to: '2026-12-20' }), ['2026-11', '2026-12']);
  const noPaid = F.buildFinanceView({ ledger: [], plans: [], config: CONFIG, members, today: TODAY });
  assert.deepEqual(X.duesMonths(noPaid, { today: TODAY }), ['2026-10', '2026-11', '2026-12']);
  const unconfigured = F.buildFinanceView({ ledger: [], plans: [], config: null, members, today: TODAY });
  assert.deepEqual(X.duesMonths(unconfigured, { today: TODAY }), ['2026-12']);
});

test('dues matrix: who paid what in each month, exemptions, arrears and advance payments', () => {
  const months = X.duesMonths(fin, { today: TODAY });
  const rows = X.duesRows(fin, { months, today: TODAY });
  const [header, ...rest] = rows;
  const totalsRow = rest.pop();
  assert.deepEqual(header.slice(0, 2), ['الخادم', 'الحالة']);
  assert.equal(header.length, 2 + months.length + 4);
  assert.ok(rows.every((r) => r.length === header.length));
  assert.deepEqual(rest.map((r) => r[0]), ['أندرو', 'بيشوي', 'رامي', 'هبة'], 'servants only (not members), sorted by name');
  const row = (name) => rest.find((r) => r[0] === name).slice(2);
  // [Oct, Nov, Dec, Jan, paid, due so far, late, paid ahead]
  assert.deepEqual(row('أندرو'), [100, 100, 0, 100, 300, 300, 100, 100], 'December not paid yet (0), January paid ahead');
  assert.deepEqual(row('بيشوي'), ['معفى', 'معفى', 'معفى', '', 0, 0, 0, 0], 'exempt for every month up to now; January only exists as a column because someone paid ahead');
  assert.deepEqual(row('رامي'), [50, 0, 0, '', 50, 150, 100, 0], 'own amount of 50 a month; January has not started so it stays empty');
  assert.deepEqual(row('هبة'), [0, 60, 0, '', 60, 300, 240, 0], 'partial payment in November');
  // Column totals; the total paid equals the payments in the ledger.
  assert.deepEqual(totalsRow.slice(2, 2 + months.length), [150, 160, 0, 100]);
  assert.equal(totalsRow[2 + months.length], SUM_PAYMENTS);
  assert.equal(totalsRow[2 + months.length], fin.totals.payments, 'the matrix total equals the ledger total of payments');
  assert.equal(totalsRow[3 + months.length], 300 + 0 + 150 + 300);
  assert.equal(totalsRow[4 + months.length], 100 + 0 + 100 + 240);
  assert.equal(totalsRow[5 + months.length], 100);
});

test('dues matrix: a servant who stopped, joined later or has an end month shows empty cells outside their period', () => {
  const people = [servant('e', 'إيهاب', { createdAt: Date.parse('2026-11-20T10:00:00Z') }), servant('f', 'فادي', { status: 'moved' })];
  const view = F.buildFinanceView({ ledger: [pay('f', 'فادي', '2026-10', 100, '2026-10-06')], plans: [{ id: 'f', endMonth: '2026-10' }], config: CONFIG, members: people, today: TODAY });
  const rows = X.duesRows(view, { months: X.duesMonths(view, { today: TODAY }), today: TODAY });
  const e = rows.find((r) => r[0] === 'إيهاب');
  const f = rows.find((r) => r[0] === 'فادي');
  assert.deepEqual(e.slice(2, 5), ['', 0, 0], 'joined in November: nothing due for October');
  assert.deepEqual(f.slice(2, 5), [100, '', ''], 'stopped after October');
  assert.equal(f[1], 'انتقل لخدمة أخرى');
});

test('monthly summary: income by kind, expenses by category, balance at the end of each month (nothing is closed)', () => {
  const rows = X.monthlyRows(fin);
  const [header, ...rest] = rows;
  assert.ok(rows.every((r) => r.length === header.length));
  assert.deepEqual(rest.map((r) => r[0]), ['أكتوبر 2026', 'نوفمبر 2026', 'ديسمبر 2026']);
  const balCol = col(rows, 'الرصيد آخر الشهر');
  assert.deepEqual(rest.map((r) => r[balCol]), [500 + 100 + 50 + 300 - 150, 800 + 100 - 20 + 200 + 60 - 80.5, 1059.5 - 45.25 + 100]);
  assert.equal(rest[rest.length - 1][balCol], FINAL_BALANCE);
  const nov = rest[1];
  assert.equal(nov[col(rows, 'شهريات الخدام')], 160);
  assert.equal(nov[col(rows, 'تبرعات')], 200);
  assert.equal(nov[col(rows, 'مصروفات: هدايا')], 80.5);
  assert.equal(nov[col(rows, 'مصروفات: حجوزات')], 20);
  assert.equal(nov[col(rows, 'إجمالي الوارد')], 360);
  assert.equal(nov[col(rows, 'إجمالي المنصرف')], 100.5);
  assert.equal(nov[col(rows, 'الصافي')], 259.5);
  // Months added up equal the ledger totals.
  const sum = (name) => rest.reduce((t, r) => t + cents(r[col(rows, name)]), 0) / 100;
  assert.equal(sum('إجمالي الوارد'), SUM_PAYMENTS + SUM_DONATIONS);
  assert.equal(sum('إجمالي المنصرف'), SUM_EXPENSES);
  // A range keeps the balance carried in from before it.
  const dec = X.monthlyRows(fin, { from: '2026-12-01' });
  assert.equal(dec.length, 2);
  assert.equal(dec[1][balCol], FINAL_BALANCE);
});

test('exports survive a round trip through CSV: numbers stay numbers, text that looks like a formula is neutralised', () => {
  const hostile = [...ledger, exp('other', '=HYPERLINK("http://x")', 10, '2026-12-03'), don('other', '+cmd|calc', 5, '2026-12-03', { note: '@SUM(A1)' })];
  const view = F.buildFinanceView({ ledger: hostile, plans, config: CONFIG, members, today: TODAY });
  const rows = X.ledgerRows(view, { staffName });
  const text = toCSV(rows);
  assert.ok(text.startsWith('﻿'), 'UTF-8 byte order mark so Excel reads Arabic');
  const back = parseCSV(text);
  assert.equal(back.length, rows.length);
  const hyper = back.find((r) => r[3].includes('HYPERLINK'));
  assert.ok(hyper[3].startsWith("'="), 'formula neutralised');
  const plus = back.find((r) => r[3].includes('cmd'));
  assert.ok(plus[3].startsWith("'+"));
  assert.ok(plus[9].startsWith("'@"));
  const balCol = col(rows, 'الرصيد بعد العملية (ج.م)');
  const last = back[back.length - 2];
  assert.equal(Number(last[balCol]), 1114.25 - 10 + 5);
  assert.equal(csvCell(-5), '-5');
  assert.equal(csvCell(12.5), '12.5');
});

test('file names carry the day the file was made', () => {
  assert.equal(X.exportName('ledger', '2026-12-10'), 'ledger-2026-12-10.csv');
  assert.equal(X.exportName('daily', '2026-12-10'), 'ledger-daily-2026-12-10.csv');
  assert.equal(X.exportName('dues', '2026-12-10'), 'dues-2026-12-10.csv');
  assert.equal(X.exportName('monthly', '2026-12-10'), 'finance-monthly-2026-12-10.csv');
});
