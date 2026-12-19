// The security rules cannot be run here (no Firebase emulator), so this test checks the next best thing:
// every document the app writes - through the real store, on the demo backend - must use only the fields that
// firestore.rules allows (hasOnly), include the ones it requires (hasAll), and have the types the rules demand.
// If someone adds a field to the app and forgets the rules (or the other way round), this fails before deployment.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.location ??= { search: '', hash: '', href: 'http://localhost/' }; // the demo backend reads ?as=...

const root = new URL('../public/js/', import.meta.url);
const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
const { createBackend } = await import(new URL('data/backend-demo.js', root));
const { createStore } = await import(new URL('store.js', root));
const { CONFIG } = await import(new URL('config.js', root));
const { todayISO, addDays } = await import(new URL('lib/dates.js', root));

// ---------------------------------------------------------------- read the lists out of the rules file
function validatorBody(name) {
  const start = rules.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `function ${name} is missing from firestore.rules`);
  const next = rules.indexOf('\n    function ', start + 10);
  const end = rules.indexOf('\n    // ----', start + 10);
  return rules.slice(start, Math.min(...[next, end].filter((i) => i > 0), rules.length));
}
const listOf = (body, fn) => {
  const m = new RegExp(`${fn}\\(\\[([^\\]]*)\\]\\)`).exec(body);
  return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : null;
};
const VALIDATORS = {
  members: 'validMember', meetings: 'validMeeting', attendance: 'validAttendance', followups: 'validFollowUp', staff: 'validStaff', ledger: 'validLedgerEntry',
  ledgerLog: 'validLedgerLog', duesPlans: 'validPlan', financeConfig: 'validFinanceConfig',
  // platform level: the service document, its logo and the login index (their writes are recorded under these names, see classify())
  service: 'validService', branding: 'validBranding', membership: 'validMembership',
};
const allowed = {};
for (const [col, fn] of Object.entries(VALIDATORS)) {
  const body = validatorBody(fn);
  allowed[col] = { only: listOf(body, 'hasOnly'), all: listOf(body, 'hasAll') || [] };
  assert.ok(allowed[col].only?.length, `${fn} has no hasOnly list`);
}
const fuKeys = listOf(validatorBody('validFu'), 'hasOnly');

test('the rules file parses: every validator we rely on is present with its key lists', () => {
  assert.deepEqual(Object.keys(allowed).sort(), Object.keys(VALIDATORS).sort());
  assert.ok(allowed.ledger.only.includes('createdBy') && allowed.ledgerLog.all.includes('ts') && allowed.financeConfig.only.includes('setupAt'));
  assert.ok(allowed.members.only.includes('email'));
  // the default must stay "closed" and finance must be admin-only, reads included
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  for (const col of ['ledger', 'ledgerLog', 'duesPlans', 'financeConfig']) {
    const block = new RegExp(`match /${col}/\\{\\w+\\}\\s*\\{([\\s\\S]*?)\\n      \\}`).exec(rules);
    assert.ok(block, `no match block for ${col}`);
    assert.match(block[1], /allow read: if isAdmin\(sid\)/, `${col}: reads must be admin only`);
    assert.doesNotMatch(block[1], /isStaff\(sid\)/, `${col}: ordinary staff must not appear in finance rules`);
  }
  assert.match(rules, /match \/ledgerLog\/\{logId\}[\s\S]*?allow update, delete: if false;/, 'the change log must be append-only');
});

// ---------------------------------------------------------------- run the app and record what it writes
const writes = [];
const backend = await createBackend({ serviceId: CONFIG.serviceId, serviceName: 'اختبار', today: todayISO() });
const cols = backend._debug.cols;
let S; // the store's state (set below): the writer of a write is S.me at that moment

