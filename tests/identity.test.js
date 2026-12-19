// The pure helpers behind the platform: service ids, the identity a service shows, the logo check, the login-index paths,
// and the decision "where does this person land after signing in?" (the heart of the offline-safe start).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../public/js/', import.meta.url);
const { SERVICE_ID_RE, checkServiceId, effectiveConfig, membershipPath, membershipsPath, checkLogo, MAX_LOGO_CHARS, decideLanding } = await import(new URL('lib/identity.js', root));

test('service ids: short lower-case English words, digits and inner dashes only', () => {
  for (const ok of ['habib-girgis', 'primary-4-girls', 'a1', 'x'.repeat(40), '4th', 'a-b-c']) assert.equal(checkServiceId(ok), '', ok);
  for (const bad of ['', 'a', 'A1', 'Primary', '-abc', 'abc-', 'ab_cd', 'ab cd', 'خدمة', 'x'.repeat(41), 'a/b', '..', 'ab.cd']) assert.notEqual(checkServiceId(bad), '', JSON.stringify(bad));
  assert.equal(checkServiceId(undefined) !== '', true);
});

test('the service-id pattern in the app is the one firestore.rules enforces', () => {
  const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  const m = /sid\.matches\('([^']+)'\)/.exec(rules);
  assert.ok(m, 'the rules check the id of a new service');
  assert.equal(`^${m[1]}$`, SERVICE_ID_RE.source, 'keep SERVICE_ID_RE and the rules in sync');
});

test('the login-index paths', () => {
  assert.equal(membershipPath('a@b.com', 'svc-1'), 'userServices/a@b.com/services/svc-1');
  assert.equal(membershipsPath('a@b.com'), 'userServices/a@b.com/services');
});

test('effectiveConfig: the open service\'s identity on top of the app settings, with the old card lines as the fallback', () => {
  const base = { serviceId: 'habib-girgis', serviceName: 'الاسم القديم', qrPrefix: 'HG', card: { title: 'سطر قديم', subtitle: 'فرعي قديم' } };
  const own = effectiveConfig(base, { id: 'p4', name: 'الصف الرابع', cardTitle: 'رابعة', cardSubtitle: 'بنات' }, 'data:image/png;base64,AAA=');
  assert.deepEqual([own.serviceId, own.serviceName, own.card.title, own.card.subtitle, own.logo, own.qrPrefix], ['p4', 'الصف الرابع', 'رابعة', 'بنات', 'data:image/png;base64,AAA=', 'HG']);
  const legacy = effectiveConfig(base, { id: 'habib-girgis', name: 'الاسم المخزّن' }, null);
  assert.deepEqual([legacy.serviceName, legacy.card.title, legacy.card.subtitle, legacy.logo], ['الاسم المخزّن', 'سطر قديم', 'فرعي قديم', null], 'a service made by hand has no card lines of its own');
  const blank = effectiveConfig(base, { id: 'p5', name: 'ن', cardTitle: '', cardSubtitle: '' });
  assert.deepEqual([blank.card.title, blank.card.subtitle], ['', ''], 'an empty line chosen on purpose stays empty');
  const none = effectiveConfig(base, null, null);
  assert.deepEqual([none.serviceId, none.serviceName, none.card.title], ['habib-girgis', 'الاسم القديم', 'سطر قديم']);
});

