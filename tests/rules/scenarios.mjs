// The isolation matrix of the security rules, written ONCE as plain data: who may do what, in which service.
// Two runners use it, so the same questions are asked twice:
//   tests/rules-sim.test.js          runs it through tests/helpers/rules-sim.mjs, an interpreter of the real firestore.rules
//                                    (works anywhere, needs no network, but it is NOT the real Firebase engine);
//   tests/rules/emulator.test.mjs    runs it against the real Firestore emulator on YOUR computer (npm run test:rules).
//
// Markers inside data (turned into real values by each runner):
//   { $serverTimestamp: true }  the server time of the request (what `request.time` is);
//   { $timestamp: ms }          a fixed time (a forged one: it must be refused where the rules want the server time).
//
// Cast: three services (svc-a, svc-b and svc-p which is PAUSED), an admin and a servant in each, an owner,
// a stranger (signed in, in nobody's team), a suspended servant of svc-a, and an unverified e-mail.

export const TS = { $serverTimestamp: true };

export const email = (role, x) => `${role}.${x}@example.com`;
export const USERS = {
  owner: 'owner@example.com',
  adminA: email('admin', 'a'),
  servantA: email('servant', 'a'),
  disabledA: 'disabled.a@example.com',
  adminB: email('admin', 'b'),
  servantB: email('servant', 'b'),
  adminP: email('admin', 'p'),
  servantP: email('servant', 'p'),
  stranger: 'stranger@example.com',
};
export const SERVICES = { 'svc-a': 'a', 'svc-b': 'b', 'svc-p': 'p' };

/** `as` of a scenario -> { email, verified } (null = signed out; 'unverified' = admin A's address, not verified by Google). */
export function authOf(as) {
  if (as === null || as === undefined) return null;
  if (as === 'unverified') return { email: USERS.adminA, verified: false };
  if (!USERS[as]) throw new Error(`unknown actor ${as}`);
  return { email: USERS[as], verified: true };
}

// ---------------------------------------------------------------- documents
const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const staffDoc = (mail, role = 'servant', active = true) => ({ email: mail, name: 'Test Person', role, active });
const memberDoc = (by, extra = {}) => ({ kind: 'member', name: 'Mina Samir', phone: '01012345678', status: 'active', qr: 'qrtoken12345', createdAt: 1, createdBy: by, updatedAt: 1, updatedBy: by, ...extra });
const meetingDoc = { date: '2026-12-04', type: 'regular', title: '', audience: 'all', countsForAbsence: true, status: 'open', createdAt: 1, createdBy: 'seed@example.com' };
const attendanceDoc = (by, memberId = 'm1') => ({ meetingId: '2026-12-04_regular', memberId, date: '2026-12-04', state: 'present', method: 'qr', by, byName: 'Test Person', at: 1, ts: TS });
const followupDoc = (by) => ({ memberId: 'm1', memberName: 'Mina Samir', type: 'call', date: '2026-12-04', outcome: 'reached', summary: 'Called him', by, byName: 'Test Person', at: 1, ts: TS });
const ledgerDoc = (by, extra = {}) => ({ type: 'expense', category: 'food', title: 'Snacks', date: '2026-12-04', amount: 50, createdAt: 1, createdBy: by, ...extra });
const logDoc = (by, extra = {}) => ({ entryId: 'l1', kind: 'expense', action: 'create', summary: 'created', before: null, after: { amount: 50 }, by, byName: 'Test Person', at: 1, ts: TS, ...extra });
const planDoc = (by, extra = {}) => ({ amount: 50, amountFrom: '2026-12', updatedAt: 1, updatedBy: by, ...extra });
const configDoc = (by, extra = {}) => ({ defaultAmount: 100, changes: [], startMonth: '2026-12', openingBalance: 0, setupAt: 1, updatedAt: 1, updatedBy: by, ...extra });
const indexDoc = (mail, sid, by, extra = {}) => ({ email: mail, serviceId: sid, updatedAt: 1, updatedBy: by, ...extra });
const serviceDoc = (by, extra = {}) => ({ name: 'New Service', cardTitle: 'Title', cardSubtitle: 'Subtitle', paused: false, createdAt: 1, createdBy: by, updatedAt: 1, updatedBy: by, ...extra });
const fuDoc = { lastDate: '2026-12-04', lastBy: 'Test Person', lastOutcome: 'reached', lastType: 'call', needsAction: false };

