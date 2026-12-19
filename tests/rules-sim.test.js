// Runs the isolation matrix (tests/rules/scenarios.mjs) through an interpreter of the REAL firestore.rules text.
// It is not the real Firebase engine, so it does not replace `npm run test:rules` on your computer (the same scenarios
// against the real emulator), but it executes the rules logic for every collection, method and kind of person, and it
// counts the get()/exists() look-ups against Firestore's limits (10 per request, 20 per batched write).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadRules, Timestamp, TIME } from './helpers/rules-sim.mjs';
import { SEED, SCENARIOS, SWEPT_COLLECTIONS, authOf } from './rules/scenarios.mjs';

const rulesText = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');

// A server timestamp is the time of the request (`request.time`). The seed was written earlier, so the server timestamps
// inside it must NOT equal the time of the request: this is how the real database behaves, and a rule that compares an old
// timestamp with `request.time` has to be seen failing here, not for the first time on the real emulator.
const SEED_TIME = new Timestamp(TIME.ms - 24 * 60 * 60 * 1000);
function resolve(v, serverTime = TIME) {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    if (v.$serverTimestamp) return serverTime;
    if (v.$timestamp !== undefined) return new Timestamp(v.$timestamp);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolve(x, serverTime)]));
  }
  return Array.isArray(v) ? v.map((x) => resolve(x, serverTime)) : v;
}
const db = new Map(Object.entries(SEED).map(([path, data]) => [path, resolve(data, SEED_TIME)]));

/** Runs one request of a scenario against `rules`. Returns { allowed, calls, trace }. */
function ask(rules, sc, step) {
  const existing = db.get(step.path);
  if (step.method === 'create') assert.ok(!db.has(step.path), `scenario bug: ${step.path} already exists, so it is not a create`);
  if (step.method === 'update' || step.method === 'delete') assert.ok(existing, `scenario bug: ${step.path} does not exist, so it cannot be ${step.method}d`);
  const data = step.patch ? { ...existing, ...resolve(step.patch) } : step.data ? resolve(step.data) : undefined;
  return rules.check({
    method: step.method,
    path: step.path,
    auth: authOf(sc.as),
    existing: ['get', 'update', 'delete'].includes(step.method) ? existing : undefined,
    data,
    db,
  });
}

/** Answers every scenario and returns the list of those whose answer is not the expected one (or that break a limit). */
function mismatches(rules, scenarios = SCENARIOS) {
  const out = [];
  for (const sc of scenarios) {
    const steps = sc.batch || [sc];
    let allowed = true;
    let calls = 0;
    const traces = [];
    for (const step of steps) {
      const r = ask(rules, sc, step);
      allowed &&= r.allowed;
      calls += r.calls;
      traces.push(`${step.method} ${step.path}: ${r.allowed ? 'allowed' : 'denied'} (${r.trace.join(', ') || 'no rule matched'}; ${r.calls} look-ups)`);
      if (!sc.batch && r.calls > 10) out.push(`${sc.name}: ${r.calls} look-ups in ONE request (Firestore stops at 10)`);
    }
    if (allowed !== sc.expect) out.push(`${sc.group} / ${sc.name}: expected ${sc.expect ? 'ALLOWED' : 'DENIED'} but it was ${allowed ? 'allowed' : 'denied'}\n      ${traces.join('\n      ')}`);
    if (sc.batch && calls > sc.maxCalls) out.push(`${sc.name}: ${calls} look-ups in one batch (Firestore stops at ${sc.maxCalls})`);
  }
  return out;
}

const rules = loadRules(rulesText);
const groups = [...new Set(SCENARIOS.map((s) => s.group))];

test('the simulator reads the real rules file (every function resolves, nothing is guessed)', () => {
  assert.ok(SCENARIOS.length > 300, `only ${SCENARIOS.length} scenarios`);
  assert.ok(groups.includes('doors') && groups.includes('batches') && groups.includes('login index'));
});

for (const group of groups) {
  test(`rules scenarios: ${group}`, () => {
    const mine = SCENARIOS.filter((s) => s.group === group);
    assert.deepEqual(mismatches(rules, mine), [], `${mine.length} scenarios in this group`);
  });
}

test('every collection that the rules define is covered by the isolation sweep', () => {
  const block = rulesText.slice(rulesText.indexOf('match /services/{sid}'));
  const collections = [...block.matchAll(/^\s{6}match \/(\w+)\/\{\w+\}/gm)].map((m) => m[1]);
  assert.ok(collections.length >= 9, `found only ${collections.join(', ')}`);
  const covered = new Set([...SWEPT_COLLECTIONS, 'branding']); // branding has its own hand-written scenarios
  const missing = collections.filter((c) => !covered.has(c));
  assert.deepEqual(missing, [], 'add these collections to SWEEP in tests/rules/scenarios.mjs, so they are tested for isolation');
});

