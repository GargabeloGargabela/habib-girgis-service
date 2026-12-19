import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../public/js/lib/finance.js';
import { can } from '../public/js/lib/perm.js';

const TODAY = '2026-12-10';
const CONFIG = { defaultAmount: 100, changes: [], startMonth: '2026-10', openingBalance: 0, setupAt: Date.parse('2026-10-05T10:00:00Z') };
const servant = (id, name, extra = {}) => ({ id, name, kind: 'servant', status: 'active', createdAt: Date.parse('2026-09-01T10:00:00Z'), ...extra });
const pay = (memberId, month, amount, date, extra = {}) => ({ id: `p-${memberId}-${month}-${amount}-${date}`, type: 'payment', memberId, memberName: memberId, month, amount, date, createdAt: 1, ...extra });
const don = (id, amount, date, extra = {}) => ({ id, type: 'donation', donorType: 'other', donorName: 'x', amount, date, createdAt: 1, ...extra });
const exp = (id, amount, date, extra = {}) => ({ id, type: 'expense', category: 'food', title: 't', amount, date, createdAt: 1, ...extra });

test('months: keys, arithmetic across years, ranges, Arabic names', () => {
  assert.ok(F.isMonthKey('2026-01') && F.isMonthKey('2026-12'));
  assert.ok(!F.isMonthKey('2026-13') && !F.isMonthKey('2026-1') && !F.isMonthKey('2026-00') && !F.isMonthKey(null) && !F.isMonthKey('2026-01-05'));
  assert.equal(F.monthOf('2026-12-31'), '2026-12');
  assert.equal(F.addMonths('2026-11', 1), '2026-12');
  assert.equal(F.addMonths('2026-12', 1), '2027-01');
  assert.equal(F.addMonths('2026-01', -1), '2025-12');
  assert.equal(F.addMonths('2026-03', 24), '2028-03');
  assert.equal(F.diffMonths('2027-02', '2026-11'), 3);
  assert.deepEqual(F.monthRange('2026-11', '2027-02'), ['2026-11', '2026-12', '2027-01', '2027-02']);
  assert.deepEqual(F.monthRange('2026-12', '2026-11'), []);
  assert.deepEqual(F.monthRange('x', '2026-11'), []);
  assert.equal(F.maxMonth('2026-05', '2026-09'), '2026-09');
  assert.equal(F.maxMonth(null, '2026-09'), '2026-09');
  assert.equal(F.minMonth('2026-05', null), '2026-05');
  assert.equal(F.formatMonthAr('2026-11'), 'نوفمبر 2026');
  assert.equal(F.formatMonthAr('2026-01', { year: false }), 'يناير');
});

test('parseAmount reads what people type: Arabic digits, decimal marks, thousands separators', () => {
  const ok = { '100': 100, '١٠٠': 100, '12.5': 12.5, '12,5': 12.5, '١٢٫٥': 12.5, '1,250': 1250, '1,250.50': 1250.5, '1.250,50': 1250.5, '١٬٢٥٠': 1250, ' 75 ': 75, '0': 0, '0.5': 0.5, '1,000,000': 1000000 };
  for (const [input, want] of Object.entries(ok)) assert.equal(F.parseAmount(input), want, input);
  for (const bad of ['', '  ', 'abc', '1.2.3', '12a', '-5', '+5', '1e3', '.', ',', '1,2,3.4.5']) assert.ok(Number.isNaN(F.parseAmount(bad)), `"${bad}" must be rejected`);
  assert.equal(F.parseAmount(42), 42);
  assert.ok(Number.isNaN(F.parseAmount(Infinity)));
  assert.equal(F.parseSigned('-٥٠٠'), -500);
  assert.equal(F.parseSigned('−12.5'), -12.5);
  assert.equal(F.parseSigned('300'), 300);
});