// ---------------------------------------------------------------- the database the scenarios start from
export const SEED = {};
const put = (path, data) => {
  SEED[path] = data;
};
put(`owners/${USERS.owner}`, { note: 'platform owner' });
for (const [sid, x] of Object.entries(SERVICES)) {
  const admin = email('admin', x);
  const servant = email('servant', x);
  put(`services/${sid}`, { name: `Service ${x.toUpperCase()}`, ...(sid === 'svc-p' ? { paused: true, pauseNote: 'under maintenance' } : {}) });
  put(`services/${sid}/staff/${admin}`, staffDoc(admin, 'admin'));
  put(`services/${sid}/staff/${servant}`, staffDoc(servant));
  put(`services/${sid}/staff/${email('third', x)}`, staffDoc(email('third', x))); // somebody who is neither the admin nor the servant of the cast
  put(`services/${sid}/members/m1`, memberDoc(admin));
  put(`services/${sid}/meetings/2026-12-04_regular`, meetingDoc);
  put(`services/${sid}/attendance/2026-12-04_regular__m1`, attendanceDoc(servant));
  put(`services/${sid}/followups/f1`, followupDoc(servant));
  put(`services/${sid}/ledger/l1`, ledgerDoc(admin));
  put(`services/${sid}/ledgerLog/g1`, logDoc(admin));
  put(`services/${sid}/duesPlans/m1`, planDoc(admin));
  put(`services/${sid}/financeConfig/main`, configDoc(admin));
  put(`services/${sid}/branding/main`, { logo: TINY_PNG });
  put(`userServices/${admin}/services/${sid}`, indexDoc(admin, sid, USERS.owner));
  put(`userServices/${servant}/services/${sid}`, indexDoc(servant, sid, admin));
}
put(`services/svc-a/staff/${USERS.disabledA}`, staffDoc(USERS.disabledA, 'servant', false));

// ---------------------------------------------------------------- scenarios
export const SCENARIOS = [];
const add = (group, name, as, method, path, expect, extra = {}) => SCENARIOS.push({ group, name, as, method, path, expect, ...extra });

// ----- 1. the sweep: every collection x every method x every kind of person, in a service that is theirs, foreign, or paused.
// who: 'staff' (any team member), 'admin' (admins only) or 'none' (nobody, not even the owner).
// `id` / `data` / `patch` may depend on the service letter x and on who acts (by).
const SWEEP = {
  staff: [
    { m: 'list', who: 'staff' },
    { m: 'get', id: (x) => email('third', x), who: 'staff' }, // somebody else's entry (reading your OWN entry is always allowed)
    { m: 'create', id: 'new.person@example.com', data: () => staffDoc('new.person@example.com'), who: 'admin' },
    { m: 'update', id: (x) => email('servant', x), patch: () => ({ name: 'Renamed Person' }), who: 'admin' },
    { m: 'delete', id: (x) => email('servant', x), who: 'admin' },
  ],
  members: [
    { m: 'list', who: 'staff' },
    { m: 'get', id: 'm1', who: 'staff' },
    { m: 'create', id: 'm2', data: (by) => memberDoc(by, { qr: 'qrtoken67890' }), who: 'staff' }, // a servant may add a plain active member
    { m: 'update', id: 'm1', patch: (by) => ({ name: 'Renamed Member', updatedBy: by }), who: 'admin' },
    { m: 'update', id: 'm1', patch: () => ({ fu: fuDoc }), who: 'staff', name: 'update the follow-up summary' },
    { m: 'delete', id: 'm1', who: 'admin' },
  ],
  meetings: [
    { m: 'list', who: 'staff' },
    { m: 'get', id: '2026-12-04_regular', who: 'staff' },
    { m: 'create', id: '2026-12-05_regular', data: () => ({ ...meetingDoc, date: '2026-12-05' }), who: 'admin' },
    { m: 'update', id: '2026-12-04_regular', patch: () => ({ title: 'Edited' }), who: 'admin' },
    { m: 'delete', id: '2026-12-04_regular', who: 'none' },
  ],
  attendance: [
    { m: 'list', who: 'staff' },
    { m: 'get', id: '2026-12-04_regular__m1', who: 'staff' },
    { m: 'create', id: '2026-12-04_regular__m2', data: (by) => attendanceDoc(by, 'm2'), who: 'staff' },
    { m: 'update', id: '2026-12-04_regular__m1', patch: (by) => ({ state: 'excused', by, ts: TS }), who: 'staff' }, // re-marking stamps the NEW writer
    { m: 'delete', id: '2026-12-04_regular__m1', who: 'staff' }, // the servant of the seed record owns it
  ],
  followups: [
    { m: 'list', who: 'staff' },
    { m: 'get', id: 'f1', who: 'staff' },
    { m: 'create', id: 'f2', data: (by) => followupDoc(by), who: 'staff' },
    { m: 'update', id: 'f1', patch: () => ({ summary: 'Edited' }), who: 'none' },
    { m: 'delete', id: 'f1', who: 'admin' },
  ],
  ledger: [
    { m: 'list', who: 'admin' },
    { m: 'get', id: 'l1', who: 'admin' },
    { m: 'create', id: 'l2', data: (by) => ledgerDoc(by), who: 'admin' },
    { m: 'update', id: 'l1', patch: (by) => ({ amount: 60, updatedBy: by }), who: 'admin' },
    { m: 'delete', id: 'l1', who: 'admin' },
  ],
  ledgerLog: [
    { m: 'list', who: 'admin' },
    { m: 'get', id: 'g1', who: 'admin' },
    { m: 'create', id: 'g2', data: (by) => logDoc(by), who: 'admin' },
    { m: 'update', id: 'g1', patch: () => ({ summary: 'Edited' }), who: 'none' },
    { m: 'delete', id: 'g1', who: 'none' },
  ],
  duesPlans: [
    { m: 'list', who: 'admin' },
    { m: 'get', id: 'm1', who: 'admin' },
    { m: 'create', id: 'm2', data: (by) => planDoc(by), who: 'admin' },
    { m: 'update', id: 'm1', patch: (by) => ({ amount: 60, updatedBy: by }), who: 'admin' },
    { m: 'delete', id: 'm1', who: 'admin' },
  ],
  financeConfig: [
    { m: 'get', id: 'main', who: 'admin' },
    { m: 'update', id: 'main', patch: (by) => ({ defaultAmount: 150, updatedBy: by }), who: 'admin' },
    { m: 'delete', id: 'main', who: 'none' },
  ],
};
export const SWEPT_COLLECTIONS = Object.keys(SWEEP);

