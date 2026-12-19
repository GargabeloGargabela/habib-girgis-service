// The platform side of the store, on the demo backend (which imitates firestore.rules): who lands where, the owner's powers,
// the pause button, a person who is removed while he is inside, a person who belongs to several services, and the isolation
// between services as the demo backend enforces it. (The real rules are exercised by rules-sim.test.js and the emulator test.)
import test from 'node:test';
import assert from 'node:assert/strict';

const root = new URL('../public/js/', import.meta.url);
const { createBackend } = await import(new URL('data/backend-demo.js', root));
const { createStore, RULES_SAFE_BATCH } = await import(new URL('store.js', root));
const { CONFIG } = await import(new URL('config.js', root));
const { todayISO } = await import(new URL('lib/dates.js', root));

const DEFAULT = CONFIG.serviceId;
const S4 = 'primary-4-girls';
const S5 = 'primary-5-girls';
const flush = (ms = 130) => new Promise((r) => setTimeout(r, ms));

async function until(cond, what, tries = 80) {
  for (let i = 0; i < tries && !cond(); i++) await flush(50);
  assert.ok(cond(), `timed out waiting for: ${what}`);
}

/** Starts the real store on a fresh demo backend, signed in as the given demo account. `setup(backend)` runs before sign-in. */
async function start(as = '', setup = null) {
  globalThis.location = { search: `?demo${as ? `&as=${as}` : ''}`, hash: '', href: 'http://localhost/' };
  const backend = await createBackend({ serviceId: DEFAULT, serviceName: 'اختبار', today: todayISO() });
  setup?.(backend);
  const store = createStore(backend, CONFIG);
  store.start();
  return { store, S: store.state, A: store.actions, backend, D: backend._debug };
}
const ready = (S) => until(() => S.phase === 'ready' && S.loaded.members && S.loaded.staff, 'the service to be ready');

test('an administrator lands in his own service and is not the owner', async () => {
  const { S } = await start('');
  await ready(S);
  assert.equal(S.serviceId, DEFAULT);
  assert.equal(S.owner, false);
  assert.equal(S.can.owner, false);
  assert.deepEqual(S.memberships.map((m) => m.id), [DEFAULT]);
  assert.ok(S.service?.name);
  assert.deepEqual(S.services, [], 'only the owner sees the list of services');
});

test('a servant of a small service is found through the login index and lands in THAT service', async () => {
  const { S } = await start('admin5');
  await ready(S);
  assert.equal(S.serviceId, S5);
  assert.match(S.service.name, /الخامس/);
  assert.ok(S.members.length > 0 && S.members.every((m) => m.createdBy === 'admin5@demo.test'), 'only this service\'s people are loaded');
});

test('the owner lands on the platform home and sees every service', async () => {
  const { S } = await start('owner');
  await until(() => S.phase === 'platform' && S.loaded.services, 'the owner\'s home');
  assert.equal(S.owner, true);
  assert.equal(S.can.owner, true);
  assert.equal(S.serviceId, null, 'no service is open');
  assert.deepEqual(S.services.map((x) => x.id).sort(), [DEFAULT, S4, S5].sort());
  assert.equal(S.members.length, 0, 'no service data on the home page');
});

test('the owner opens any service and works there as its administrator; leaving returns to the home page', async () => {
  const { S, A } = await start('owner');
  await until(() => S.phase === 'platform', 'home');
  assert.deepEqual(A.openService(S4), { ok: true });
  await ready(S);
  assert.equal(S.serviceId, S4);
  assert.equal(S.me.owner, true);
  for (const flag of ['admin', 'manageTeam', 'manageSettings', 'finance', 'editMember', 'deleteMember', 'owner']) assert.equal(S.can[flag], true, flag);
  const mine = S.members.map((m) => m.id);
  A.leaveService();
  await until(() => S.phase === 'platform', 'home again');
  assert.equal(S.members.length, 0, 'the first service\'s data is gone from memory');
  A.openService(DEFAULT);
  await ready(S);
  assert.equal(S.serviceId, DEFAULT);
  assert.ok(S.members.every((m) => !mine.includes(m.id)), 'the two services share no people');
});

