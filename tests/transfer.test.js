// Moving people between services: the plan (pure part). The store and the demo backend are exercised in platform-store.test.js,
// the written documents against the rules in rules-consistency.test.js, and the screens in tests/e2e-platform.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../public/js/', import.meta.url);
const { planTransfer, whyNotMovable, appendLine, PEOPLE_PER_BATCH, NOTES_MAX, CARRIED_FIELDS } = await import(new URL('lib/transfer.js', root));
const { RULES_SAFE_BATCH } = await import(new URL('store.js', root));

const INFO = { fromId: 'primary-4-girls', fromName: 'الصف الرابع', toId: 'primary-5-girls', toName: 'الصف الخامس', by: 'owner@example.com', nowMs: 1800000000000, today: '2026-12-11' };
const person = (n, extra = {}) => ({
  id: `m${n}`,
  kind: 'member',
  name: `طفلة رقم ${n}`,
  phone: `0100000000${n}`,
  birthDate: '2016-05-05',
  gradYear: null,
  area: 'المعادي',
  college: '',
  job: '',
  confessor: 'أبونا',
  needs: 'تحتاج متابعة',
  notes: 'ملاحظة قديمة',
  status: 'irregular',
  assignedTo: 'servant4@example.com',
  duty: null,
  email: null,
  qr: `QRTOKEN${1000 + n}`,
  createdAt: 1700000000000,
  createdBy: 'admin4@example.com',
  updatedAt: 1700000000001,
  updatedBy: 'admin4@example.com',
  fu: { lastDate: '2026-11-01', lastBy: 'x', lastOutcome: 'reached', lastType: 'call', nextAt: null, needsAction: false },
  ...extra,
});

test('the notes limit used here is the one firestore.rules enforces', () => {
  const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  const m = /str\(d, 'notes', (\d+)\)/.exec(rules);
  assert.ok(m, 'validMember limits the notes');
  assert.equal(Number(m[1]), NOTES_MAX);
});

test('who can move: only a person of the service that is not already marked as moved', () => {
  assert.equal(whyNotMovable(person(1)), '');
  assert.equal(whyNotMovable(person(1, { status: 'lapsed' })), '', 'a lapsed child may be promoted too');
  assert.notEqual(whyNotMovable(person(1, { kind: 'servant' })), '');
  assert.notEqual(whyNotMovable(person(1, { status: 'moved' })), '');
  assert.notEqual(whyNotMovable(person(1, { qr: '' })), '');
  assert.notEqual(whyNotMovable(null), '');
  assert.notEqual(whyNotMovable({ kind: 'member' }), '', 'no id');
});

test('appendLine: the new line is always kept and the text never passes the limit', () => {
  assert.equal(appendLine('', 'سطر جديد'), 'سطر جديد');
  assert.equal(appendLine(undefined, 'سطر جديد'), 'سطر جديد');
  assert.equal(appendLine('قديم  \n', 'جديد'), 'قديم\nجديد', 'trailing blanks of the old text are dropped');
  const long = 'ا'.repeat(1990);
  const out = appendLine(long, 'نُقل من «س» بتاريخ 2026-12-11');
  assert.equal(out.length, NOTES_MAX);
  assert.ok(out.endsWith('نُقل من «س» بتاريخ 2026-12-11') && out.startsWith('…'), 'the oldest part is cut, the new line stays');
  assert.equal(appendLine('x', 'y'.repeat(5000)).length, NOTES_MAX, 'an absurd line is cut instead of overflowing');
  assert.equal(appendLine('ا'.repeat(NOTES_MAX), 'a').length, NOTES_MAX);
});

test('planTransfer: the target gets a fresh record with the same id and the same QR; the old record is only marked', () => {
  const plan = planTransfer([person(1)], INFO);
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.moved, [{ id: 'm1', name: 'طفلة رقم 1' }]);
  assert.equal(plan.batches.length, 1);
  const [set, mark] = plan.batches[0];

  assert.equal(set.op, 'set');
  assert.equal(set.path, 'services/primary-5-girls/members/m1', 'same document id');
  const d = set.data;
  assert.equal(d.qr, 'QRTOKEN1001', 'the printed card keeps working');
  assert.deepEqual([d.name, d.phone, d.birthDate, d.area, d.needs, d.confessor], ['طفلة رقم 1', '01000000001', '2016-05-05', 'المعادي', 'تحتاج متابعة', 'أبونا']);
  assert.deepEqual([d.status, d.assignedTo, d.duty], ['active', null, null], 'a fresh start: active, nobody assigned');
  assert.ok(!('fu' in d) && !('id' in d), 'the old follow-up summary stays in the old service');
  assert.deepEqual([d.createdAt, d.createdBy, d.updatedAt, d.updatedBy], [INFO.nowMs, INFO.by, INFO.nowMs, INFO.by]);
  assert.equal(d.notes, 'ملاحظة قديمة\nنُقل من «الصف الرابع» بتاريخ 2026-12-11');
  assert.deepEqual(Object.keys(d).filter((k) => !CARRIED_FIELDS.includes(k)).sort(), ['assignedTo', 'createdAt', 'createdBy', 'duty', 'notes', 'status', 'updatedAt', 'updatedBy']);

  assert.equal(mark.op, 'update');
  assert.equal(mark.path, 'services/primary-4-girls/members/m1');
  assert.deepEqual(Object.keys(mark.data).sort(), ['notes', 'status', 'updatedAt', 'updatedBy'], 'nothing else of the old record changes');
  assert.equal(mark.data.status, 'moved');
  assert.equal(mark.data.notes, 'ملاحظة قديمة\nنُقل إلى «الصف الخامس» بتاريخ 2026-12-11');
});