const isWrite = (m) => ['create', 'update', 'delete'].includes(m);
for (const [col, ops] of Object.entries(SWEEP)) {
  for (const op of ops) {
    const label = op.name || op.m;
    const build = (sid, x, who) => {
      const id = typeof op.id === 'function' ? op.id(x) : op.id;
      const path = op.m === 'list' ? `services/${sid}/${col}` : `services/${sid}/${col}/${id}`;
      const by = USERS[who];
      const extra = {};
      if (op.data) extra.data = op.data(by, x);
      if (op.patch) extra.patch = op.patch(by, x);
      return { path, extra };
    };
    const run = (sid, who, expect, why) => {
      const x = SERVICES[sid];
      const { path, extra } = build(sid, x, who);
      add(`sweep ${col}/${label}`, `${who} ${label} ${col} of ${sid}: ${why}`, who, op.m, path, expect, extra);
    };
    const may = (role) => (op.who === 'staff' ? role === 'admin' || role === 'servant' : op.who === 'admin' ? role === 'admin' : false);
    // the service of the actor (open): the answer follows the role
    run('svc-a', 'adminA', may('admin'), 'own admin');
    run('svc-a', 'servantA', may('servant'), 'own servant');
    run('svc-b', 'adminB', may('admin'), 'own admin');
    run('svc-b', 'servantB', may('servant'), 'own servant');
    // somebody else's service: never
    run('svc-b', 'adminA', false, 'ADMIN OF ANOTHER SERVICE');
    run('svc-b', 'servantA', false, 'servant of another service');
    run('svc-a', 'adminB', false, 'ADMIN OF ANOTHER SERVICE');
    run('svc-a', 'servantB', false, 'servant of another service');
    run('svc-a', 'stranger', false, 'a stranger');
    run('svc-a', 'disabledA', false, 'a suspended servant');
    // the paused service: its own team is shut out
    run('svc-p', 'adminP', false, 'own admin while PAUSED');
    run('svc-p', 'servantP', false, 'own servant while PAUSED');
    // the owner goes everywhere (validators still apply to what he writes)
    for (const sid of Object.keys(SERVICES)) run(sid, 'owner', op.who !== 'none', 'the owner');
    void isWrite;
  }
}

// ----- 2. the people and the doors
const A = 'svc-a';
const B = 'svc-b';
const P = 'svc-p';
const g = 'doors';
add(g, 'signed-out cannot read a service', null, 'get', `services/${A}`, false);
add(g, 'signed-out cannot read members', null, 'get', `services/${A}/members/m1`, false);
add(g, 'signed-out cannot read the owners', null, 'get', `owners/${USERS.owner}`, false);
add(g, 'signed-out cannot write', null, 'create', `services/${A}/members/m2`, false, { data: memberDoc('x@example.com') });
add(g, 'an unverified e-mail is not staff', 'unverified', 'get', `services/${A}/members/m1`, false);
add(g, 'an unverified e-mail cannot even read its own entry', 'unverified', 'get', `services/${A}/staff/${USERS.adminA}`, false);
add(g, 'a stranger CAN ask for their own team entry (that is how the app learns they are not listed)', 'stranger', 'get', `services/${A}/staff/${USERS.stranger}`, true);
add(g, 'a stranger cannot read another person’s team entry', 'stranger', 'get', `services/${A}/staff/${USERS.adminA}`, false);
add(g, 'a paused service’s servant can still read their OWN team entry (it only holds their own role)', 'servantP', 'get', `services/${P}/staff/${USERS.servantP}`, true);
add(g, 'a paused service’s servant cannot read the rest of the team', 'servantP', 'get', `services/${P}/staff/${USERS.adminP}`, false);
add(g, 'a stranger cannot make themselves admin', 'stranger', 'create', `services/${A}/staff/${USERS.stranger}`, false, { data: staffDoc(USERS.stranger, 'admin') });
add(g, 'a servant cannot promote themselves', 'servantA', 'update', `services/${A}/staff/${USERS.servantA}`, false, { patch: { role: 'admin' } });
add(g, 'an admin cannot demote themselves (nobody locks themselves out)', 'adminA', 'update', `services/${A}/staff/${USERS.adminA}`, false, { patch: { role: 'servant' } });
add(g, 'an admin cannot suspend themselves', 'adminA', 'update', `services/${A}/staff/${USERS.adminA}`, false, { patch: { active: false } });
add(g, 'an admin can rename themselves', 'adminA', 'update', `services/${A}/staff/${USERS.adminA}`, true, { patch: { name: 'New Name' } });
add(g, 'an admin cannot delete their own entry', 'adminA', 'delete', `services/${A}/staff/${USERS.adminA}`, false);
add(g, 'an admin cannot create a team entry with another role name', 'adminA', 'create', `services/${A}/staff/new.person@example.com`, false, { data: staffDoc('new.person@example.com', 'owner') });
add(g, 'a team entry id must be the e-mail', 'adminA', 'create', `services/${A}/staff/new.person@example.com`, false, { data: staffDoc('other@example.com') });
add(g, 'a servant cannot add a servant-kind person', 'servantA', 'create', `services/${A}/members/m2`, false, { data: memberDoc(USERS.servantA, { kind: 'servant' }) });
add(g, 'a servant cannot add a member who is not "active"', 'servantA', 'create', `services/${A}/members/m2`, false, { data: memberDoc(USERS.servantA, { status: 'lapsed' }) });
add(g, 'a servant cannot add a member assigned to somebody', 'servantA', 'create', `services/${A}/members/m2`, false, { data: memberDoc(USERS.servantA, { assignedTo: USERS.adminA }) });
add(g, 'a servant cannot add a member in the name of somebody else', 'servantA', 'create', `services/${A}/members/m2`, false, { data: memberDoc(USERS.adminA) });
add(g, 'attendance cannot be marked in the name of another servant', 'servantA', 'create', `services/${A}/attendance/2026-12-04_regular__m2`, false, { data: attendanceDoc(USERS.adminA, 'm2') });
add(g, 'attendance needs the server time', 'servantA', 'create', `services/${A}/attendance/2026-12-04_regular__m2`, false, { data: { ...attendanceDoc(USERS.servantA, 'm2'), ts: { $timestamp: 5 } } });
add(g, 're-marking attendance must stamp a fresh server time (the old stamp is not the time of this request)', 'servantA', 'update', `services/${A}/attendance/2026-12-04_regular__m1`, false, { patch: { state: 'excused' } });
add(g, 'the attendance id must match meeting and member', 'servantA', 'create', `services/${A}/attendance/wrong-id`, false, { data: attendanceDoc(USERS.servantA, 'm2') });
add(g, 'a follow-up cannot be written in the name of another servant', 'servantA', 'create', `services/${A}/followups/f2`, false, { data: followupDoc(USERS.adminA) });