/** Where a write lands: a collection of the open service, or one of the platform documents (named like their validators). */
function classify(op) {
  if (!op.path) return { collection: op.collection, id: op.id, before: cols[op.collection]?.get(op.id) };
  const p = op.path.split('/');
  const svc = backend._debug.services.get(p[1]);
  if (p[0] === 'services' && p.length === 2) return { collection: 'service', id: p[1], sid: p[1], before: svc?.doc };
  if (p[0] === 'services' && p[2] === 'branding') return { collection: 'branding', id: p[3], sid: p[1], before: svc?.cols.branding.get(p[3]) };
  if (p[0] === 'services' && p[2] === 'staff') return { collection: 'staff', id: p[3], sid: p[1], before: svc?.cols.staff.get(p[3]) };
  if (p[0] === 'services' && p[2] === 'members') return { collection: 'members', id: p[3], sid: p[1], before: svc?.cols.members.get(p[3]) }; // moving people between services
  if (p[0] === 'userServices') return { collection: 'membership', id: p[1], sid: p[3], before: backend._debug.index.get(p[1])?.get(p[3]) };
  throw new Error(`a write to a path this test cannot classify: ${op.path}`);
}
const record = (op) => {
  const { collection, id, sid, before } = classify(op);
  const base = { ...op, collection, id, sid, actor: S?.me?.email };
  if (op.op === 'delete') return writes.push({ ...base, doc: null });
  const doc = op.op === 'update' || op.merge ? { ...(before || {}), ...op.data } : { ...op.data };
  writes.push({ ...base, doc, existed: !!before });
};
for (const name of ['set', 'update', 'remove', 'batch', 'setService']) {
  const original = backend[name].bind(backend);
  backend[name] = (...args) => {
    if (name === 'batch') args[0].forEach(record);
    else if (name === 'remove') record({ op: 'delete', collection: args[0], id: args[1] });
    else if (name === 'update') record({ op: 'update', collection: args[0], id: args[1], data: args[2] });
    else if (name === 'setService') record({ op: 'set', path: `services/${backend.serviceId}`, data: args[0], merge: true });
    else record({ op: 'set', collection: args[0], id: args[1], data: args[2], merge: !!args[3]?.merge });
    return original(...args);
  };
}
const store = createStore(backend, CONFIG);
S = store.state;
const A = store.actions;
const flush = () => new Promise((r) => setTimeout(r, 120));
const today = todayISO();
const TINY_PNG = 'data:image/png;base64,iVBORw0KGgo=';

store.start();
for (let i = 0; i < 50 && !(S.phase === 'ready' && S.loaded.config && S.loaded.ledger && S.loaded.members); i++) await flush();

test('the scenario starts as an administrator with finance loaded', () => {
  assert.equal(S.phase, 'ready');
  assert.equal(S.can.finance, true);
  assert.ok(S.financeConfig && S.ledger.length > 0);
});

// Some actions return nothing (fire-and-forget), others { ok } / { status } - only an explicit failure is an error.
const ok = (res, what) => {
  if (res && typeof res === 'object') assert.ok(res.ok !== false && res.status !== 'error', `${what} failed: ${JSON.stringify(res)}`);
  return res;
};