test('checkLogo: only small png / jpeg / webp pictures', () => {
  assert.equal(checkLogo('data:image/png;base64,iVBORw0KGgo='), '');
  assert.equal(checkLogo('data:image/jpeg;base64,/9j/4AAQ'), '');
  assert.equal(checkLogo('data:image/webp;base64,UklGRg=='), '');
  for (const bad of ['', null, undefined, 'hello', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/gif;base64,R0lGOD', 'data:text/html;base64,PHNjcmlwdD4=', 'https://example.com/a.png', 'data:image/png;base64,', 'data:image/png;base64,AA AA', 'data:image/png;base64,<script>']) assert.notEqual(checkLogo(bad), '', JSON.stringify(bad));
  const limit = 'data:image/png;base64,'.length;
  assert.equal(checkLogo('data:image/png;base64,' + 'A'.repeat(MAX_LOGO_CHARS - limit)), '', 'exactly at the limit');
  assert.notEqual(checkLogo('data:image/png;base64,' + 'A'.repeat(MAX_LOGO_CHARS - limit + 1)), '', 'one over');
});

test('the logo limit in the app is the one firestore.rules enforces', () => {
  const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  const m = /d\.logo\.size\(\) <= (\d+)/.exec(rules);
  assert.ok(m);
  assert.equal(Number(m[1]), MAX_LOGO_CHARS);
});

// ---------------------------------------------------------------------------------------------------------------- landing
const L = (args) => decideLanding(args);

test('landing: nothing is known yet -> wait', () => {
  assert.deepEqual(L({}), { kind: 'wait' });
  assert.deepEqual(L({ owner: null, members: null, defaultId: 'd' }), { kind: 'wait' });
  assert.deepEqual(L({ owner: false, members: null, defaultId: 'd' }), { kind: 'wait' }, 'the login index has not answered');
  assert.deepEqual(L({ owner: null, members: [], defaultId: 'd' }), { kind: 'wait' }, 'an empty index is only believed together with a "not an owner" answer');
});

test('landing: the owner goes to the platform home, or back into the service he had open', () => {
  assert.deepEqual(L({ owner: true }), { kind: 'platform' });
  assert.deepEqual(L({ owner: true, members: ['a', 'b'] }), { kind: 'platform' }, 'belonging to services does not change it');
  assert.deepEqual(L({ owner: true, remembered: 's3' }), { kind: 'service', id: 's3' });
});

test('landing: one service -> straight in; several -> choose (or the remembered one)', () => {
  assert.deepEqual(L({ owner: false, members: ['a'] }), { kind: 'service', id: 'a' });
  assert.deepEqual(L({ owner: false, members: ['a', 'b'] }), { kind: 'choose' });
  assert.deepEqual(L({ owner: false, members: ['a', 'b'], remembered: 'b' }), { kind: 'service', id: 'b' });
  assert.deepEqual(L({ owner: false, members: ['a', 'b'], remembered: 'zzz' }), { kind: 'choose' }, 'a remembered service he no longer belongs to is ignored');
  assert.deepEqual(L({ owner: false, members: ['a'], remembered: 'zzz' }), { kind: 'service', id: 'a' });
});

test('landing: a person who belongs to a service does not wait forever for the owner answer', () => {
  assert.deepEqual(L({ owner: null, members: ['a'] }), { kind: 'wait' }, 'first the owner answer is awaited...');
  assert.deepEqual(L({ owner: null, members: ['a'], graceOver: true }), { kind: 'service', id: 'a' }, '...then he is let in (a late "owner" answer restarts the session)');
  assert.deepEqual(L({ owner: null, members: ['a', 'b'], graceOver: true }), { kind: 'choose' });
});

test('landing: nobody in the login index -> the service of this installation (an old setup), or the "not added" screen', () => {
  assert.deepEqual(L({ owner: false, members: [], defaultId: 'habib-girgis' }), { kind: 'service', id: 'habib-girgis', legacy: true });
  assert.deepEqual(L({ owner: false, members: [] }), { kind: 'denied' });
});

test('landing: no answer for a while (no connection) -> try the service of this installation, tentatively', () => {
  assert.deepEqual(L({ slow: true, defaultId: 'habib-girgis' }), { kind: 'service', id: 'habib-girgis', legacy: true, tentative: true });
  assert.deepEqual(L({ slow: true }), { kind: 'wait' }, 'with no default service there is nothing to try');
  assert.deepEqual(L({ slow: true, owner: false, members: null, defaultId: 'd' }), { kind: 'service', id: 'd', legacy: true, tentative: true });
  // but real answers always win over the guess
  assert.deepEqual(L({ slow: true, owner: true, defaultId: 'd' }), { kind: 'platform' });
  assert.deepEqual(L({ slow: true, owner: false, members: ['x'], defaultId: 'd' }), { kind: 'service', id: 'x' });
});