// ----- 3. validators still bind everybody, the owner included
const v = 'validators';
add(v, 'a member name needs two letters', 'adminA', 'create', `services/${A}/members/m2`, false, { data: memberDoc(USERS.adminA, { name: 'x' }) });
add(v, 'a member cannot carry an unknown field', 'adminA', 'create', `services/${A}/members/m2`, false, { data: memberDoc(USERS.adminA, { evil: true }) });
add(v, 'a member status must be a known one', 'adminA', 'create', `services/${A}/members/m2`, false, { data: memberDoc(USERS.adminA, { status: 'weird' }) });
add(v, 'the OWNER cannot write an invalid member either', 'owner', 'create', `services/${B}/members/m2`, false, { data: memberDoc(USERS.owner, { name: 'x' }) });
add(v, 'the OWNER cannot write an unknown field into a team entry', 'owner', 'create', `services/${B}/staff/new.person@example.com`, false, { data: { ...staffDoc('new.person@example.com'), evil: 1 } });
add(v, 'a ledger amount must be positive', 'adminA', 'create', `services/${A}/ledger/l2`, false, { data: ledgerDoc(USERS.adminA, { amount: -5 }) });
add(v, 'a ledger amount has a ceiling', 'adminA', 'create', `services/${A}/ledger/l2`, false, { data: ledgerDoc(USERS.adminA, { amount: 10000001 }) });
add(v, 'a ledger entry cannot be written in the name of another admin', 'adminA', 'create', `services/${A}/ledger/l2`, false, { data: ledgerDoc('somebody.else@example.com') });
add(v, 'a ledger entry cannot change its type', 'adminA', 'update', `services/${A}/ledger/l1`, false, { patch: { type: 'donation', donorType: 'other', updatedBy: USERS.adminA } });
add(v, 'a ledger edit must name the editor', 'adminA', 'update', `services/${A}/ledger/l1`, false, { patch: { amount: 60, updatedBy: 'somebody.else@example.com' } });
add(v, 'a change-log entry cannot name somebody else', 'adminA', 'create', `services/${A}/ledgerLog/g2`, false, { data: logDoc('somebody.else@example.com') });
add(v, 'a change-log entry needs the server time', 'adminA', 'create', `services/${A}/ledgerLog/g2`, false, { data: logDoc(USERS.adminA, { ts: { $timestamp: 5 } }) });
add(v, 'finance settings live in the document called main only', 'adminA', 'create', `services/${A}/financeConfig/other`, false, { data: configDoc(USERS.adminA) });
add(v, 'a dues plan cannot have a negative amount', 'adminA', 'create', `services/${A}/duesPlans/m2`, false, { data: planDoc(USERS.adminA, { amount: -1 }) });
add(v, 'a meeting id must be its date and type', 'adminA', 'create', `services/${A}/meetings/wrong-id`, false, { data: { ...meetingDoc, date: '2026-12-05' } });