test('money: integer-piaster maths, formatting, no floating point drift', () => {
  assert.equal(F.round2(0.1 + 0.2), 0.3);
  assert.equal(F.toCents(19.99), 1999);
  assert.equal(F.fromCents(1999), 19.99);
  assert.equal(F.formatMoney(1250), '1,250');
  assert.equal(F.formatMoney(1250.5), '1,250.50');
  assert.equal(F.formatMoney(0), '0');
  assert.equal(F.formatMoney(-3), '-3');
  assert.equal(F.formatMoney(-0.004), '0');
  assert.equal(F.formatMoney(1234567.891), '1,234,567.89');
  assert.equal(F.csvMoney(12.5), 12.5);
});

test('default amount: dated changes never rewrite earlier months', () => {
  const cfg = { defaultAmount: 100, changes: [], startMonth: '2026-10' };
  assert.equal(F.defaultAmountFor(cfg, '2026-10'), 100);
  assert.equal(F.defaultAmountFor(null, '2026-10'), 100);
  // raise to 120 from 2027-02
  const a = F.setDefaultAmount(cfg, 120, '2027-02');
  assert.deepEqual(a, { defaultAmount: 100, changes: [{ from: '2027-02', amount: 120 }] });
  const cfgA = { ...cfg, ...a };
  assert.equal(F.defaultAmountFor(cfgA, '2027-01'), 100);
  assert.equal(F.defaultAmountFor(cfgA, '2027-02'), 120);
  assert.equal(F.defaultAmountFor(cfgA, '2030-06'), 120);
  // another change in between keeps the later one
  const b = F.setDefaultAmount(cfgA, 110, '2026-12');
  assert.deepEqual(b.changes, [{ from: '2026-12', amount: 110 }, { from: '2027-02', amount: 120 }]);
  assert.equal(F.defaultAmountFor({ ...cfgA, ...b }, '2026-11'), 100);
  assert.equal(F.defaultAmountFor({ ...cfgA, ...b }, '2027-01'), 110);
  // replacing the same month
  const c = F.setDefaultAmount({ ...cfgA, ...b }, 115, '2026-12');
  assert.deepEqual(c.changes, [{ from: '2026-12', amount: 115 }, { from: '2027-02', amount: 120 }]);
  // a change from the start month (or earlier) replaces the base and drops changes that would shadow it
  const d = F.setDefaultAmount({ ...cfgA, ...b }, 90, '2026-10');
  assert.equal(d.defaultAmount, 90);
  assert.equal(F.defaultAmountFor({ ...cfgA, ...d }, '2026-10'), 90);
  assert.equal(F.defaultAmountFor({ ...cfgA, ...d }, '2026-12'), 110);
  // no month given = from the beginning
  assert.deepEqual(F.setDefaultAmount(cfg, 80), { defaultAmount: 80, changes: [] });
  // removing a change
  assert.deepEqual(F.removeAmountChange({ ...cfgA, ...b }, '2026-12').changes, [{ from: '2027-02', amount: 120 }]);
});