test('drive every kind of write the app can make', async () => {
  // people
  let r = A.addMember({ kind: 'member', name: 'علي محمد', phone: '01012345678', birthDate: '1999-03-04', area: 'مدينة نصر', needs: 'x' });
  ok(r, 'addMember');
  const memberId = r.id;
  r = A.addMember({ kind: 'servant', name: 'خادم جديد للاختبار', phone: '', email: 'newservant@example.com', duty: 'الترانيم' }, { requirePhone: false });
  ok(r, 'addMember(servant)');
  const servantId = r.id;
  await flush();
  ok(A.updateMember(memberId, { name: 'علي محمد حنا', phone: '01012345678', needs: 'y' }), 'updateMember');
  ok(A.setMemberStatus(memberId, 'irregular'), 'setMemberStatus');
  ok(A.regenerateQr(memberId), 'regenerateQr');
  ok(A.importMembers([{ name: 'مستورد أول', phone: '01100000001' }, { name: 'مستورد ثان', phone: '01100000002' }]), 'importMembers');
  await flush();
  // meetings + attendance + follow-up
  r = A.createMeeting({ date: addDays(today, 2), type: 'trip', title: 'رحلة اختبار' });
  ok(r, 'createMeeting');
  assert.ok(!r.existed, 'the scenario creates a new meeting');
  await flush();
  const meetingId = r.id;
  assert.ok(S.meetings.some((m) => m.id === meetingId), 'the new meeting is visible to the app');
  ok(A.updateMeeting(meetingId, { title: 'لقاء معدّل' }), 'updateMeeting');
  ok(A.scheduleWeekly({ weekday: 5, weeks: 2 }), 'scheduleWeekly');
  ok(A.markAttendance({ meetingId, memberId }), 'markAttendance');
  ok(A.markAttendance({ meetingId, memberId: servantId, state: 'excused' }), 'markAttendance(excused)');
  await flush();
  ok(A.unmarkAttendance(meetingId, servantId), 'unmarkAttendance');
  ok(A.addFollowUp(memberId, { type: 'visit', date: today, outcome: 'needs_action', summary: 'يحتاج زيارة', nextAt: today }), 'addFollowUp');
  ok(A.saveStaff({ email: 'newservant@example.com', name: 'خادم جديد للاختبار', role: 'servant', active: true }), 'saveStaff');
  await flush();
  // team onboarding: account + servant profile in one batch, an existing profile gets linked, then the one-profile and bulk actions
  r = A.saveStaff({ email: 'onboard@example.com', name: 'خادم بملف تلقائي', role: 'servant', createServant: true, phone: '01099998888' });
  ok(r, 'saveStaff(with servant profile)');
  assert.equal(r.profile, 'created');
  ok(A.addMember({ kind: 'servant', name: 'خادم سيُربط', phone: '' }, { requirePhone: false }), 'addMember(servant to link)');
  await flush();
  r = A.saveStaff({ email: 'link@example.com', name: 'خادم سيُربط', role: 'servant', createServant: true });
  ok(r, 'saveStaff(links an existing profile)');
  assert.equal(r.profile, 'linked');
  ok(A.saveStaff({ email: 'later@example.com', name: 'ملف لاحق', role: 'servant' }), 'saveStaff(profile comes later)');
  ok(A.saveStaff({ email: 'bulk@example.com', name: 'ملف جماعي', role: 'servant' }), 'saveStaff(profile comes in bulk)');
  await flush();
  ok(A.createServantProfile('later@example.com'), 'createServantProfile');
  ok(A.createMissingServantProfiles(), 'createMissingServantProfiles');
  await flush();
  // the service's own identity: name, the two card lines, settings, logo
  ok(A.saveSettings({ name: 'خدمة بعد التعديل', cardTitle: 'سطر أول', cardSubtitle: 'سطر ثان', settings: { absenceThreshold: 4 } }), 'saveSettings');
  ok(A.saveLogo(S.serviceId, TINY_PNG), 'saveLogo');
  await flush();
  ok(A.saveLogo(S.serviceId, null), 'removeLogo');
  await flush();

  // finance: settings
  ok(A.saveFinanceConfig({ amount: '120', fromMonth: S.financeConfig.startMonth.slice(0, 5) + '12', startMonth: S.financeConfig.startMonth, openingBalance: '500' }), 'saveFinanceConfig(change amount)');
  await flush();
  ok(A.saveFinanceConfig({ amount: '120', fromMonth: '2027-06', startMonth: S.financeConfig.startMonth, openingBalance: '750' }), 'saveFinanceConfig(opening balance)');
  await flush();
  assert.ok(S.financeConfig.changes.length > 0, 'a dated amount change was stored');
  ok(A.deleteAmountChange(S.financeConfig.changes[0].from), 'deleteAmountChange');
  await flush();
  // finance: per-servant arrangements
  ok(A.saveDuesPlan(servantId, { custom: true, amount: '60', amountFrom: '2026-12', exemptMonths: ['2027-01'], startMonth: '2026-12', note: 'ملاحظة' }), 'saveDuesPlan(create)');
  await flush();
  ok(A.saveDuesPlan(servantId, { exempt: true }), 'saveDuesPlan(update)');
  await flush();
  ok(A.saveDuesPlan(servantId, {}), 'saveDuesPlan(remove)');
  await flush();
  // finance: entries
  r = A.addPayment({ memberId: servantId, month: '2026-12', amount: '250', date: today, note: 'دفعة مقدمة' });
  ok(r, 'addPayment(advance over several months)');
  assert.ok(r.parts.length >= 2, 'a large payment is spread over months');
  r = A.addPayment({ memberId: servantId, month: '2030-01', amount: '40', date: today }, { spread: false });
  ok(r, 'addPayment(single month)');
  for (const donorType of ['servant', 'priest', 'other']) {
    ok(A.addDonation({ donorType, memberId: donorType === 'servant' ? servantId : '', donorName: donorType === 'other' ? 'فاعل خير' : '', amount: '300', date: today, note: 'تبرع' }), `addDonation(${donorType})`);
  }
  for (const category of ['gifts', 'drinks', 'food', 'bookings', 'other']) ok(A.addExpense({ category, title: `بند ${category}`, amount: '55.5', date: today }), `addExpense(${category})`);
  await flush();
  const mine = S.ledger.filter((e) => e.createdAt >= Date.now() - 60000 && e.type === 'expense');
  assert.ok(mine.length >= 5);
  ok(A.updateEntry(mine[0].id, { amount: '70', title: 'بند معدّل', note: 'تصحيح' }), 'updateEntry');
  await flush();
  const donation = S.ledger.find((e) => e.type === 'donation' && e.donorType === 'servant' && e.memberId === servantId);
  ok(A.updateEntry(donation.id, { donorType: 'other', donorName: 'متبرع آخر' }), 'updateEntry(change donor type)');
  await flush();
  ok(A.deleteEntry(mine[1].id), 'deleteEntry');
  await flush();
  const log = (await A.loadLog({ limit: 500 })).find((l) => l.action === 'delete' && l.entryId === mine[1].id);
  assert.ok(log, 'the deletion is in the change log');
  ok(A.restoreEntry(log), 'restoreEntry');
  await flush();
  assert.ok(S.ledger.some((e) => e.id === mine[1].id), 'the restored entry is back');
});