// ----- 4. the service document: create, update, pause, read, list, delete
const s = 'service document';
const longText = (n) => 'x'.repeat(n);
add(s, 'the owner creates a service', 'owner', 'create', 'services/svc-c', true, { data: serviceDoc(USERS.owner) });
add(s, 'the owner creates a service with a short id', 'owner', 'create', 'services/ab', true, { data: serviceDoc(USERS.owner) });
add(s, 'the owner cannot create a service with a one-letter id', 'owner', 'create', 'services/a', false, { data: serviceDoc(USERS.owner) });
add(s, 'the owner cannot create a service with capital letters in its id', 'owner', 'create', 'services/SvcC', false, { data: serviceDoc(USERS.owner) });
add(s, 'the owner cannot create a service with a space in its id', 'owner', 'create', 'services/svc c', false, { data: serviceDoc(USERS.owner) });
add(s, 'a service cannot hold an unknown field', 'owner', 'create', 'services/svc-c', false, { data: serviceDoc(USERS.owner, { evil: true }) });
add(s, 'a service needs a name', 'owner', 'create', 'services/svc-c', false, { data: serviceDoc(USERS.owner, { name: 'x' }) });
add(s, 'a card title has a ceiling', 'owner', 'create', 'services/svc-c', false, { data: serviceDoc(USERS.owner, { cardTitle: longText(81) }) });
add(s, '"paused" must be true or false', 'owner', 'create', 'services/svc-c', false, { data: serviceDoc(USERS.owner, { paused: 'yes' }) });
add(s, 'an admin cannot create a service', 'adminA', 'create', 'services/svc-c', false, { data: serviceDoc(USERS.adminA) });
add(s, 'a stranger cannot create a service', 'stranger', 'create', 'services/svc-c', false, { data: serviceDoc(USERS.stranger) });
add(s, 'an admin renames their service', 'adminA', 'update', `services/${A}`, true, { patch: { name: 'Renamed A', updatedAt: 2, updatedBy: USERS.adminA } });
add(s, 'an admin sets the card lines and settings of their service', 'adminA', 'update', `services/${A}`, true, { patch: { cardTitle: 'Title', cardSubtitle: 'Subtitle', settings: { absenceThreshold: 3, meetingWeekday: 5 }, updatedAt: 2, updatedBy: USERS.adminA } });
add(s, 'an admin cannot pause their own service', 'adminA', 'update', `services/${A}`, false, { patch: { paused: true, pausedBy: USERS.adminA, pausedAt: 5 } });
add(s, 'an admin cannot write the pause note', 'adminA', 'update', `services/${A}`, false, { patch: { pauseNote: 'hello' } });
add(s, 'an admin cannot write who paused', 'adminA', 'update', `services/${A}`, false, { patch: { pausedBy: USERS.adminA } });
add(s, 'an admin cannot rename their service to a one-letter name', 'adminA', 'update', `services/${A}`, false, { patch: { name: 'x' } });
add(s, 'an admin cannot put an unknown field in the service', 'adminA', 'update', `services/${A}`, false, { patch: { evil: 1 } });
add(s, 'an admin of another service cannot rename it', 'adminB', 'update', `services/${A}`, false, { patch: { name: 'Hacked' } });
add(s, 'a servant cannot rename the service', 'servantA', 'update', `services/${A}`, false, { patch: { name: 'Hacked' } });
add(s, 'a stranger cannot rename the service', 'stranger', 'update', `services/${A}`, false, { patch: { name: 'Hacked' } });
add(s, 'the owner renames any service', 'owner', 'update', `services/${B}`, true, { patch: { name: 'Renamed B', updatedAt: 2, updatedBy: USERS.owner } });
add(s, 'the owner pauses a service', 'owner', 'update', `services/${A}`, true, { patch: { paused: true, pauseNote: 'maintenance', pausedAt: 5, pausedBy: USERS.owner } });
add(s, 'the owner resumes a service', 'owner', 'update', `services/${P}`, true, { patch: { paused: false, pauseNote: '', updatedAt: 6, updatedBy: USERS.owner } });
add(s, 'a paused service’s admin cannot resume it', 'adminP', 'update', `services/${P}`, false, { patch: { paused: false } });
add(s, 'a paused service’s admin cannot even rename it', 'adminP', 'update', `services/${P}`, false, { patch: { name: 'Renamed' } });
add(s, 'nobody deletes a service (not even the owner)', 'owner', 'delete', `services/${A}`, false);
add(s, 'an admin cannot delete a service', 'adminA', 'delete', `services/${A}`, false);
add(s, 'the team reads its service document', 'servantA', 'get', `services/${A}`, true);
add(s, 'a paused service stays readable to its team (for the "under repair" notice)', 'servantP', 'get', `services/${P}`, true);
add(s, 'a paused service’s admin can read the notice too', 'adminP', 'get', `services/${P}`, true);
add(s, 'a suspended servant cannot read the service document', 'disabledA', 'get', `services/${A}`, false);
add(s, 'a stranger cannot read a service document', 'stranger', 'get', `services/${A}`, false);
add(s, 'an admin cannot read another service’s document', 'adminA', 'get', `services/${B}`, false);
add(s, 'the owner reads any service document', 'owner', 'get', `services/${B}`, true);
add(s, 'the owner lists all services', 'owner', 'list', 'services', true);
add(s, 'an admin cannot list the services', 'adminA', 'list', 'services', false);
add(s, 'a servant cannot list the services', 'servantA', 'list', 'services', false);
add(s, 'a stranger cannot list the services', 'stranger', 'list', 'services', false);
add(s, 'signed-out cannot list the services', null, 'list', 'services', false);