test('the owner adds the first administrator or any servant e-mail inside a service, and the login index follows', async () => {
  const { S, A, D } = await start('owner');
  await until(() => S.phase === 'platform', 'home');
  A.openService(S5);
  await ready(S);
  const res = A.saveStaff({ email: ' New.Admin@Example.com ', name: 'أمين جديد', role: 'admin' });
  assert.equal(res.ok, true);
  await flush();
  assert.ok(S.staff.some((x) => x.id === 'new.admin@example.com' && x.role === 'admin'));
  assert.ok(D.index.get('new.admin@example.com')?.has(S5), 'the login-index entry was written with the team entry');
  assert.equal(D.index.get('new.admin@example.com').get(S5).updatedBy, 'owner@demo.test');
  A.removeStaff('new.admin@example.com');
  await flush();
  assert.ok(!S.staff.some((x) => x.id === 'new.admin@example.com'));
  assert.ok(!D.index.get('new.admin@example.com')?.has(S5), 'the login-index entry is removed with the team entry');
});

test('createService: validates, then writes the service, its first administrator and the login index in one batch', async () => {
  const { S, A, backend, D } = await start('owner');
  await until(() => S.phase === 'platform' && S.loaded.services, 'home');
  const bad = A.createService({ id: 'Primary 6', name: 'ص', adminEmail: 'not-an-email' });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.id && bad.errors.name && bad.errors.adminEmail);
  assert.equal(A.createService({ id: S4, name: 'اسم مكرر' }).errors.id, 'هذا المعرّف مستخدم لخدمة أخرى');

  const batches = [];
  const original = backend.batch.bind(backend);
  backend.batch = (ops) => (batches.push(ops), original(ops));
  const res = A.createService({ id: 'primary-6-girls', name: 'خدمة الصف السادس - بنات', cardTitle: 'الصف السادس', cardSubtitle: 'بنات', adminEmail: 'Admin6@Example.com', adminName: 'أمين السادس' });
  assert.deepEqual(res, { ok: true, id: 'primary-6-girls' });
  assert.equal(batches.length, 1, 'one batch');
  assert.deepEqual(batches[0].map((o) => o.path), ['services/primary-6-girls', 'services/primary-6-girls/staff/admin6@example.com', 'userServices/admin6@example.com/services/primary-6-girls']);
  await flush();
  assert.ok(S.services.some((x) => x.id === 'primary-6-girls' && x.cardTitle === 'الصف السادس'));
  assert.equal(D.services.get('primary-6-girls').cols.staff.get('admin6@example.com').role, 'admin');
  assert.ok(D.index.get('admin6@example.com').has('primary-6-girls'));
  // a service without an administrator is fine too (he can be added later from inside it)
  assert.equal(A.createService({ id: 'bare', name: 'خدمة بلا أمين بعد' }).ok, true);
});

test('only the owner creates services or pauses them; an administrator cannot open a service that is not his', async () => {
  const { S, A } = await start('admin');
  await ready(S);
  assert.equal(A.createService({ id: 'x-service', name: 'خدمة' }).ok, false);
  assert.equal(A.setServicePaused(DEFAULT, true).ok, false);
  assert.equal(A.openService(S5).ok, false);
  assert.equal(S.serviceId, DEFAULT, 'nothing changed');
});