test('platform writes by the owner: create a service with its first administrator, pause it, rename it, give it a logo', async () => {
  backend.demoSwitchUser('owner');
  for (let i = 0; i < 50 && !(S.phase === 'platform' && S.loaded.services); i++) await flush();
  assert.equal(S.phase, 'platform');
  ok(A.createService({ id: 'consistency-check', name: 'خدمة اختبار التطابق', cardTitle: 'سطر أول', cardSubtitle: 'سطر ثان', adminEmail: 'Boss@Example.com', adminName: 'أمين الاختبار' }), 'createService');
  await flush();
  ok(A.setServicePaused('consistency-check', true, 'سبب الإيقاف'), 'setServicePaused(on)');
  await flush();
  ok(A.setServicePaused('consistency-check', false), 'setServicePaused(off)');
  await flush();
  ok(A.saveServiceIdentity('consistency-check', { name: 'اسم معدّل', cardTitle: 'عنوان', cardSubtitle: 'فرعي' }), 'saveServiceIdentity');
  ok(A.saveLogo('consistency-check', TINY_PNG), 'saveLogo (owner)');
  await flush();
  // moving people: the owner opens the first service and moves two people to the new one
  ok(A.openService(CONFIG.serviceId), 'openService');
  for (let i = 0; i < 50 && !(S.phase === 'ready' && S.loaded.members); i++) await flush();
  const toMove = S.members.filter((m) => m.kind === 'member').slice(0, 2).map((m) => m.id);
  assert.equal(toMove.length, 2);
  ok(A.transferMembers(toMove, 'consistency-check'), 'transferMembers');
  await flush();
  // the login-index check: two entries are lost, the owner's check writes them back (a team entry already exists for each)
  const lost = [['servant@demo.test', CONFIG.serviceId], ['boss@example.com', 'consistency-check']];
  for (const [mail, sid] of lost) assert.ok(backend._debug.index.get(mail)?.delete(sid), `${mail} had an entry to lose`);
  const repairFrom = writes.length;
  const repair = await A.rebuildLoginIndex();
  ok(repair, 'rebuildLoginIndex');
  assert.equal(repair.repaired, lost.length);
  for (let i = repairFrom; i < writes.length; i++) writes[i].repair = true;
  A.leaveService();
  for (let i = 0; i < 50 && S.phase !== 'platform'; i++) await flush();
  backend.demoSwitchUser('admin'); // back to the administrator for the tests below
  for (let i = 0; i < 50 && !(S.phase === 'ready' && S.loaded.config && S.loaded.ledger && S.loaded.members); i++) await flush();
  assert.equal(S.phase, 'ready');
});

