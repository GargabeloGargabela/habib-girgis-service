// Team onboarding: adding a team member (someone who may sign in) also gives them a servant profile, so they appear in
// attendance and in the monthly dues. Runs the real store on the demo backend.
import test from 'node:test';
import assert from 'node:assert/strict';

const root = new URL('../public/js/', import.meta.url);
const { createBackend } = await import(new URL('data/backend-demo.js', root));
const { createStore } = await import(new URL('store.js', root));
const { CONFIG } = await import(new URL('config.js', root));
const { todayISO } = await import(new URL('lib/dates.js', root));

const flush = () => new Promise((r) => setTimeout(r, 130));

/** Starts a store as the given demo account ('' = the administrator, 'servant' = an ordinary servant) and records every write. */
async function start(as = '') {
  globalThis.location = { search: as ? `?as=${as}` : '', hash: '', href: 'http://localhost/' }; // the demo backend reads ?as=...
  const calls = [];
  const backend = await createBackend({ serviceId: CONFIG.serviceId, serviceName: 'اختبار', today: todayISO() });
  for (const name of ['set', 'update', 'remove', 'batch']) {
    const original = backend[name].bind(backend);
    backend[name] = (...args) => {
      calls.push({ name, args });
      return original(...args);
    };
  }
  const store = createStore(backend, CONFIG);
  store.start();
  for (let i = 0; i < 50 && !(store.state.phase === 'ready' && store.state.loaded.staff && store.state.loaded.members); i++) await flush();
  assert.equal(store.state.phase, 'ready');
  return { store, S: store.state, A: store.actions, calls, backend };
}

const profiles = (S, email) => S.members.filter((m) => m.kind === 'servant' && m.email === email);

test('a new team member with "create servant profile" is written as ONE batch: the account, the login index and the profile together', async () => {
  const { S, A, calls } = await start();
  const before = S.members.length;
  const res = A.saveStaff({ email: ' New.Servant@Example.com ', name: 'مينا جرجس', role: 'servant', createServant: true, phone: '٠١٠١٢٣٤٥٦٧٨' });
  assert.deepEqual({ ok: res.ok, profile: res.profile }, { ok: true, profile: 'created' });
  assert.equal(calls.filter((c) => c.name === 'batch').length, 1, 'one batch');
  assert.equal(calls.filter((c) => c.name === 'set').length, 0, 'no separate account write that could succeed alone');
  const ops = calls.find((c) => c.name === 'batch').args[0];
  assert.deepEqual(ops.map((o) => [o.op, o.collection || o.path]), [
    ['set', 'staff'],
    ['set', 'userServices/new.servant@example.com/services/' + CONFIG.serviceId],
    ['set', 'members'],
  ]);
  assert.deepEqual(ops[1].data, { email: 'new.servant@example.com', serviceId: CONFIG.serviceId, updatedAt: ops[1].data.updatedAt, updatedBy: 'admin@demo.test' }, 'the login-index entry names the e-mail, the service and who wrote it');
  await flush();
  assert.ok(S.staff.some((x) => x.id === 'new.servant@example.com' && x.role === 'servant' && x.active === true), 'the account is in the team (lower-case e-mail)');
  assert.equal(S.members.length, before + 1);
  const [p] = profiles(S, 'new.servant@example.com');
  assert.ok(p, 'the profile carries the e-mail');
  assert.equal(p.name, 'مينا جرجس');
  assert.equal(p.phone, '01012345678', 'the phone is normalised');
  assert.equal(p.status, 'active');
  assert.ok(typeof p.qr === 'string' && p.qr.length >= 8, 'the profile has its own QR code');
});

test('without the checkbox only the account and its login-index entry are written (no profile)', async () => {
  const { S, A, calls } = await start();
  const before = S.members.length;
  const res = A.saveStaff({ email: 'plain@example.com', name: 'بدون ملف', role: 'servant', createServant: false });
  assert.deepEqual({ ok: res.ok, profile: res.profile }, { ok: true, profile: 'none' });
  assert.deepEqual(calls.map((c) => c.name), ['batch'], 'one batch');
  assert.deepEqual(calls[0].args[0].map((o) => o.collection || o.path), ['staff', `userServices/plain@example.com/services/${CONFIG.serviceId}`]);
  await flush();
  assert.equal(S.members.length, before);
  assert.equal(profiles(S, 'plain@example.com').length, 0);
});

test('a name that is too short for a profile stops everything: no account, no profile', async () => {
  const { S, A, calls } = await start();
  const res = A.saveStaff({ email: 'noname@example.com', name: 'م', role: 'servant', createServant: true });
  assert.equal(res.ok, false);
  assert.ok(res.errors.name, 'the error is attached to the name field');
  assert.equal(calls.length, 0, 'nothing was written');
  await flush();
  assert.ok(!S.staff.some((x) => x.id === 'noname@example.com'));
});

test('an existing servant with the same name and no e-mail is reused (linked), never duplicated', async () => {
  const { S, A } = await start();
  const added = A.addMember({ kind: 'servant', name: 'بولس الخادم', phone: '', duty: 'الترانيم' }, { requirePhone: false });
  assert.ok(added.ok);
  await flush();
  const before = S.members.length;
  const res = A.saveStaff({ email: 'paul@example.com', name: 'بُولس الخادم', role: 'servant', createServant: true });
  assert.equal(res.profile, 'linked', 'names are compared the Arabic-insensitive way used everywhere else');
  await flush();
  assert.equal(S.members.length, before, 'no second profile');
  const [p] = profiles(S, 'paul@example.com');
  assert.equal(p.id, added.id);
  assert.equal(p.duty, 'الترانيم', 'the rest of the profile is untouched');
});