test('the pause button: the service\'s people see "under repair", the owner still works, a resume brings them back', async () => {
  const { S, A, backend } = await start('owner');
  await until(() => S.phase === 'platform' && S.loaded.services, 'home');
  assert.deepEqual(A.setServicePaused(S5, true, 'نراجع البيانات'), { ok: true });
  await flush();
  const paused = S.services.find((x) => x.id === S5);
  assert.equal(paused.paused, true);
  assert.equal(paused.pauseNote, 'نراجع البيانات');
  assert.equal(paused.pausedBy, 'owner@demo.test');

  backend.demoSwitchUser('admin5'); // the service's own administrator
  await until(() => S.phase === 'paused', 'the "under repair" screen');
  assert.equal(S.service.pauseNote, 'نراجع البيانات');
  assert.equal(S.members.length, 0, 'no data is loaded for a paused service');
  assert.equal(S.serviceId, S5);

  backend.demoSwitchUser('owner'); // the owner goes in and works as usual while it is paused
  await until(() => S.phase === 'platform', 'home');
  A.openService(S5);
  await ready(S);
  assert.equal(S.service.paused, true);
  assert.ok(S.members.length > 0);
  assert.deepEqual(A.setServicePaused(S5, false), { ok: true });
  await flush();
  assert.equal(S.service.paused, false);
  assert.equal(S.service.pauseNote, '');

  backend.demoSwitchUser('admin5');
  await ready(S);
  assert.equal(S.serviceId, S5);
});

test('a service paused (and resumed) while its people are inside moves them to the "under repair" screen and back', async () => {
  const { S, D } = await start('admin5');
  await ready(S);
  const people = S.members.length;
  D.services.get(S5).doc.paused = true;
  D.services.get(S5).doc.pauseNote = 'صيانة';
  D.touch();
  await until(() => S.phase === 'paused', 'paused');
  assert.equal(S.members.length, 0);
  assert.equal(S.service.pauseNote, 'صيانة');
  D.services.get(S5).doc.paused = false;
  D.touch();
  await ready(S);
  assert.equal(S.members.length, people, 'the data is back');
});

test('a person who is removed from the team while he is inside gets the "access withdrawn" screen', async () => {
  const { S, D } = await start('admin5');
  await ready(S);
  D.services.get(S5).cols.staff.delete('admin5@demo.test');
  D.touch();
  await until(() => S.phase === 'denied', 'denied');
  assert.ok(['revoked', 'not-listed'].includes(S.deniedReason), S.deniedReason);
  assert.equal(S.members.length, 0, 'his data is dropped from memory');
});

test('a person who is listed nowhere is told he is not added', async () => {
  const { S } = await start('stranger');
  await until(() => S.phase === 'denied', 'denied');
  assert.equal(S.deniedReason, 'not-listed');
});

test('a suspended person is told his account is stopped', async () => {
  const { S } = await start('admin5', (b) => {
    const e = b._debug.services.get(S5).cols.staff.get('admin5@demo.test');
    e.active = false;
  });
  await until(() => S.phase === 'denied', 'denied');
  assert.equal(S.deniedReason, 'disabled');
});

test('a person who belongs to two services picks one, and can come back to the list', async () => {
  const { S, A } = await start('admin5', (b) => {
    const { services, index } = b._debug;
    services.get(S4).cols.staff.set('admin5@demo.test', { id: 'admin5@demo.test', email: 'admin5@demo.test', name: 'أمين الخامس', role: 'admin', active: true, createdAt: 1 });
    index.get('admin5@demo.test').set(S4, { email: 'admin5@demo.test', serviceId: S4, updatedAt: 1, updatedBy: 'owner@demo.test' });
  });
  await until(() => S.phase === 'choose' && S.choices.length === 2, 'the choice screen');
  assert.deepEqual(S.choices.map((c) => c.id).sort(), [S4, S5].sort());
  assert.ok(S.choices.every((c) => c.name.length > 3 && c.paused === false));
  assert.equal(A.openService(DEFAULT).ok, false, 'a third service is not his');
  assert.equal(A.openService(S4).ok, true);
  await ready(S);
  assert.equal(S.serviceId, S4);
  A.leaveService();
  await until(() => S.phase === 'choose', 'the list again');
  assert.equal(S.members.length, 0);
});