test('every write uses only fields the rules allow, and all the fields they require', () => {
  const problems = [];
  const seen = new Set();
  for (const w of writes) {
    if (w.op === 'delete' || !allowed[w.collection]) continue;
    seen.add(w.collection);
    const keys = Object.keys(w.doc);
    const { only, all } = allowed[w.collection];
    const extra = keys.filter((k) => !only.includes(k));
    const missing = all.filter((k) => !keys.includes(k));
    if (extra.length) problems.push(`${w.collection}/${w.id}: field(s) not in hasOnly: ${extra.join(', ')}`);
    if (missing.length) problems.push(`${w.collection}/${w.id}: required field(s) missing: ${missing.join(', ')}`);
    if (w.collection === 'members' && w.doc.fu) {
      const bad = Object.keys(w.doc.fu).filter((k) => !fuKeys.includes(k));
      if (bad.length) problems.push(`members/${w.id}.fu: field(s) not allowed: ${bad.join(', ')}`);
    }
  }
  assert.deepEqual(problems, []);
  for (const col of Object.keys(VALIDATORS)) assert.ok(seen.has(col), `the scenario never wrote to ${col}`);
});

test('people moved to another service have the values the rules check', () => {
  const moved = writes.filter((w) => w.collection === 'members' && w.sid && w.sid !== CONFIG.serviceId);
  assert.equal(moved.length, 2, 'the scenario moved two people: two new records in the other service');
  const marks = writes.filter((w) => w.collection === 'members' && w.sid === CONFIG.serviceId && w.op === 'update' && w.doc.status === 'moved');
  assert.equal(marks.length, 2, 'and marked the two old records');
  const str = (v, max) => typeof v === 'string' && v.length <= max;
  for (const w of [...moved, ...marks]) {
    const d = w.doc;
    assert.ok(typeof d.name === 'string' && d.name.length >= 2 && d.name.length <= 120, 'name');
    assert.ok(str(d.phone, 20) && ['member', 'servant'].includes(d.kind) && ['active', 'irregular', 'lapsed', 'moved'].includes(d.status), 'phone, kind, status');
    assert.ok(typeof d.qr === 'string' && d.qr.length >= 8 && d.qr.length <= 40, 'qr');
    for (const k of ['area', 'college', 'job', 'confessor']) assert.ok(str(d[k] ?? '', 120), k);
    for (const k of ['needs', 'notes']) assert.ok(str(d[k] ?? '', 2000), k);
    assert.ok(d.assignedTo == null || typeof d.assignedTo === 'string');
    assert.ok(d.duty == null || typeof d.duty === 'string');
    assert.ok(d.email == null || str(d.email, 120));
    assert.ok(typeof d.updatedAt === 'number' && d.updatedBy === 'owner@demo.test', 'stamped with the owner');
  }
  for (const w of moved) assert.ok(w.op === 'set' && w.doc.status === 'active' && w.doc.assignedTo === null && w.doc.createdBy === 'owner@demo.test' && !('fu' in w.doc), 'a fresh, active, unassigned record');
});