// ----- 5. the owners
const o = 'owners';
add(o, 'the owner can ask whether they are an owner', 'owner', 'get', `owners/${USERS.owner}`, true);
add(o, 'anybody can ask about their OWN owner entry (the app does this at every sign-in)', 'adminA', 'get', `owners/${USERS.adminA}`, true);
add(o, 'an admin cannot see who the owner is', 'adminA', 'get', `owners/${USERS.owner}`, false);
add(o, 'nobody lists the owners', 'owner', 'list', 'owners', false);
add(o, 'the owner cannot add an owner from the app', 'owner', 'create', 'owners/new.owner@example.com', false, { data: { note: 'x' } });
add(o, 'an admin cannot make themselves an owner', 'adminA', 'create', `owners/${USERS.adminA}`, false, { data: { note: 'x' } });
add(o, 'a stranger cannot make themselves an owner', 'stranger', 'create', `owners/${USERS.stranger}`, false, { data: { note: 'x' } });
add(o, 'nobody deletes an owner from the app', 'owner', 'delete', `owners/${USERS.owner}`, false);

// ----- 6. the login index (userServices)
const u = 'login index';
const idxPath = (mail, sid) => `userServices/${mail}/services/${sid}`;
add(u, 'a person reads their own index entry', 'servantA', 'get', idxPath(USERS.servantA, A), true);
add(u, 'a person lists their own index entries', 'servantA', 'list', `userServices/${USERS.servantA}/services`, true);
add(u, 'a person cannot list another person’s entries', 'servantA', 'list', `userServices/${USERS.adminB}/services`, false);
add(u, 'a person cannot read another person’s entry', 'servantA', 'get', idxPath(USERS.adminB, B), false);
add(u, 'an admin cannot read the entries of their own servants', 'adminA', 'get', idxPath(USERS.servantA, A), false);
add(u, 'a stranger cannot read anybody’s entry', 'stranger', 'get', idxPath(USERS.servantA, A), false);
add(u, 'the owner lists anybody’s entries', 'owner', 'list', `userServices/${USERS.servantB}/services`, true);
add(u, 'signed-out cannot read an entry', null, 'get', idxPath(USERS.servantA, A), false);
add(u, 'an admin adds an e-mail to THEIR service', 'adminA', 'create', idxPath('new.person@example.com', A), true, { data: indexDoc('new.person@example.com', A, USERS.adminA) });
add(u, 'an admin cannot add an e-mail to ANOTHER service', 'adminA', 'create', idxPath('new.person@example.com', B), false, { data: indexDoc('new.person@example.com', B, USERS.adminA) });
add(u, 'an admin cannot write an entry whose serviceId disagrees with its path', 'adminA', 'create', idxPath('new.person@example.com', A), false, { data: indexDoc('new.person@example.com', B, USERS.adminA) });
add(u, 'an entry’s e-mail must agree with its path', 'adminA', 'create', idxPath('new.person@example.com', A), false, { data: indexDoc('other@example.com', A, USERS.adminA) });
add(u, 'an entry must be stamped with the writer', 'adminA', 'create', idxPath('new.person@example.com', A), false, { data: indexDoc('new.person@example.com', A, 'somebody.else@example.com') });
add(u, 'an entry cannot carry another field', 'adminA', 'create', idxPath('new.person@example.com', A), false, { data: indexDoc('new.person@example.com', A, USERS.adminA, { role: 'admin' }) });
add(u, 'an entry’s e-mail must be lower case', 'adminA', 'create', idxPath('New.Person@example.com', A), false, { data: indexDoc('New.Person@example.com', A, USERS.adminA) });
add(u, 'a servant cannot write an entry', 'servantA', 'create', idxPath('new.person@example.com', A), false, { data: indexDoc('new.person@example.com', A, USERS.servantA) });
add(u, 'a stranger cannot write an entry for themselves', 'stranger', 'create', idxPath(USERS.stranger, A), false, { data: indexDoc(USERS.stranger, A, USERS.stranger) });
add(u, 'an admin removes an entry of THEIR service', 'adminA', 'delete', idxPath(USERS.servantA, A), true);
add(u, 'an admin cannot remove an entry of ANOTHER service', 'adminA', 'delete', idxPath(USERS.adminB, B), false);
add(u, 'a paused service’s admin cannot add entries', 'adminP', 'create', idxPath('new.person@example.com', P), false, { data: indexDoc('new.person@example.com', P, USERS.adminP) });
add(u, 'the owner adds an entry to any service', 'owner', 'create', idxPath('new.person@example.com', B), true, { data: indexDoc('new.person@example.com', B, USERS.owner) });
add(u, 'the owner adds an entry to a paused service', 'owner', 'create', idxPath('new.person@example.com', P), true, { data: indexDoc('new.person@example.com', P, USERS.owner) });
add(u, 'the owner removes any entry', 'owner', 'delete', idxPath(USERS.adminB, B), true);
// The owner's check that completes the index reads the team of every service (a paused one too) and each person's entries.
add(u, 'the owner lists the team of any service', 'owner', 'list', `services/${B}/staff`, true);
add(u, 'the owner lists the team of a paused service', 'owner', 'list', `services/${P}/staff`, true);
add(u, 'an administrator lists the team of their own service', 'adminA', 'list', `services/${A}/staff`, true);
add(u, 'an administrator cannot list the team of another service', 'adminA', 'list', `services/${B}/staff`, false);
add(u, 'a servant cannot list the entries of an administrator', 'servantA', 'list', `userServices/${USERS.adminA}/services`, false);