test('a reload keeps the owner inside the service he was in (until he leaves it)', async () => {
  const store = new Map();
  globalThis.sessionStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  try {
    const { S, A, store: st } = await (async () => {
      const r = await start('owner');
      return { ...r, store: r.store };
    })();
    await until(() => S.phase === 'platform', 'home');
    A.openService(S4);
    await ready(S);
    st.retry(); // what a reload does: the session starts over
    await ready(S);
    assert.equal(S.serviceId, S4, 'back in the same service');
    A.leaveService();
    await until(() => S.phase === 'platform', 'home');
    st.retry();
    await until(() => S.phase === 'platform' && S.loaded.services, 'home again');
    assert.equal(S.serviceId, null);
  } finally {
    delete globalThis.sessionStorage;
  }
});

test('name, card lines and logo: the owner edits any service, an administrator his own, nobody another one', async () => {
  const { S, A, backend } = await start('owner');
  await until(() => S.phase === 'platform' && S.loaded.services, 'home');
  assert.equal(A.saveServiceIdentity(S4, { name: 'ص' }).ok, false);
  assert.deepEqual(A.saveServiceIdentity(S4, { name: 'خدمة الصف الرابع - بنات (جديد)', cardTitle: 'رابعة ابتدائي', cardSubtitle: 'بنات' }), { ok: true });
  await flush();
  const four = S.services.find((x) => x.id === S4);
  assert.deepEqual([four.name, four.cardTitle, four.cardSubtitle], ['خدمة الصف الرابع - بنات (جديد)', 'رابعة ابتدائي', 'بنات']);

  const png = 'data:image/png;base64,iVBORw0KGgo=';
  assert.equal(A.saveLogo(S4, 'not an image').ok, false);
  assert.equal(A.saveLogo(S4, 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=').ok, false, 'a script-capable image type is refused');
  assert.equal(A.saveLogo(S4, 'data:image/png;base64,' + 'A'.repeat(150000)).ok, false, 'too big');
  assert.equal(A.saveLogo(S4, png).ok, true);
  await flush();

  backend.demoSwitchUser('admin4');
  await ready(S);
  assert.equal(S.serviceId, S4);
  assert.equal(S.logo, png);
  assert.equal(S.service.cardTitle, 'رابعة ابتدائي');
  assert.equal(A.saveServiceIdentity(S4, { cardTitle: 'تعديل الأمين' }).ok, true);
  assert.equal(A.saveServiceIdentity(S5, { cardTitle: 'تعديل خدمة أخرى' }).ok, false, 'not his service');
  assert.equal(A.saveLogo(S4, null).ok, true);
  await flush();
  assert.equal(S.logo, null);
  assert.equal(S.service.cardTitle, 'تعديل الأمين');
});

test('isolation in the demo backend: an administrator cannot read or write another service, nor touch the pause', async () => {
  const { S, backend } = await start('admin4');
  await ready(S);
  assert.equal(S.serviceId, S4);
  backend.useService(S5);
  for (const name of ['members', 'meetings', 'attendance', 'followups', 'staff', 'ledger']) await assert.rejects(() => backend.getCollection(name, {}), /permission/, name);
  await assert.rejects(() => backend.set('members', 'x', { kind: 'member', name: 'اختراق' }), /permission/);
  await assert.rejects(() => backend.getRootDoc(`services/${S5}`), /permission/);
  backend.useService(S4);
  await assert.rejects(() => backend.batch([{ op: 'set', path: `services/${S4}`, data: { paused: true }, merge: true }]), /permission/, 'only the owner pauses');
  await assert.rejects(() => backend.batch([{ op: 'set', path: `userServices/x@example.com/services/${S5}`, data: { email: 'x@example.com', serviceId: S5, updatedAt: 1, updatedBy: 'admin4@demo.test' } }]), /permission/, 'an index entry only for his own service');
  await assert.rejects(() => backend.batch([{ op: 'set', path: 'services/another-one', data: { name: 'خدمة جديدة' } }]), /permission/, 'only the owner creates services');
});

test('createService: an empty first card line defaults to the service name; a given one is kept', async () => {
  const { S, A } = await start('owner');
  await until(() => S.phase === 'platform' && S.loaded.services, 'home');
  assert.equal(A.createService({ id: 'no-title', name: 'خدمة بلا عنوان للكارت', cardSubtitle: 'فرعي' }).ok, true);
  assert.equal(A.createService({ id: 'with-title', name: 'خدمة لها عنوان', cardTitle: '  عنوان مختار  ' }).ok, true);
  await flush();
  const a = S.services.find((x) => x.id === 'no-title');
  const b = S.services.find((x) => x.id === 'with-title');
  assert.deepEqual([a.cardTitle, a.cardSubtitle], ['خدمة بلا عنوان للكارت', 'فرعي']);
  assert.deepEqual([b.cardTitle, b.cardSubtitle], ['عنوان مختار', '']);
});

test('loadLogo: the owner reads the logo of a service he has not opened; nobody reads a logo he may not see', async () => {
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  const { S, A, backend } = await start('owner');
  await until(() => S.phase === 'platform' && S.loaded.services, 'home');
  assert.equal(await A.loadLogo(S4), null, 'no logo yet');
  assert.equal(A.saveLogo(S4, png).ok, true);
  await flush();
  assert.equal(await A.loadLogo(S4), png, 'read without opening the service');
  assert.equal(await A.loadLogo(S5), null, 'another service has its own (empty) logo');
  assert.equal(await A.loadLogo('no-such-service'), null);

  A.openService(S4);
  await ready(S);
  assert.equal(await A.loadLogo(S4), png, 'the open service answers from what is already loaded');

  backend.demoSwitchUser('stranger');
  await until(() => S.phase === 'denied', 'the stranger to be turned away');
  assert.equal(await A.loadLogo(S4), null, 'a person who belongs nowhere gets nothing, not an error');
});

test('saveSettings: the administrator saves name, card lines and settings together; a bad name saves nothing', async () => {
  const { S, A } = await start('admin4');
  await ready(S);
  const before = S.service.name;
  const bad = A.saveSettings({ name: ' ', cardTitle: 'لن يُحفظ', settings: { absenceThreshold: 6 } });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.name);
  await flush();
  assert.equal(S.service.name, before);
  assert.notEqual(S.service.cardTitle, 'لن يُحفظ');
  assert.deepEqual(A.saveSettings({ name: '  خدمة معدّلة  ', cardTitle: 'عنوان', cardSubtitle: 'فرعي', settings: { absenceThreshold: 4 } }), { ok: true });
  await flush();
  assert.deepEqual([S.service.name, S.service.cardTitle, S.service.cardSubtitle, S.settings.absenceThreshold], ['خدمة معدّلة', 'عنوان', 'فرعي', 4]);
  assert.ok(S.settings.meetingWeekday !== undefined, 'the settings that were not sent are kept');
});

// ---------------------------------------------------------------------------------------------------------------- moving people
const { makeQrPayload } = await import(new URL('lib/ids.js', root));

test('transferMembers: the owner moves people to another service with the same ids and QR codes; the old records are only marked', async () => {
  const { S, A, backend, D } = await start('owner');
  await until(() => S.phase === 'platform' && S.loaded.services, 'home');
  A.openService(S4);
  await ready(S);
  const before4 = S.members.length;
  const before5 = D.services.get(S5).cols.members.size;
  const picked = S.members.filter((m) => m.kind === 'member').slice(0, 5);
  assert.equal(picked.length, 5);
  const batches = [];
  const original = backend.batch.bind(backend);
  backend.batch = (ops) => (batches.push(ops), original(ops));

  const res = A.transferMembers(picked.map((m) => m.id), S5);
  assert.equal(res.ok, true);
  assert.equal(res.moved.length, 5);
  assert.equal(res.toName, S.services.find((x) => x.id === S5).name);
  assert.deepEqual(batches.map((b) => b.length), [4, 4, 2], 'two people per batch, never more than the rules budget');
  assert.ok(batches.every((b) => b.every((o) => o.path.startsWith('services/'))));
  await flush(250);

  // the old service: everybody is still there, the five are marked and their notes say where they went
  assert.equal(S.members.length, before4, 'nobody is deleted');
  for (const m of picked) {
    const now = S.byId.get(m.id);
    assert.equal(now.status, 'moved');
    assert.match(now.notes, /نُقل إلى «.*الخامس.*»/);
    assert.equal(now.qr, m.qr, 'the old record keeps its code');
  }
  // the new service: fresh records with the same id and the same QR
  const there = D.services.get(S5).cols.members;
  assert.equal(there.size, before5 + 5);
  for (const m of picked) {
    const doc = there.get(m.id);
    assert.ok(doc, 'same document id');
    assert.equal(doc.qr, m.qr);
    assert.equal(doc.status, 'active');
    assert.equal(doc.assignedTo, null);
    assert.equal(doc.createdBy, 'owner@demo.test');
    assert.equal(doc.name, m.name);
    assert.equal(doc.needs, m.needs, 'his needs travel with him');
    assert.ok(!('fu' in doc));
    assert.match(doc.notes, /نُقل من «.*الرابع.*»/);
  }

  // inside the new service the printed card works and the old service says "moved"
  A.leaveService();
  await until(() => S.phase === 'platform', 'home');
  A.openService(S5);
  await ready(S);
  const person = S.byQr.get(picked[0].qr);
  assert.equal(person?.id, picked[0].id, 'the QR code finds him in the new service');
  const meeting = A.createMeeting({ date: S.today });
  await until(() => S.meetings.some((m) => m.id === meeting.id), 'the meeting');
  assert.equal(A.markByQr(meeting.id, makeQrPayload(CONFIG.qrPrefix, picked[0].qr)).status, 'created', 'attendance is recorded in the new service');
  A.leaveService();
  await until(() => S.phase === 'platform', 'home again');
  A.openService(S4);
  await ready(S);
  const meeting4 = S.meetings[0];
  const scan = A.markByQr(meeting4?.id || 'none', makeQrPayload(CONFIG.qrPrefix, picked[0].qr));
  assert.equal(scan.status, 'moved', 'his card does not record attendance in the service he left');
  assert.equal(scan.member.id, picked[0].id);
  assert.ok(!S.attendance.some((a) => a.memberId === picked[0].id && a.method === 'qr' && a.date === S.today), 'nothing was written');
});

test('transferMembers: the people of the two services stay apart, and the new service\'s own administrator sees the newcomers', async () => {
  const { S, A, backend } = await start('owner');
  await until(() => S.phase === 'platform' && S.loaded.services, 'home');
  A.openService(S4);
  await ready(S);
  const m = S.members.find((x) => x.kind === 'member');
  assert.equal(A.transferMembers([m.id], S5).ok, true);
  await flush(250);
  backend.demoSwitchUser('admin5');
  await ready(S);
  assert.equal(S.serviceId, S5);
  assert.ok(S.byId.get(m.id), 'visible to the administrator of the target');
  assert.ok(S.members.every((x) => x.id === m.id || x.createdBy === 'admin5@demo.test'), 'the rest of the service is its own');
  backend.demoSwitchUser('admin4');
  await ready(S);
  assert.equal(S.byId.get(m.id).status, 'moved', 'the administrator of the old service sees him marked, not deleted');
});

test('transferMembers: moving back restores the old record of that service under the same id', async () => {
  const { S, A, D } = await start('owner');
  await until(() => S.phase === 'platform' && S.loaded.services, 'home');
  A.openService(S4);
  await ready(S);
  const m = S.members.find((x) => x.kind === 'member');
  assert.equal(A.transferMembers([m.id], S5).ok, true);
  await flush(250);
  A.leaveService();
  await until(() => S.phase === 'platform', 'home');
  A.openService(S5);
  await ready(S);
  assert.equal(A.transferMembers([m.id], S4).ok, true);
  await flush(250);
  assert.equal(D.services.get(S5).cols.members.get(m.id).status, 'moved');
  const back = D.services.get(S4).cols.members.get(m.id);
  assert.equal(back.status, 'active', 'active again in the first service');
  assert.equal(back.qr, m.qr);
  assert.match(back.notes, /نُقل من «.*الخامس.*»/);
});

test('transferMembers: only the owner, only to a service that exists, never servants, never to the same service', async () => {
  const admin = await start('admin4');
  await ready(admin.S);
  assert.equal(admin.A.transferMembers([admin.S.members[0].id], S5).ok, false, 'an administrator cannot move people');
  await flush(200);
  assert.ok(admin.D.services.get(S5).cols.members.size > 0 && ![...admin.D.services.get(S5).cols.members.values()].some((x) => x.name === admin.S.members[0].name && x.createdBy === 'admin4@demo.test'), 'nothing reached the other service');

  const { S, A } = await start('owner');
  await until(() => S.phase === 'platform' && S.loaded.services, 'home');
  A.openService(S4);
  await ready(S);
  const ids = S.members.filter((x) => x.kind === 'member').slice(0, 2).map((x) => x.id);
  assert.equal(A.transferMembers(ids, 'no-such-service').ok, false);
  assert.equal(A.transferMembers(ids, S4).ok, false, 'not to the service he is in');
  assert.equal(A.transferMembers([], S5).ok, false);
  assert.equal(A.transferMembers(['nobody'], S5).ok, false);
  const servant = S.members.find((x) => x.kind === 'servant');
  assert.ok(servant);
  const mixed = A.transferMembers([servant.id, ids[0]], S5);
  assert.equal(mixed.ok, true);
  assert.deepEqual(mixed.moved.map((x) => x.id), [ids[0]]);
  assert.deepEqual(mixed.skipped.map((x) => x.id), [servant.id], 'the servant stays where he is');
  assert.equal(A.transferMembers([servant.id], S5).ok, false);
});

// ---------------------------------------------------------------------------------------------------- the owner's login-index check
const entriesOf = (D) => [...D.index.entries()].flatMap(([mail, m]) => [...m.keys()].map((sid) => `${mail}|${sid}`)).sort();
const teamEntries = (D) => [...D.services.values()].reduce((n, x) => n + x.cols.staff.size, 0);
const team = (mail, role = 'servant', extra = {}) => ({ id: mail, email: mail, name: 'تجربة', role, active: true, createdAt: 1, ...extra });
/** Runs `fn` with console.error silenced (the action logs the failures it reports). */
async function quietly(fn) {
  const real = console.error;
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.error = real;
  }
}

