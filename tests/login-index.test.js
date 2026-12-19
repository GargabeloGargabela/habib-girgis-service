// The part of the login-index repair that needs no database: which entries are missing, and what the new ones look like.
import test from 'node:test';
import assert from 'node:assert/strict';

const root = new URL('../public/js/', import.meta.url);
const { planIndexRepair, indexKey, isIndexable } = await import(new URL('lib/login-index.js', root));
const { membershipPath } = await import(new URL('lib/identity.js', root));

const BY = 'owner@example.com';
const NOW = 1_700_000_000_000;
const plan = (staff, indexed = []) => planIndexRepair({ staff, indexed: new Set(indexed), by: BY, nowMs: NOW });

test('an index that is complete needs nothing', () => {
  const p = plan(
    [{ serviceId: 'a', id: 'x@example.com' }, { serviceId: 'a', id: 'y@example.com' }],
    [indexKey('x@example.com', 'a'), indexKey('y@example.com', 'a')],
  );
  assert.deepEqual(p.ops, []);
  assert.deepEqual(p.missing, []);
  assert.equal(p.checked, 2);
});

test('a team entry without an index entry gets one, stamped with who repairs and when', () => {
  const p = plan([{ serviceId: 'a', id: 'x@example.com' }]);
  assert.equal(p.ops.length, 1);
  assert.deepEqual(p.ops[0], {
    op: 'set',
    path: membershipPath('x@example.com', 'a'),
    data: { email: 'x@example.com', serviceId: 'a', updatedAt: NOW, updatedBy: BY },
  });
  assert.deepEqual(p.missing, [{ email: 'x@example.com', serviceId: 'a' }]);
});

test('only the missing ones are written: entries that exist are never touched', () => {
  const p = plan(
    [{ serviceId: 'a', id: 'x@example.com' }, { serviceId: 'a', id: 'y@example.com' }, { serviceId: 'b', id: 'z@example.com' }],
    [indexKey('x@example.com', 'a')],
  );
  assert.deepEqual(p.missing.map((m) => `${m.email}|${m.serviceId}`), ['y@example.com|a', 'z@example.com|b']);
  assert.equal(p.checked, 3);
});

test('a person in two services needs one entry for each, and one of them may exist already', () => {
  const staff = [{ serviceId: 'a', id: 'x@example.com' }, { serviceId: 'b', id: 'x@example.com' }];
  assert.equal(plan(staff).ops.length, 2);
  const p = plan(staff, [indexKey('x@example.com', 'a')]);
  assert.deepEqual(p.missing, [{ email: 'x@example.com', serviceId: 'b' }], 'the entry for service a does not stand in for service b');
});

test('the same team entry listed twice is counted and written once', () => {
  const p = plan([{ serviceId: 'a', id: 'x@example.com' }, { serviceId: 'a', id: 'x@example.com' }]);
  assert.equal(p.checked, 1);
  assert.equal(p.ops.length, 1);
});

test('an index entry without a team entry is not this tool\'s business: nothing is planned for it, nothing is deleted', () => {
  const p = plan([], [indexKey('gone@example.com', 'a')]);
  assert.deepEqual(p.ops, []);
  assert.equal(p.checked, 0);
});

test('team entries whose id cannot be an e-mail of the index are reported and never written', () => {
  const odd = ['Boss@Example.com', ' x@example.com', 'x@example.com ', 'no-at-sign', 'two@@example.com', 'a/b@example.com', '@example.com', 'x@', '', null, undefined];
  const p = plan(odd.map((id) => ({ serviceId: 'a', id })).concat([{ serviceId: 'a', id: 'fine@example.com' }]));
  assert.equal(p.skipped.length, odd.length);
  assert.deepEqual(p.ops.map((o) => o.data.email), ['fine@example.com']);
  assert.equal(p.checked, 1);
  for (const id of odd) assert.equal(isIndexable(id), false, `${JSON.stringify(id)}`);
  assert.equal(isIndexable('fine@example.com'), true);
});

test('an index entry has exactly the fields the rules allow', async () => {
  const { readFileSync } = await import('node:fs');
  const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  const body = rules.slice(rules.indexOf('function validMembership('));
  const only = [...(/hasOnly\(\[([^\]]*)\]\)/.exec(body)?.[1] || '').matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
  const written = Object.keys(plan([{ serviceId: 'a', id: 'x@example.com' }]).ops[0].data).sort();
  assert.deepEqual(written, only);
});