// ----- 7. the logo
const b = 'branding';
const logoDoc = (by, logo) => ({ logo, updatedAt: 1, updatedBy: by });
add(b, 'the team reads its service logo', 'servantA', 'get', `services/${A}/branding/main`, true);
add(b, 'a paused service’s team still reads its logo', 'servantP', 'get', `services/${P}/branding/main`, true);
add(b, 'another service’s team cannot read the logo', 'servantB', 'get', `services/${A}/branding/main`, false);
add(b, 'a stranger cannot read the logo', 'stranger', 'get', `services/${A}/branding/main`, false);
add(b, 'an admin saves their service logo', 'adminA', 'update', `services/${A}/branding/main`, true, { data: logoDoc(USERS.adminA, TINY_PNG) });
add(b, 'an admin saves a jpeg logo', 'adminA', 'update', `services/${A}/branding/main`, true, { data: logoDoc(USERS.adminA, 'data:image/jpeg;base64,/9j/4AAQSkZJRg==') });
add(b, 'a logo cannot be an svg (it could carry a script)', 'adminA', 'update', `services/${A}/branding/main`, false, { data: logoDoc(USERS.adminA, 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=') });
add(b, 'a logo cannot be a web address', 'adminA', 'update', `services/${A}/branding/main`, false, { data: logoDoc(USERS.adminA, 'https://example.com/logo.png') });
add(b, 'a logo has a size ceiling', 'adminA', 'update', `services/${A}/branding/main`, false, { data: logoDoc(USERS.adminA, `data:image/png;base64,${'A'.repeat(150000)}`) });
add(b, 'a logo document holds nothing else', 'adminA', 'update', `services/${A}/branding/main`, false, { data: { ...logoDoc(USERS.adminA, TINY_PNG), evil: 1 } });
add(b, 'the logo document is called main', 'adminA', 'create', `services/${A}/branding/other`, false, { data: logoDoc(USERS.adminA, TINY_PNG) });
add(b, 'an admin cannot change another service’s logo', 'adminA', 'update', `services/${B}/branding/main`, false, { data: logoDoc(USERS.adminA, TINY_PNG) });
add(b, 'a servant cannot change the logo', 'servantA', 'update', `services/${A}/branding/main`, false, { data: logoDoc(USERS.servantA, TINY_PNG) });
add(b, 'a paused service’s admin cannot change the logo', 'adminP', 'update', `services/${P}/branding/main`, false, { data: logoDoc(USERS.adminP, TINY_PNG) });
add(b, 'the owner changes any logo', 'owner', 'update', `services/${P}/branding/main`, true, { data: logoDoc(USERS.owner, TINY_PNG) });
add(b, 'an admin can remove their logo', 'adminA', 'delete', `services/${A}/branding/main`, true);
add(b, 'an admin cannot remove another service’s logo', 'adminA', 'delete', `services/${B}/branding/main`, false);

// ----- 8. things only an owner does inside a service (the support cases of the owner’s request)
const w = 'owner support';
add(w, 'the owner adds the first admin of a service', 'owner', 'create', `services/${B}/staff/new.admin@example.com`, true, { data: staffDoc('new.admin@example.com', 'admin') });
add(w, 'the owner adds a servant to a paused service', 'owner', 'create', `services/${P}/staff/new.person@example.com`, true, { data: staffDoc('new.person@example.com') });
add(w, 'the owner uploads members into a service', 'owner', 'create', `services/${B}/members/m2`, true, { data: memberDoc(USERS.owner, { qr: 'qrtoken67890' }) });
add(w, 'the owner fixes a member in a service', 'owner', 'update', `services/${A}/members/m1`, true, { patch: { name: 'Fixed Name', updatedBy: USERS.owner } });
add(w, 'the owner edits finance when it is an emergency', 'owner', 'update', `services/${A}/ledger/l1`, true, { patch: { amount: 75, updatedBy: USERS.owner } });
add(w, 'the owner cannot rewrite the change log', 'owner', 'update', `services/${A}/ledgerLog/g1`, false, { patch: { summary: 'edited' } });
// moving people between services (the app writes a fresh record in the target and marks the old one "moved")
const movedHere = (by, extra = {}) => memberDoc(by, { assignedTo: null, duty: null, notes: 'moved from Service A on 2026-12-11', ...extra });
add(w, 'the owner moves a person: a fresh record in the other service', 'owner', 'create', `services/${B}/members/m7`, true, { data: movedHere(USERS.owner, { qr: 'qrtoken000007' }) });
add(w, 'the owner moves a person back: a whole new record over the old "moved" one', 'owner', 'update', `services/${B}/members/m1`, true, { data: movedHere(USERS.owner) });
add(w, 'the owner marks the old record as moved', 'owner', 'update', `services/${A}/members/m1`, true, { patch: { status: 'moved', notes: 'moved to Service B on 2026-12-11', updatedAt: 2, updatedBy: USERS.owner } });
add(w, 'the owner can move people into a paused service too', 'owner', 'create', `services/${P}/members/m7`, true, { data: movedHere(USERS.owner, { qr: 'qrtoken000007' }) });
add(w, 'an admin cannot copy a person into another service', 'adminA', 'create', `services/${B}/members/m7`, false, { data: movedHere(USERS.adminA, { qr: 'qrtoken000007' }) });
add(w, 'an admin cannot mark a person of another service as moved', 'adminB', 'update', `services/${A}/members/m1`, false, { patch: { status: 'moved', updatedBy: USERS.adminB } });
add(w, 'a servant cannot move anybody', 'servantA', 'update', `services/${A}/members/m1`, false, { patch: { status: 'moved', updatedBy: USERS.servantA } });

// ----- 9. batches: every write of a batch must pass, and the look-ups of the whole batch stay inside Firestore's limit of 20
const batch = (name, as, ops, expect = true) => SCENARIOS.push({ group: 'batches', name, as, batch: ops, expect, maxCalls: 20 });
const op = (method, path, extra = {}) => ({ method, path, ...extra });
const newMember = (mail, i) => op('create', `services/${A}/members/n${i}`, { data: memberDoc(mail, { qr: `qrtoken00000${i}` }) });
batch('an admin imports 4 members in one batch', 'adminA', [1, 2, 3, 4].map((i) => newMember(USERS.adminA, i)));
batch('an admin adds a team member: team entry + login index + servant profile', 'adminA', [
  op('create', `services/${A}/staff/new.person@example.com`, { data: staffDoc('new.person@example.com') }),
  op('create', idxPath('new.person@example.com', A), { data: indexDoc('new.person@example.com', A, USERS.adminA) }),
  op('create', `services/${A}/members/s1`, { data: memberDoc(USERS.adminA, { kind: 'servant', qr: 'qrtoken000001', email: 'new.person@example.com' }) }),
]);
batch('an admin sends two finance changes with their log entries', 'adminA', [
  op('create', `services/${A}/ledger/l2`, { data: ledgerDoc(USERS.adminA) }),
  op('create', `services/${A}/ledgerLog/g2`, { data: logDoc(USERS.adminA, { entryId: 'l2' }) }),
  op('create', `services/${A}/ledger/l3`, { data: ledgerDoc(USERS.adminA) }),
  op('create', `services/${A}/ledgerLog/g3`, { data: logDoc(USERS.adminA, { entryId: 'l3' }) }),
]);
batch('a servant logs a follow-up and updates the member’s summary', 'servantA', [
  op('create', `services/${A}/followups/f2`, { data: followupDoc(USERS.servantA) }),
  op('update', `services/${A}/members/m1`, { patch: { fu: fuDoc } }),
]);
batch('an admin changes a member and removes a login entry', 'adminA', [
  op('update', `services/${A}/members/m1`, { patch: { name: 'Renamed Member', updatedBy: USERS.adminA } }),
  op('delete', idxPath(USERS.servantA, A)),
  op('delete', `services/${A}/staff/${USERS.servantA}`),
]);
batch('the owner moves two members: two new records in the other service, two "moved" marks in the old one', 'owner', [
  op('create', `services/${B}/members/m5`, { data: movedHere(USERS.owner, { qr: 'qrtoken000005' }) }),
  op('update', `services/${A}/members/m1`, { patch: { status: 'moved', notes: 'moved to Service B on 2026-12-11', updatedAt: 2, updatedBy: USERS.owner } }),
  op('create', `services/${B}/members/m6`, { data: movedHere(USERS.owner, { qr: 'qrtoken000006' }) }),
  op('update', `services/${A}/members/m1`, { patch: { status: 'moved', notes: 'moved to Service B on 2026-12-11 (again)', updatedAt: 3, updatedBy: USERS.owner } }),
]);
batch('the owner moves two people back over their old "moved" records', 'owner', [
  op('update', `services/${B}/members/m1`, { data: movedHere(USERS.owner) }),
  op('update', `services/${A}/members/m1`, { patch: { status: 'moved', updatedAt: 2, updatedBy: USERS.owner } }),
  op('create', `services/${B}/members/m8`, { data: movedHere(USERS.owner, { qr: 'qrtoken000008' }) }),
  op('update', `services/${A}/members/m1`, { patch: { notes: 'x', updatedAt: 3, updatedBy: USERS.owner } }),
]);
batch('the owner creates a service with its first admin, login entry and logo', 'owner', [
  op('create', 'services/svc-c', { data: serviceDoc(USERS.owner) }),
  op('create', 'services/svc-c/staff/new.admin@example.com', { data: staffDoc('new.admin@example.com', 'admin') }),
  op('create', idxPath('new.admin@example.com', 'svc-c'), { data: indexDoc('new.admin@example.com', 'svc-c', USERS.owner) }),
  op('create', 'services/svc-c/branding/main', { data: logoDoc(USERS.owner, TINY_PNG) }),
]);
batch('a batch with one forbidden write is refused whole', 'adminA', [
  newMember(USERS.adminA, 1),
  op('create', `services/${B}/members/n9`, { data: memberDoc(USERS.adminA, { qr: 'qrtoken000009' }) }),
], false);