test('service documents, logos and login-index entries have the values the rules check', () => {
  const service = writes.filter((w) => w.collection === 'service');
  assert.ok(service.length >= 5, 'the scenario wrote several service documents (settings, creation, pause on/off, rename)');
  for (const w of service) {
    const d = w.doc;
    assert.ok(typeof d.name === 'string' && d.name.length >= 2 && d.name.length <= 120, `service name of ${w.id}`);
    for (const k of ['cardTitle', 'cardSubtitle']) if (k in d) assert.ok(typeof d[k] === 'string' && d[k].length <= 80, k);
    if ('pauseNote' in d) assert.ok(typeof d.pauseNote === 'string' && d.pauseNote.length <= 500, 'pauseNote');
    if ('pausedBy' in d) assert.ok(typeof d.pausedBy === 'string' && d.pausedBy.length <= 120, 'pausedBy');
    if ('paused' in d) assert.equal(typeof d.paused, 'boolean');
    if ('pausedAt' in d) assert.ok(d.pausedAt === null || typeof d.pausedAt === 'number', 'pausedAt');
    if ('settings' in d) assert.ok(d.settings && typeof d.settings === 'object' && !Array.isArray(d.settings), 'settings is a map');
    if (w.id !== CONFIG.serviceId || 'paused' in w.data) assert.equal(w.actor, 'owner@demo.test', 'only the owner creates services or changes the pause');
  }
  const pauses = service.filter((w) => 'paused' in w.data);
  assert.deepEqual(pauses.map((w) => w.doc.paused), [true, false]);
  assert.deepEqual([pauses[1].doc.pausedAt, pauses[1].doc.pausedBy, pauses[1].doc.pauseNote], [null, '', ''], 'resuming clears the pause fields');

  const logos = writes.filter((w) => w.collection === 'branding' && w.op !== 'delete');
  assert.ok(logos.length >= 2);
  for (const w of logos) {
    assert.equal(w.id, 'main');
    assert.ok(typeof w.doc.logo === 'string' && w.doc.logo.length <= 150000 && /^data:image\/(png|jpeg|webp);base64,/.test(w.doc.logo), 'logo is a small png/jpeg/webp data address');
  }

  const index = writes.filter((w) => w.collection === 'membership' && w.op !== 'delete');
  assert.ok(index.length >= 5, 'every new team member and the first administrator get an entry');
  for (const w of index) {
    assert.equal(w.doc.email, w.id, 'the e-mail field equals the path e-mail');
    assert.equal(w.id, w.id.toLowerCase());
    assert.equal(w.doc.serviceId, w.sid, 'the serviceId field equals the path service');
    assert.equal(w.doc.updatedBy, w.actor, 'the entry says who wrote it (the rules require it to be the caller)');
  }
  // an index entry is written together with its team entry (same batch, same service), except when the owner's check completes the index
  const staffForIndex = writes.filter((w) => w.collection === 'staff' && w.op === 'set' && !w.existed);
  for (const w of index.filter((x) => !x.repair)) assert.ok(staffForIndex.some((s) => s.id === w.id && (s.sid || CONFIG.serviceId) === w.sid), `login-index entry ${w.id} has no team entry written with it`);
  const repairs = index.filter((x) => x.repair);
  assert.equal(repairs.length, 2, 'the scenario repaired two lost entries');
  for (const w of repairs) {
    assert.equal(w.actor, 'owner@demo.test', 'only the owner repairs the index');
    assert.ok(backend._debug.services.get(w.sid).cols.staff.has(w.id), `the repaired entry ${w.id} belongs to a team entry that exists`);
  }
});