test('rebuildLoginIndex: writes only the entries that are missing and leaves everything else exactly as it was', async () => {
  const { S, A, D } = await start('owner');
  await until(() => S.phase === 'platform' && S.loaded.services, 'home');
  const complete = entriesOf(D);
  assert.equal(complete.length, teamEntries(D), 'in the demo every team entry has its login-index entry');
  assert.ok(complete.length >= 7);
  const untouched = D.index.get('admin4@demo.test').get(S4);
  D.index.get('admin5@demo.test').delete(S5);
  D.index.get('servant4@demo.test').delete(S4);
  D.index.set('ghost@example.com', new Map([[S4, { email: 'ghost@example.com', serviceId: S4, updatedAt: 1, updatedBy: 'x@example.com' }]])); // nobody of that service has this e-mail

  const res = await A.rebuildLoginIndex();
  assert.equal(res.ok, true);
  assert.deepEqual({ services: res.services, people: res.people, checked: res.checked, repaired: res.repaired, skipped: res.skipped }, { services: 3, people: complete.length, checked: complete.length, repaired: 2, skipped: 0 });
  assert.deepEqual(entriesOf(D).filter((e) => !e.startsWith('ghost@')), complete, 'the two lost entries are back');
  const back = D.index.get('admin5@demo.test').get(S5);
  assert.deepEqual([back.email, back.serviceId, back.updatedBy], ['admin5@demo.test', S5, 'owner@demo.test'], 'the new entry says who wrote it');
  assert.equal(typeof back.updatedAt, 'number');
  assert.strictEqual(D.index.get('admin4@demo.test').get(S4), untouched, 'an entry that was there is not rewritten');
  assert.ok(D.index.get('ghost@example.com').has(S4), 'nothing is deleted, not even an entry nobody needs');

  const again = await A.rebuildLoginIndex();
  assert.deepEqual([again.ok, again.repaired, again.checked], [true, 0, complete.length], 'a second check finds nothing to do');
});