test('a profile that already has this e-mail is left alone ("exists")', async () => {
  const { S, A, calls } = await start();
  A.addMember({ kind: 'servant', name: 'مرقس الخادم', phone: '', email: 'mark@example.com' }, { requirePhone: false });
  await flush();
  const before = S.members.length;
  calls.length = 0;
  const res = A.saveStaff({ email: 'mark@example.com', name: 'مرقس الخادم', role: 'servant', createServant: true });
  assert.equal(res.profile, 'exists');
  await flush();
  assert.equal(S.members.length, before);
  assert.deepEqual(calls.map((c) => c.name), ['batch'], 'only the account (with its login-index entry) is written');
  assert.deepEqual(calls[0].args[0].map((o) => o.collection || o.path), ['staff', `userServices/mark@example.com/services/${CONFIG.serviceId}`], 'no profile write');
});

test('editing an existing team member never creates a profile, even if the flag is sent', async () => {
  const { S, A } = await start();
  const before = S.members.length;
  const res = A.saveStaff({ email: 'servant@demo.test', name: 'خادم (تجريبي) معدّل', role: 'servant', active: true, createServant: true });
  assert.equal(res.profile, 'none');
  await flush();
  assert.equal(S.members.length, before);
  assert.equal(S.staff.find((x) => x.id === 'servant@demo.test').name, 'خادم (تجريبي) معدّل');
});

test('createServantProfile: gives an existing account a profile, and refuses an account without a usable name', async () => {
  const { S, A } = await start();
  A.saveStaff({ email: 'late@example.com', name: 'متأخر الإضافة', role: 'servant' });
  A.saveStaff({ email: 'blank@example.com', name: '', role: 'servant' });
  await flush();
  const res = A.createServantProfile('late@example.com');
  assert.deepEqual({ ok: res.ok, profile: res.profile }, { ok: true, profile: 'created' });
  await flush();
  assert.equal(profiles(S, 'late@example.com').length, 1);
  assert.equal(A.createServantProfile('late@example.com').profile, 'exists', 'pressing it twice is harmless');
  await flush();
  assert.equal(profiles(S, 'late@example.com').length, 1);
  assert.equal(A.createServantProfile('blank@example.com').ok, false);
  assert.equal(A.createServantProfile('stranger@example.com').ok, false, 'not in the team');
});

test('createMissingServantProfiles: everyone gets exactly one profile, two accounts never share one, and a second run does nothing', async () => {
  const { S, A } = await start();
  const original = A.addMember({ kind: 'servant', name: 'يوسف الخادم', phone: '' }, { requirePhone: false });
  await flush();
  A.saveStaff({ email: 'y1@example.com', name: 'يوسف الخادم', role: 'servant' });
  A.saveStaff({ email: 'y2@example.com', name: 'يوسف الخادم', role: 'servant' });
  A.saveStaff({ email: 'nameless@example.com', name: '', role: 'servant' });
  await flush();
  const lacking = S.staff.filter((x) => x.id !== 'nameless@example.com' && profiles(S, x.id).length === 0).length;
  assert.ok(lacking >= 3, 'the scenario has accounts without a profile (the demo admin and the two new ones)');
  const res = A.createMissingServantProfiles();
  assert.equal(res.ok, true);
  assert.equal(res.linked, 1, 'one account takes the profile that already carried the name');
  assert.equal(res.skipped, 1, 'the account without a name is skipped, not guessed');
  assert.equal(res.created + res.linked, lacking, 'every other account without a profile got one');
  await flush();
  for (const staff of S.staff) {
    const want = staff.id === 'nameless@example.com' ? 0 : 1;
    assert.equal(profiles(S, staff.id).length, want, `${staff.id} has ${want} profile(s)`);
  }
  const sameName = S.members.filter((m) => m.name === 'يوسف الخادم');
  assert.equal(sameName.length, 2, 'the original plus one new profile, not three');
  assert.ok(sameName.some((m) => m.id === original.id && m.email), 'the original now carries an e-mail');
  const again = A.createMissingServantProfiles();
  assert.deepEqual({ created: again.created, linked: again.linked }, { created: 0, linked: 0 });
});

test('an ordinary servant cannot manage the team or create profiles', async () => {
  const { S, A, calls } = await start('servant');
  assert.equal(S.can.manageTeam, false);
  assert.equal(A.saveStaff({ email: 'x@example.com', name: 'محاولة', role: 'admin', createServant: true }).ok, false);
  assert.equal(A.createServantProfile('servant@demo.test').ok, false);
  assert.equal(A.createMissingServantProfiles().ok, false);
  assert.equal(calls.length, 0, 'nothing reached the backend');
});

test('the member form and the export carry the servant e-mail', async () => {
  const { S, A } = await start();
  const made = A.addMember({ kind: 'servant', name: 'سمعان الخادم', phone: '', email: ' Sim@Example.com ' }, { requirePhone: false });
  assert.equal(made.ok, true);
  assert.equal(A.addMember({ kind: 'servant', name: 'سمعان الثاني', phone: '', email: 'not-an-email' }, { requirePhone: false }).ok, false);
  await flush();
  assert.equal(S.byId.get(made.id).email, 'sim@example.com');
  const { membersRows } = await import(new URL('views/exports.js', root));
  const rows = membersRows(S.members, S.staff);
  const col = rows[0].indexOf('بريد الدخول (للخدام)');
  assert.ok(col > 0);
  assert.equal(rows.find((r) => r[0] === 'سمعان الخادم')[col], 'sim@example.com');
});