test('planTransfer: a person is two writes, a batch holds two people (never more than the rules budget), and a pair is never split', () => {
  assert.equal(PEOPLE_PER_BATCH * 2, RULES_SAFE_BATCH, 'keep lib/transfer.js and RULES_SAFE_BATCH in step');
  const plan = planTransfer([1, 2, 3, 4, 5].map((n) => person(n)), INFO);
  assert.deepEqual(plan.batches.map((b) => b.length), [4, 4, 2]);
  for (const batch of plan.batches) {
    assert.ok(batch.length <= RULES_SAFE_BATCH);
    for (let i = 0; i < batch.length; i += 2) {
      assert.equal(batch[i].op, 'set');
      assert.equal(batch[i + 1].op, 'update');
      assert.equal(batch[i].path.split('/').pop(), batch[i + 1].path.split('/').pop(), 'the pair is about the same person');
    }
  }
  assert.equal(plan.moved.length, 5);
});

test('planTransfer: servants, people already moved and unknown entries are skipped with a reason; the same person twice counts once', () => {
  const plan = planTransfer([person(1), person(1), person(2, { kind: 'servant' }), person(3, { status: 'moved' }), undefined, person(4)], INFO);
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.moved.map((m) => m.id), ['m1', 'm4']);
  assert.deepEqual(plan.skipped.map((x) => x.id), ['m2', 'm3', '']);
  assert.ok(plan.skipped.every((x) => x.reason.length > 3));
  assert.equal(plan.batches.flat().length, 4);

  const none = planTransfer([person(2, { kind: 'servant' })], INFO);
  assert.equal(none.ok, false);
  assert.equal(none.skipped.length, 1, 'the reasons are still reported');
  assert.equal(planTransfer([], INFO).ok, false);
  assert.equal(planTransfer(undefined, INFO).ok, false);
});

test('planTransfer: refuses a move to the same service, a bad service id or a missing owner', () => {
  assert.equal(planTransfer([person(1)], { ...INFO, toId: INFO.fromId }).ok, false);
  assert.equal(planTransfer([person(1)], { ...INFO, toId: 'Bad Id' }).ok, false);
  assert.equal(planTransfer([person(1)], { ...INFO, fromId: '' }).ok, false);
  assert.equal(planTransfer([person(1)], { ...INFO, by: '' }).ok, false);
});

test('planTransfer: optional fields that the old record lacks are simply left out, the required ones are always there', () => {
  const bare = { id: 'b1', kind: 'member', name: 'اسم بسيط', phone: '', status: 'active', qr: 'ABCDEFGH2345' };
  const [set] = planTransfer([bare], INFO).batches[0];
  for (const required of ['kind', 'name', 'phone', 'status', 'qr']) assert.ok(required in set.data, required);
  assert.ok(!('birthDate' in set.data) && !('email' in set.data));
  assert.equal(set.data.notes, 'نُقل من «الصف الرابع» بتاريخ 2026-12-11', 'no old notes: the line stands alone');
});

test('planTransfer: long notes never pass the limit the rules check, on either record', () => {
  const heavy = person(1, { notes: 'ن'.repeat(1995) });
  const [set, mark] = planTransfer([heavy], INFO).batches[0];
  assert.ok(set.data.notes.length <= NOTES_MAX && mark.data.notes.length <= NOTES_MAX);
  assert.ok(set.data.notes.endsWith('بتاريخ 2026-12-11') && mark.data.notes.endsWith('بتاريخ 2026-12-11'));
});

test('moving back: the same document id comes back, so the old history of that service is linked to him again', () => {
  const there = planTransfer([person(1)], INFO).batches[0][0].data; // what the target now holds
  const back = planTransfer([{ ...there, id: 'm1' }], { ...INFO, fromId: INFO.toId, fromName: INFO.toName, toId: INFO.fromId, toName: INFO.fromName });
  const [set] = back.batches[0];
  assert.equal(set.path, 'services/primary-4-girls/members/m1');
  assert.equal(set.data.qr, 'QRTOKEN1001');
  assert.match(set.data.notes, /نُقل من «الصف الخامس»/);
  assert.match(set.data.notes, /نُقل من «الصف الرابع»/, 'the chain of moves stays readable in his notes');
});