test('every request stays inside the look-up limits, and the budget numbers in the rules header are true', () => {
  let worstSingle = 0;
  let worstBatch = 0;
  for (const sc of SCENARIOS) {
    const steps = sc.batch || [sc];
    const calls = steps.map((st) => ask(rules, sc, st).calls);
    if (sc.batch) worstBatch = Math.max(worstBatch, calls.reduce((a, b) => a + b, 0));
    else worstSingle = Math.max(worstSingle, ...calls);
  }
  assert.ok(worstSingle <= 10, `a single request needs ${worstSingle} look-ups`);
  assert.ok(worstBatch <= 20, `a batch needs ${worstBatch} look-ups`);
  // An admin write costs 4 look-ups (team entry x3 + pause flag), which is why RULES_SAFE_BATCH is 4.
  const one = ask(rules, { as: 'adminA' }, { method: 'create', path: `services/svc-a/members/zz`, data: SCENARIOS.find((s) => s.name === 'an admin imports 4 members in one batch').batch[0].data });
  assert.equal(one.calls, 4);
});

// ---------------------------------------------------------------- the scenarios must be something the real Firestore SDK can send
// tests/rules/emulator.test.mjs sends them for real. Data that Firestore itself refuses (an `undefined`, a dotted patch key...)
// would show up there as a confusing error, or worse, as an answer that has nothing to do with the rules. Catch it here first.
const RESERVED = /^__.*__$/;

function checkValue(v, where, problems, depth = 1) {
  if (v === undefined) return problems.push(`${where}: undefined (Firestore refuses it)`);
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return undefined;
  if (typeof v === 'number') return Number.isFinite(v) ? undefined : problems.push(`${where}: ${v} cannot be stored`);
  if (Array.isArray(v)) {
    v.forEach((x, i) => (Array.isArray(x) ? problems.push(`${where}[${i}]: an array inside an array (Firestore refuses it)`) : checkValue(x, `${where}[${i}]`, problems, depth + 1)));
    return undefined;
  }
  if (typeof v !== 'object') return problems.push(`${where}: a ${typeof v} cannot be stored`);
  const keys = Object.keys(v);
  if (keys.length === 1 && v.$serverTimestamp === true) return undefined; // the two markers of tests/rules/scenarios.mjs
  if (keys.length === 1 && Number.isFinite(v.$timestamp)) return undefined;
  if (depth > 20) return problems.push(`${where}: nested deeper than 20 levels`);
  for (const k of keys) {
    if (k === '' || RESERVED.test(k)) problems.push(`${where}.${k}: not a usable field name`);
    checkValue(v[k], `${where}.${k}`, problems, depth + 1);
  }
  return undefined;
}

function checkPath(path, kind, where, problems) {
  const parts = path.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..' || RESERVED.test(p) || Buffer.byteLength(p) > 1500)) problems.push(`${where}: an unusable segment in the path ${path}`);
  const isDocument = parts.length % 2 === 0;
  if (kind === 'list' && isDocument) problems.push(`${where}: a list needs the path of a collection (an odd number of segments), not ${path}`);
  if (kind === 'doc' && !isDocument) problems.push(`${where}: a document path has an even number of segments, not ${path}`);
}

function checkStep(step, label, problems, inBatch) {
  const allowed = inBatch ? ['create', 'update', 'delete'] : ['get', 'list', 'create', 'update', 'delete'];
  if (!allowed.includes(step.method)) return problems.push(`${label}: "${step.method}" is not possible here`);
  checkPath(step.path, step.method === 'list' ? 'list' : 'doc', label, problems);
  if (step.method === 'create' && (!step.data || step.patch)) problems.push(`${label}: a create carries data (not a patch)`);
  if (step.method === 'update' && !step.data === !step.patch) problems.push(`${label}: an update carries exactly one of data (a whole new version) or patch (some fields)`);
  if (['get', 'list', 'delete'].includes(step.method) && (step.data || step.patch)) problems.push(`${label}: a ${step.method} carries no data`);
  if (step.data) {
    checkValue(step.data, `${label} data`, problems);
    if (JSON.stringify(step.data).length > 900000) problems.push(`${label}: the document is close to Firestore's 1 MiB limit`);
  }
  if (step.patch) {
    for (const k of Object.keys(step.patch)) if (k === '' || k.includes('.')) problems.push(`${label}: the patch key "${k}" would be read by updateDoc as a field PATH, but by the simulator as a plain name`);
    checkValue(step.patch, `${label} patch`, problems);
  }
  return undefined;
}