test('who owes what: start month, joining later, end month, exemptions, own amount', () => {
  const m = servant('s1', 'مينا');
  const due = (plan, month, member = m, config = CONFIG) => F.dueFor({ member, plan, config }, month);
  // before the collection starts
  assert.deepEqual(due(null, '2026-09'), { liable: false, exempt: false, amount: 0 });
  assert.deepEqual(due(null, '2026-10'), { liable: true, exempt: false, amount: 100 });
  // joined after the finance was set up: owes from the joining month only
  const late = servant('s2', 'جديد', { createdAt: Date.parse('2026-12-02T10:00:00Z') });
  assert.equal(F.liabilityStart(late, null, CONFIG), '2026-12');
  assert.equal(due(null, '2026-11', late).liable, false);
  assert.equal(due(null, '2026-12', late).amount, 100);
  // ... unless the administrator says otherwise
  assert.equal(F.liabilityStart(late, { startMonth: '2026-10' }, CONFIG), '2026-10');
  // joined (created) before the setup: owes from the start month even if the start is earlier than the creation
  const early = servant('s3', 'قديم', { createdAt: Date.parse('2026-10-01T10:00:00Z') });
  assert.equal(F.liabilityStart(early, null, { ...CONFIG, startMonth: '2026-06' }), '2026-06');
  // no setup time recorded -> everyone starts at the collection start
  assert.equal(F.liabilityStart(late, null, { ...CONFIG, setupAt: undefined }), '2026-10');
  // no collection start -> nobody owes
  assert.equal(F.dueFor({ member: m, plan: null, config: { defaultAmount: 100 } }, '2026-12').liable, false);
  // end month
  assert.equal(due({ endMonth: '2026-11' }, '2026-11').amount, 100);
  assert.equal(due({ endMonth: '2026-11' }, '2026-12').liable, false);
  // exemptions
  assert.deepEqual(due({ exempt: true }, '2026-11'), { liable: true, exempt: true, amount: 0 });
  assert.deepEqual(due({ exemptMonths: ['2026-11'] }, '2026-11'), { liable: true, exempt: true, amount: 0 });
  assert.equal(due({ exemptMonths: ['2026-11'] }, '2026-12').amount, 100);
  // own amount, from a month or always; 0 behaves like an exemption
  assert.equal(due({ amount: 50 }, '2026-10').amount, 50);
  assert.equal(due({ amount: 50, amountFrom: '2026-12' }, '2026-11').amount, 100);
  assert.equal(due({ amount: 50, amountFrom: '2026-12' }, '2026-12').amount, 50);
  assert.deepEqual(due({ amount: 0 }, '2026-12'), { liable: true, exempt: true, amount: 0 });
  // follows the default when it changes, unless the servant has an own amount
  const raised = { ...CONFIG, changes: [{ from: '2026-12', amount: 120 }] };
  assert.equal(due(null, '2026-12', m, raised).amount, 120);
  assert.equal(due({ amount: 50 }, '2026-12', m, raised).amount, 50);
});

test('status of one month: unpaid, partial, paid, over, exempt, extra', () => {
  assert.equal(F.statusOf(10000, 0, true), 'unpaid');
  assert.equal(F.statusOf(10000, 5000, true), 'partial');
  assert.equal(F.statusOf(10000, 10000, true), 'paid');
  assert.equal(F.statusOf(10000, 15000, true), 'over');
  assert.equal(F.statusOf(0, 0, true), 'exempt');
  assert.equal(F.statusOf(0, 2500, true), 'extra');
  assert.equal(F.statusOf(0, 0, false), 'none');
  assert.equal(F.statusOf(0, 100, false), 'extra');
});

test('month statement: who paid, who did not, totals; moved servants only show when they paid', () => {
  const servants = [servant('a', 'أمير'), servant('b', 'بيشوي'), servant('c', 'جورج'), servant('d', 'دانيال'), servant('e', 'إيهاب', { status: 'moved' }), servant('f', 'فادي', { status: 'lapsed' })];
  const plans = new Map([['c', { exempt: true }], ['d', { amount: 50 }]]);
  const payments = [
    pay('a', '2026-11', 100, '2026-11-05'),
    pay('b', '2026-11', 40, '2026-11-06'),
    pay('b', '2026-11', 30, '2026-11-20'),
    pay('d', '2026-11', 50, '2026-11-07'),
    pay('e', '2026-11', 100, '2026-11-08'), // moved on, but did pay
    pay('a', '2026-12', 100, '2026-12-01'), // another month: ignored here
  ];
  const st = F.monthStatement({ month: '2026-11', servants, plans, config: CONFIG, payments });
  const by = Object.fromEntries(st.rows.map((r) => [r.member.id, r]));
  assert.equal(by.a.status, 'paid');
  assert.equal(by.b.status, 'partial');
  assert.equal(by.b.paid, 70);
  assert.equal(by.b.remaining, 30);
  assert.equal(by.b.lastDate, '2026-11-20');
  assert.equal(by.c.status, 'exempt');
  assert.equal(by.d.status, 'paid'); // own amount 50
  assert.equal(by.d.due, 50);
  assert.equal(by.e.status, 'extra'); // moved: not expected, but the money is counted
  assert.ok(!by.f, 'a lapsed servant who did not pay is not listed');
  assert.deepEqual(st.totals, { expected: 250, collected: 320, remaining: 30 }); // a100 + b100 + c0 + d50
  assert.deepEqual(st.counts, { unpaid: 0, partial: 1, paid: 2, over: 0, exempt: 1, extra: 1 });
  // an unpaid servant sorts before the paid ones
  const st2 = F.monthStatement({ month: '2026-12', servants, plans, config: CONFIG, payments });
  assert.equal(st2.rows[0].status, 'unpaid');
  assert.equal(st2.rows.filter((r) => r.status === 'unpaid').length, 2); // b and d
  // months before the collection started have no rows at all
  assert.equal(F.monthStatement({ month: '2026-09', servants, plans, config: CONFIG, payments }).rows.length, 0);
});