test('rebuildLoginIndex: a person in the team of two services gets an entry for each', async () => {
  const { S, A, D } = await start('owner');
  await until(() => S.phase === 'platform' && S.loaded.services, 'home');
  D.services.get(S4).cols.staff.set('admin5@demo.test', team('admin5@demo.test')); // added to a second service by hand, with no index entry
  assert.ok(!D.index.get('admin5@demo.test').has(S4));
  const res = await A.rebuildLoginIndex();
  assert.equal(res.repaired, 1);
  assert.deepEqual([...D.index.get('admin5@demo.test').keys()].sort(), [S4, S5].sort());
});

test('rebuildLoginIndex: a team entry whose id cannot be an index e-mail is reported and left out', async () => {
  const { S, A, D } = await start('owner');
  await until(() => S.phase === 'platform' && S.loaded.services, 'home');
  D.services.get(S4).cols.staff.set('Boss@Example.com', team('Boss@Example.com', 'admin'));
  D.services.get(S4).cols.staff.set('fine@example.com', team('fine@example.com'));
  const res = await A.rebuildLoginIndex();
  assert.deepEqual([res.ok, res.repaired, res.skipped], [true, 1, 1]);
  assert.ok(D.index.get('fine@example.com').has(S4));
  assert.ok(!D.index.has('Boss@Example.com') && !D.index.has('boss@example.com'), 'nothing was written for the odd one');
});