test('the scenarios hold only what the real Firestore SDK can send, so a surprise on the emulator is about the rules and not about the data', () => {
  const problems = [];
  for (const [path, data] of Object.entries(SEED)) {
    checkPath(path, 'doc', `seed ${path}`, problems);
    checkValue(data, `seed ${path}`, problems);
  }
  const seen = new Set();
  for (const sc of SCENARIOS) {
    const label = `${sc.group} / ${sc.name}`;
    if (seen.has(label)) problems.push(`${label}: another scenario has the same group and name`);
    seen.add(label);
    if (typeof sc.expect !== 'boolean') problems.push(`${label}: "expect" must be true or false`);
    if (!sc.batch) {
      checkStep(sc, label, problems, false);
      continue;
    }
    if (sc.batch.length < 2 || sc.batch.length > 500) problems.push(`${label}: a batch of ${sc.batch.length} writes`);
    if (!(sc.maxCalls <= 20)) problems.push(`${label}: a batch must state its look-up limit (20 at most)`);
    sc.batch.forEach((st, i) => checkStep(st, `${label} (write ${i + 1})`, problems, true));
    // The emulator decides "create" or "update" by looking at the database; the simulator reads the word written in the scenario.
    // They can only disagree when the same document is written twice in one batch, so that is allowed for updates only.
    const byPath = new Map();
    for (const st of sc.batch) byPath.set(st.path, [...(byPath.get(st.path) || []), st.method]);
    for (const [path, methods] of byPath) if (methods.length > 1 && methods.some((m) => m !== 'update')) problems.push(`${label}: ${path} is written ${methods.length} times (${methods.join(', ')}); only repeated updates are comparable`);
  }
  assert.deepEqual(problems, []);
});

test('the data check really notices bad data', () => {
  const problems = [];
  checkStep({ method: 'update', path: 'services/a/members/m1', patch: { 'fu.lastBy': 'x', gone: undefined } }, 'bad patch', problems, false);
  checkStep({ method: 'create', path: 'services/a/members', data: { list: [[1]], __x__: 1 } }, 'bad create', problems, false);
  checkStep({ method: 'list', path: 'services/a/members/m1' }, 'bad list', problems, false);
  checkStep({ method: 'get', path: 'services/a/members/m1', data: { a: 1 } }, 'bad get', problems, false);
  checkStep({ method: 'get', path: 'services/a/members/m1' }, 'batch with a read', problems, true);
  const text = problems.join('\n');
  for (const part of ['field PATH', 'undefined', 'array inside an array', 'not a usable field name', 'even number', 'odd number', 'carries no data', 'not possible here']) {
    assert.ok(text.includes(part), `the data check missed: ${part}\n${text}`);
  }
});

// ---------------------------------------------------------------- the matrix must be able to FAIL: break the rules on purpose
const BREAKS = [
  ['the pause is ignored', 'return (teamMember(sid) && isOpen(sid)) || isOwner();', 'return teamMember(sid) || isOwner();'],
  ['the pause is ignored for admins', 'return (teamAdmin(sid) && isOpen(sid)) || isOwner();', 'return teamAdmin(sid) || isOwner();'],
  ['the owner is not an admin', 'return (teamAdmin(sid) && isOpen(sid)) || isOwner();', 'return teamAdmin(sid) && isOpen(sid);'],
  ['any signed-in person reads members', 'match /members/{memberId} {\n        allow read: if isStaff(sid);', 'match /members/{memberId} {\n        allow read: if signedIn();'],
  ['servants read finance', 'match /ledger/{entryId} {\n        allow read: if isAdmin(sid);', 'match /ledger/{entryId} {\n        allow read: if isStaff(sid);'],
  ['any admin writes any login index entry', 'allow create, update: if validMembership(email, sid, request.resource.data)\n                            && (isOwner() || (teamAdmin(sid) && isOpen(sid)));', 'allow create, update: if validMembership(email, sid, request.resource.data);'],
  ['anybody reads any login index entry', 'allow read: if signedIn() && (email == me() || isOwner());', 'allow read: if signedIn();'],
  ['an admin can change the pause', "&& !request.resource.data.diff(resource.data).affectedKeys().hasAny(['paused', 'pauseNote', 'pausedAt', 'pausedBy'])", ''],
  ['an admin can create services', 'allow create: if isOwner() && validService', 'allow create: if signedIn() && validService'],
  ['the change log can be edited', 'allow update, delete: if false;\n      }\n\n      match /duesPlans', 'allow update, delete: if isAdmin(sid);\n      }\n\n      match /duesPlans'],
  ['anybody can name themselves an owner', 'allow write: if false;\n    }\n\n    // Login index', 'allow write: if signedIn();\n    }\n\n    // Login index'],
  ['a logo can be any text', "&& d.logo.matches('data:image/(png|jpeg|webp);base64,.*')", ''],
];
for (const [what, from, to] of BREAKS) {
  test(`the matrix notices when ${what}`, () => {
    assert.ok(rulesText.includes(from), `the text to break is gone from firestore.rules: ${from}`);
    const broken = loadRules(rulesText.replace(from, to));
    assert.ok(mismatches(broken).length > 0, `no scenario noticed that ${what}`);
  });
}