test('servant account: owed months, advance payments and what to suggest next', () => {
  const m = servant('a', 'أمير');
  const cur = (payments, plan = null, today = TODAY) => ({ member: m, plan, config: CONFIG, payments, today });
  // nothing paid: owes Oct, Nov, Dec
  let acc = F.servantAccount(cur([]));
  assert.deepEqual(acc.rows.map((r) => r.month), ['2026-10', '2026-11', '2026-12']);
  assert.deepEqual(acc.totals, { due: 300, paid: 0, owed: 300, advance: 0 });
  assert.equal(F.suggestMonth(cur([])), '2026-10');
  // paid Oct fully, Nov partly, Feb in advance
  const payments = [pay('a', '2026-10', 100, '2026-10-10'), pay('a', '2026-11', 60, '2026-11-10'), pay('a', '2027-02', 100, '2026-12-01')];
  acc = F.servantAccount(cur(payments));
  assert.deepEqual(acc.totals, { due: 300, paid: 260, owed: 140, advance: 100 });
  assert.equal(acc.rows.find((r) => r.month === '2026-11').status, 'partial');
  assert.equal(acc.rows.find((r) => r.month === '2027-02').future, true);
  assert.equal(F.suggestMonth(cur(payments)), '2026-11'); // the oldest month that is not fully paid
  // everything up to now settled -> the next month that needs money (skips Feb, already paid)
  const settled = [pay('a', '2026-10', 100, 'x'), pay('a', '2026-11', 100, 'x'), pay('a', '2026-12', 100, 'x'), pay('a', '2027-01', 100, 'x')];
  assert.equal(F.suggestMonth(cur(settled)), '2027-02');
  // overpaying a month counts as advance, not as owed
  acc = F.servantAccount(cur([pay('a', '2026-10', 150, 'x')]));
  assert.equal(acc.totals.advance, 50);
  assert.equal(acc.totals.owed, 200);
  // exempt servant owes nothing
  acc = F.servantAccount(cur([], { exempt: true }));
  assert.equal(acc.totals.owed, 0);
});