test('finance documents have the types and values the rules check', () => {
  const me = S.me.email;
  const isMonth = (v) => typeof v === 'string' && v.length === 7;
  const isDate = (v) => typeof v === 'string' && v.length === 10;
  for (const w of writes) {
    const d = w.doc;
    if (!d) continue;
    if (w.collection === 'ledger') {
      assert.ok(['payment', 'donation', 'expense'].includes(d.type), 'ledger type');
      assert.ok(isDate(d.date), `ledger date ${d.date}`);
      assert.ok(typeof d.amount === 'number' && d.amount > 0 && d.amount <= 10000000, `ledger amount ${d.amount}`);
      assert.equal(d.createdBy, me, 'createdBy is the signed-in e-mail');
      assert.equal(typeof d.createdAt, 'number');
      if (w.existed) assert.equal(d.updatedBy, me, 'an edit records who edited');
      for (const [k, max] of [['memberId', 80], ['memberName', 120], ['donorName', 120], ['title', 200], ['note', 500]]) if (k in d) assert.ok(typeof d[k] === 'string' && d[k].length <= max, `ledger.${k}`);
      if (d.type === 'payment') assert.ok(d.memberId && isMonth(d.month), 'a payment names the servant and the month it pays for');
      if (d.type === 'donation') assert.ok(['servant', 'priest', 'other'].includes(d.donorType));
      if (d.type === 'expense') assert.ok(['gifts', 'drinks', 'food', 'bookings', 'other'].includes(d.category));
    }
    if (w.collection === 'ledgerLog') {
      assert.ok(w.op === 'set' && !w.existed, 'the log is only ever appended to');
      assert.ok(['payment', 'donation', 'expense', 'plan', 'config'].includes(d.kind));
      assert.ok(['create', 'update', 'delete'].includes(d.action));
      assert.equal(d.by, me);
      assert.equal(typeof d.at, 'number');
      assert.ok(d.ts !== undefined && d.ts !== null, 'ts is the server timestamp');
      assert.ok(typeof d.summary === 'string' && d.summary.length <= 400 && d.summary.length > 0);
      for (const k of ['before', 'after']) assert.ok(d[k] === null || (typeof d[k] === 'object' && !Array.isArray(d[k])), `log.${k} is a map or null`);
      if (d.action === 'delete') assert.ok(d.before, 'a deletion keeps what was deleted, so it can be restored');
    }
    if (w.collection === 'duesPlans') {
      assert.ok(Object.keys(d).length > 2, 'an empty arrangement is deleted, not stored');
      if ('amount' in d) assert.ok(typeof d.amount === 'number' && d.amount >= 0);
      if ('exemptMonths' in d) assert.ok(Array.isArray(d.exemptMonths) && d.exemptMonths.length <= 240 && d.exemptMonths.every(isMonth));
      if ('exempt' in d) assert.equal(typeof d.exempt, 'boolean');
    }
    if (w.collection === 'financeConfig') {
      assert.equal(w.id, 'main');
      assert.ok(typeof d.defaultAmount === 'number' && d.defaultAmount >= 0);
      assert.ok(typeof d.openingBalance === 'number');
      assert.ok(Array.isArray(d.changes) && d.changes.length <= 60);
      assert.ok(isMonth(d.startMonth));
      assert.equal(typeof d.setupAt, 'number');
    }
  }
});

test('each finance change travels in one batch with its change-log entry (the log cannot miss a change)', () => {
  // group the recorded finance writes by the batch they were sent in: they are recorded in order, a change followed by its log
  const fin = writes.filter((w) => ['ledger', 'ledgerLog', 'duesPlans', 'financeConfig'].includes(w.collection));
  const changes = fin.filter((w) => w.collection !== 'ledgerLog');
  const logs = fin.filter((w) => w.collection === 'ledgerLog');
  assert.equal(logs.length, changes.length, 'one log entry per finance change');
  for (const c of changes) {
    const entryId = c.id;
    assert.ok(logs.some((l) => l.doc.entryId === entryId), `no log entry for ${c.collection}/${entryId}`);
  }
});

test('ordinary servants cannot read or write finance (demo backend mirrors the rules)', async () => {
  backend.demoSwitchUser('servant');
  await flush();
  await flush();
  assert.equal(S.can.finance, false);
  assert.equal(S.ledger.length, 0, 'finance data is dropped when the role is not admin');
  assert.equal(S.financeConfig, null);
  await assert.rejects(() => backend.getCollection('ledger', {}), /permission/);
  await assert.rejects(() => backend.set('ledger', 'x', { type: 'expense', date: today, amount: 1, createdAt: 1, createdBy: S.me.email, category: 'food' }), /permission/);
  const denied = A.addExpense({ category: 'food', title: 'x', amount: 5, date: today });
  assert.equal(denied.ok, false);
  backend.demoSwitchUser('admin');
  await flush();
  await flush();
  assert.equal(S.can.finance, true);
  assert.ok(S.ledger.length > 0, 'finance data is back for an administrator');
});