test('rebuildLoginIndex: a long list is written in small batches', async () => {
  const { S, A, D, backend } = await start('owner');
  await until(() => S.phase === 'platform' && S.loaded.services, 'home');
  for (let i = 0; i < 9; i++) D.services.get(S4).cols.staff.set(`late${i}@example.com`, team(`late${i}@example.com`));
  const sizes = [];
  const real = backend.batch.bind(backend);
  backend.batch = (ops) => (sizes.push(ops.length), real(ops));
  const res = await A.rebuildLoginIndex();
  assert.equal(res.repaired, 9);
  assert.deepEqual(sizes, [4, 4, 1], 'never more writes in one batch than the rules can look up');
  assert.ok(sizes.every((n) => n <= RULES_SAFE_BATCH));
});

test('rebuildLoginIndex: only the owner may run it, and a failed read or a dropped connection says so', async () => {
  const admin = await start('admin4');
  await ready(admin.S);
  admin.D.index.get('servant4@demo.test').delete(S4);
  const denied = await admin.A.rebuildLoginIndex();
  assert.equal(denied.ok, false);
  assert.match(denied.error, /لمالك/);
  assert.ok(!admin.D.index.get('servant4@demo.test').has(S4), 'an administrator cannot repair the index with it');

  const { S, A, D, backend } = await start('owner');
  await until(() => S.phase === 'platform' && S.loaded.services, 'home');
  D.index.get('admin5@demo.test').delete(S5);
  const real = backend.getRootCollection.bind(backend);
  backend.getRootCollection = async (path) => {
    if (path.startsWith('userServices/')) throw Object.assign(new Error('offline'), { code: 'unavailable' });
    return real(path);
  };
  const failed = await quietly(() => A.rebuildLoginIndex());
  assert.equal(failed.ok, false);
  assert.match(failed.error, /الاتصال/);
  assert.ok(!D.index.get('admin5@demo.test').has(S5), 'a check that could not read writes nothing');
  backend.getRootCollection = real;

  const hung = backend.batch.bind(backend);
  backend.batch = () => new Promise(() => {}); // the server never answers
  const cut = await quietly(() => A.rebuildLoginIndex({ waitMs: 40 }));
  assert.equal(cut.ok, false);
  assert.match(cut.error, /انقطع الاتصال/);
  backend.batch = hung;
  assert.equal((await A.rebuildLoginIndex()).repaired, 1, 'when the connection is back the same check finishes the job');
});