test('allocating a payment: partial, exact, several months, skipping settled ones, leftovers', () => {
  const dueOf = () => 100;
  const alloc = (amount, startMonth, paid = {}) => F.allocatePayment({ amount, startMonth, dueOf, paidOf: (mo) => paid[mo] || 0 });
  assert.deepEqual(alloc(100, '2026-11'), [{ month: '2026-11', amount: 100 }]);
  assert.deepEqual(alloc(40, '2026-11'), [{ month: '2026-11', amount: 40 }]); // partial
  assert.deepEqual(alloc(40, '2026-11', { '2026-11': 60 }), [{ month: '2026-11', amount: 40 }]); // completes the month
  assert.deepEqual(alloc(300, '2026-11'), [{ month: '2026-11', amount: 100 }, { month: '2026-12', amount: 100 }, { month: '2027-01', amount: 100 }]);
  assert.deepEqual(alloc(250, '2026-12'), [{ month: '2026-12', amount: 100 }, { month: '2027-01', amount: 100 }, { month: '2027-02', amount: 50 }]);
  // months that are already settled are skipped
  assert.deepEqual(alloc(100, '2026-11', { '2026-11': 100 }), [{ month: '2026-12', amount: 100 }]);
  assert.deepEqual(alloc(150, '2026-11', { '2026-11': 70 }), [{ month: '2026-11', amount: 30 }, { month: '2026-12', amount: 100 }, { month: '2027-01', amount: 20 }]);
  // the parts always add up to the amount paid
  const parts = alloc(1234.56, '2026-01');
  assert.equal(F.round2(parts.reduce((t, p) => t + p.amount, 0)), 1234.56);
  // nothing is ever due (exempt for good): the money still lands somewhere
  assert.deepEqual(F.allocatePayment({ amount: 80, startMonth: '2026-11', dueOf: () => 0, paidOf: () => 0 }), [{ month: '2026-11', amount: 80 }]);
  // too far ahead for the horizon: the remainder joins the last month
  const far = F.allocatePayment({ amount: 1000, startMonth: '2026-11', dueOf, paidOf: () => 0, maxMonths: 3 });
  assert.deepEqual(far.map((p) => p.amount), [100, 100, 800]);
});

test('ledger: days newest first, running balance from the opening balance, no month closing', () => {
  const entries = [
    pay('a', '2026-11', 100, '2026-11-28', { id: 'e1', createdAt: 1 }),
    don('e2', 500, '2026-11-28', { createdAt: 2 }),
    exp('e3', 150.5, '2026-11-29', { createdAt: 3 }),
    pay('b', '2026-11', 100, '2026-12-02', { id: 'e4', createdAt: 4 }),
    exp('e5', 49.5, '2026-12-02', { createdAt: 5 }),
  ];
  const days = F.ledgerDays(entries, 1000);
  assert.deepEqual(days.map((d) => d.date), ['2026-12-02', '2026-11-29', '2026-11-28']);
  const d28 = days[2];
  assert.equal(d28.in, 600);
  assert.equal(d28.out, 0);
  assert.equal(d28.balance, 1600);
  assert.deepEqual(d28.entries.map((e) => [e.id, e.balance]), [['e1', 1100], ['e2', 1600]]);
  assert.equal(days[1].balance, 1449.5);
  assert.equal(days[1].net, -150.5);
  assert.equal(days[0].balance, 1500); // 1449.5 + 100 - 49.5
  const t = F.totals(entries, 1000);
  assert.deepEqual([t.payments, t.donations, t.expenses, t.income, t.balance], [200, 500, 200, 700, 1500]);
  assert.equal(t.balance, days[0].balance, 'the last running balance equals the total balance');
  // order inside a day follows entry time, whatever order the list arrives in
  const shuffled = F.ledgerDays([...entries].reverse(), 1000);
  assert.deepEqual(shuffled[2].entries.map((e) => e.id), ['e1', 'e2']);
  // negative opening balance is fine
  assert.equal(F.totals([], -250).balance, -250);
  assert.equal(F.ledgerDays([], 10).length, 0);
});

test('totals break down expenses by category and donations by who gave', () => {
  const t = F.totals(
    [exp('a', 100, '2026-11-01', { category: 'gifts' }), exp('b', 50, '2026-11-02', { category: 'gifts' }), exp('c', 30, '2026-11-03', { category: 'drinks' }), don('d', 200, '2026-11-04', { donorType: 'priest' }), don('e', 75, '2026-11-05', { donorType: 'servant' }), don('f', 25, '2026-11-06', { donorType: 'priest' })],
    0,
  );
  assert.deepEqual(t.byCategory, { gifts: 150, drinks: 30 });
  assert.deepEqual(t.byDonor, { priest: 225, servant: 75 });
  assert.equal(t.balance, 300 - 180);
});

test('monthly summary is informational: cash by transaction date with a running balance', () => {
  const entries = [pay('a', '2026-10', 100, '2026-10-30'), exp('x', 40, '2026-11-02'), pay('a', '2026-11', 100, '2026-11-20'), don('d', 60, '2026-12-01')];
  assert.deepEqual(F.monthlySummary(entries, 10), [
    { month: '2026-10', in: 100, out: 0, net: 100, balance: 110 },
    { month: '2026-11', in: 100, out: 40, net: 60, balance: 170 },
    { month: '2026-12', in: 60, out: 0, net: 60, balance: 230 },
  ]);
});

test('filter: by type, month, date range and an Arabic text search', () => {
  const entries = [
    pay('a', '2026-11', 100, '2026-11-05', { memberName: 'مينا جرجس' }),
    don('d', 300, '2026-11-10', { donorType: 'priest', donorName: 'أبونا بيشوي' }),
    exp('x', 80, '2026-12-03', { category: 'gifts', title: 'هدية الكريسماس' }),
  ];
  assert.equal(F.filterEntries(entries, { type: 'payment' }).length, 1);
  assert.equal(F.filterEntries(entries, { month: '2026-11' }).length, 2);
  assert.equal(F.filterEntries(entries, { from: '2026-11-06', to: '2026-11-30' }).length, 1);
  assert.equal(F.filterEntries(entries, { query: 'ابونا' }).length, 1); // hamza-insensitive
  assert.equal(F.filterEntries(entries, { query: 'هديه' }).length, 1); // taa marbuta folded
  assert.equal(F.filterEntries(entries, { query: 'مينا' }).length, 1);
  assert.equal(F.filterEntries(entries, { query: '٣٠٠' }).length, 1); // Arabic digits find the amount
  assert.equal(F.filterEntries(entries, { query: 'مينا هدايا' }).length, 0);
  assert.equal(F.filterEntries(entries, {}).length, 3);
});

test('labels shown in lists', () => {
  assert.equal(F.entryLabel(pay('a', '2026-11', 1, 'd', { memberName: 'مينا' })), 'مينا');
  assert.equal(F.entryLabel(don('d', 1, 'x', { donorType: 'priest', donorName: '' })), 'أبونا');
  assert.equal(F.entryLabel(don('d', 1, 'x', { donorType: 'servant', memberName: 'مارك', donorName: undefined })), 'مارك');
  assert.equal(F.entryLabel(don('d', 1, 'x', { donorType: 'other', donorName: '' })), 'تبرع عام');
  assert.equal(F.entryLabel(exp('x', 1, 'd', { title: '', category: 'drinks' })), 'مشروبات');
  assert.equal(F.entryKind(pay('a', '2026-11', 1, 'd')), 'شهرية نوفمبر 2026');
  assert.equal(F.entryKind(exp('x', 1, 'd', { category: 'bookings' })), 'مصروف · حجوزات');
  assert.equal(F.weekdayAr('2026-11-30'), 'الاثنين');
});

test('cleanEntry: validates like the security rules and fills sensible defaults', () => {
  const name = (id) => ({ s1: 'مينا جرجس' })[id] || '';
  // payment
  let r = F.cleanEntry({ memberId: 's1', month: '2026-11', amount: '١٠٠', date: '2026-11-30', note: '  ملاحظة ' }, 'payment', { servantName: name });
  assert.deepEqual(r.errors, {});
  assert.deepEqual(r.value, { type: 'payment', date: '2026-11-30', amount: 100, note: 'ملاحظة', memberId: 's1', memberName: 'مينا جرجس', month: '2026-11' });
  r = F.cleanEntry({ month: 'x', amount: '0', date: '2026-02-30' }, 'payment');
  assert.deepEqual(Object.keys(r.errors).sort(), ['amount', 'date', 'member', 'month']);
  assert.ok(!('note' in F.cleanEntry({ memberId: 's1', month: '2026-11', amount: 5, date: '2026-11-01' }, 'payment').value), 'an empty note is not stored');
  // amount limits
  assert.ok(F.cleanEntry({ memberId: 's1', month: '2026-11', amount: 10000001, date: '2026-11-01' }, 'payment').errors.amount);
  assert.equal(F.cleanEntry({ memberId: 's1', month: '2026-11', amount: '12.345', date: '2026-11-01' }, 'payment').value.amount, 12.35);
  // donations
  r = F.cleanEntry({ donorType: 'priest', donorName: '', amount: 500, date: '2026-11-30' }, 'donation');
  assert.deepEqual(r.value, { type: 'donation', date: '2026-11-30', amount: 500, donorType: 'priest', donorName: 'أبونا' });
  r = F.cleanEntry({ donorType: 'other', donorName: '', amount: 20, date: '2026-11-30' }, 'donation');
  assert.equal(r.value.donorName, 'تبرع عام');
  r = F.cleanEntry({ donorType: 'servant', memberId: 's1', amount: 20, date: '2026-11-30' }, 'donation', { servantName: name });
  assert.deepEqual([r.value.memberId, r.value.memberName, 'donorName' in r.value], ['s1', 'مينا جرجس', false]);
  assert.ok(F.cleanEntry({ donorType: 'servant', amount: 20, date: '2026-11-30' }, 'donation').errors.member);
  assert.equal(F.cleanEntry({ donorType: 'weird', amount: 20, date: '2026-11-30' }, 'donation').value.donorType, 'other');
  // expenses
  r = F.cleanEntry({ category: 'gifts', title: 'هدايا العيد', amount: '250.5', date: '2026-11-30' }, 'expense');
  assert.deepEqual(r.value, { type: 'expense', date: '2026-11-30', amount: 250.5, category: 'gifts', title: 'هدايا العيد' });
  assert.equal(F.cleanEntry({ category: 'drinks', title: '', amount: 1, date: '2026-11-30' }, 'expense').value.title, 'مشروبات');
  assert.ok(F.cleanEntry({ category: 'cars', amount: 1, date: '2026-11-30' }, 'expense').errors.category);
  assert.ok(F.cleanEntry({ amount: 1, date: '2026-11-30' }, 'bogus').errors.type);
  // long text is cut to what the rules accept
  assert.equal(F.cleanEntry({ category: 'food', title: 'ك'.repeat(300), amount: 1, date: '2026-11-30', note: 'ن'.repeat(900) }, 'expense').value.title.length, 200);
  assert.equal(F.cleanEntry({ category: 'food', title: 'a', amount: 1, date: '2026-11-30', note: 'ن'.repeat(900) }, 'expense').value.note.length, 500);
});

test('cleanPlan and cleanConfig', () => {
  assert.deepEqual(F.cleanPlan({}), { value: {}, errors: {}, empty: true });
  let p = F.cleanPlan({ custom: true, amount: '٥٠', amountFrom: '2026-12', exempt: false, exemptMonths: ['2026-11', 'bad', '2026-11', '2026-09'], startMonth: '2026-10', endMonth: '2027-06', note: ' x ' });
  assert.deepEqual(p.value, { amount: 50, amountFrom: '2026-12', exemptMonths: ['2026-09', '2026-11'], startMonth: '2026-10', endMonth: '2027-06', note: 'x' });
  assert.equal(p.empty, false);
  assert.deepEqual(F.cleanPlan({ exempt: 'on' }).value, { exempt: true });
  assert.ok(F.cleanPlan({ custom: true, amount: 'abc' }).errors.amount);
  assert.equal(F.cleanPlan({ custom: true, amount: '0' }).value.amount, 0);
  assert.ok(F.cleanPlan({ startMonth: '2026-10', endMonth: '2026-08' }).errors.endMonth);
  // the custom amount is ignored unless the box is ticked
  assert.equal(F.cleanPlan({ amount: '50' }).empty, true);

  let c = F.cleanConfig({ defaultAmount: '١٠٠', startMonth: '2026-12', openingBalance: '' });
  assert.deepEqual(c, { value: { defaultAmount: 100, startMonth: '2026-12', openingBalance: 0 }, errors: {} });
  c = F.cleanConfig({ defaultAmount: '100', startMonth: '2026-12', openingBalance: '-٢٥٠٫٥' });
  assert.equal(c.value.openingBalance, -250.5);
  assert.deepEqual(Object.keys(F.cleanConfig({ defaultAmount: 'x', startMonth: '', openingBalance: 'q' }).errors).sort(), ['defaultAmount', 'openingBalance', 'startMonth']);
  assert.deepEqual(F.cleanConfig({ defaultAmount: '0', startMonth: '2026-12' }).errors, {});
});

test('change log text: what was added, and exactly which fields an edit changed', () => {
  const e = pay('a', '2026-11', 100, '2026-11-30', { memberName: 'مينا جرجس' });
  assert.equal(F.describeEntry(e), 'شهرية مينا جرجس — 100 ج.م عن نوفمبر 2026 (2026-11-30)');
  assert.equal(F.describeEntry(exp('x', 250.5, '2026-11-30', { category: 'gifts', title: 'هدايا العيد' })), 'مصروف هدايا: هدايا العيد — 250.50 ج.م (2026-11-30)');
  assert.equal(F.describeEntry(exp('x', 10, '2026-11-30', { category: 'gifts', title: 'هدايا' })), 'مصروف هدايا — 10 ج.م (2026-11-30)');
  assert.equal(F.describeEntry(don('d', 300, '2026-11-30', { donorType: 'priest', donorName: 'أبونا' })), 'تبرع من أبونا — 300 ج.م (2026-11-30)');
  assert.deepEqual(F.diffEntries(e, { ...e, amount: 70, date: '2026-11-29' }), ['المبلغ: 100 ج.م ← 70 ج.م', 'التاريخ: 2026-11-30 ← 2026-11-29']);
  assert.deepEqual(F.diffEntries(e, { ...e }), []);
  assert.deepEqual(F.diffEntries(e, { ...e, note: 'تم' }), ['ملاحظات: فارغ ← تم']);
  assert.deepEqual(F.diffEntries(exp('x', 1, 'd', { category: 'food' }), exp('x', 1, 'd', { category: 'gifts' })), ['النوع: مأكولات ← هدايا']);
  assert.equal(F.describePlan({ exempt: true, amount: 50, amountFrom: '2026-12', startMonth: '2026-10' }), 'معفى من الاشتراك · مبلغ خاص 50 ج.م من ديسمبر 2026 · يبدأ من أكتوبر 2026');
  assert.equal(F.describePlan(null), '');
});

test('finance view bundles sorted entries, days, totals and the servants list', () => {
  const members = [servant('a', 'أمير'), { id: 'm1', name: 'مخدوم', kind: 'member' }];
  const ledger = [pay('a', '2026-11', 100, '2026-11-05'), exp('x', 30, '2026-11-06')];
  const v = F.buildFinanceView({ ledger, plans: [{ id: 'a', exempt: false }], config: { ...CONFIG, openingBalance: 50 }, members, today: TODAY });
  assert.equal(v.configured, true);
  assert.equal(v.servants.length, 1);
  assert.equal(v.totals.balance, 120);
  assert.equal(v.days[0].balance, 120);
  assert.equal(v.payments.length, 1);
  assert.ok(v.plans.has('a'));
  const empty = F.buildFinanceView({ ledger: [], plans: [], config: null, members: [], today: TODAY });
  assert.equal(empty.configured, false);
  assert.equal(empty.totals.balance, 0);
});

test('finance is for administrators only', () => {
  assert.equal(can('admin').finance, true);
  assert.equal(can('servant').finance, false);
  assert.equal(can(null).finance, false);
});
