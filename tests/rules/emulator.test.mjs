// Runs the isolation matrix (tests/rules/scenarios.mjs) against the REAL Firestore emulator, with the real firestore.rules.
// The same scenarios also run through tests/rules-sim.test.js (an interpreter of the rules text); this file is the one that
// asks the real engine, so it is the check to trust before publishing rules.
//
// It needs the emulator, so it is not part of `npm test`. Run it with:   npm run test:rules
// (the isolation-tests guides in the docs folder, in Arabic and in English, explain the one-time setup: Java, then `npm install`).
// Nothing here talks to your real Firebase project: the project id starts with "demo-", so only the local emulator is used.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { Timestamp, collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, setLogLevel, updateDoc, writeBatch } from 'firebase/firestore';
import { SEED, SCENARIOS, authOf } from './scenarios.mjs';

const PROJECT_ID = 'demo-habib-girgis';
const rules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
setLogLevel('error'); // a refused request is an expected answer here, not something to print

/** Turns the markers of the scenario data into real Firestore values. */
function real(v) {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    if (v.$serverTimestamp) return serverTimestamp();
    if (v.$timestamp !== undefined) return Timestamp.fromMillis(v.$timestamp);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, real(x)]));
  }
  return Array.isArray(v) ? v.map(real) : v;
}

let env;
const handles = new Map();
/** The Firestore handle of one kind of person (null = signed out). Cached, so a run does not open a connection per scenario. */
function dbOf(as) {
  const key = as ?? '(signed out)';
  if (!handles.has(key)) {
    const who = authOf(as);
    const context = who ? env.authenticatedContext(who.email, { email: who.email, email_verified: who.verified }) : env.unauthenticatedContext();
    handles.set(key, context.firestore());
  }
  return handles.get(key);
}

/** Starts every scenario from the same database: the seed written with the rules switched off. */
async function seed() {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    for (const [path, data] of Object.entries(SEED)) await setDoc(doc(db, path), real(data));
  });
}

/** Puts back the documents a scenario has changed (the seed's version, or nothing when the seed has none). */
async function restore(paths) {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    for (const path of paths) {
      if (path in SEED) await setDoc(doc(db, path), real(SEED[path]));
      else await deleteDoc(doc(db, path));
    }
  });
}

const stepsOf = (sc) => sc.batch || [sc];
const writesOf = (sc) => stepsOf(sc).filter((s) => ['create', 'update', 'delete'].includes(s.method));

/** Sends the request of a scenario as the person it names. Resolves when the emulator allowed it, rejects when it did not. */
async function attempt(sc) {
  const db = dbOf(sc.as);
  if (sc.batch) {
    const batch = writeBatch(db);
    for (const step of sc.batch) {
      const ref = doc(db, step.path);
      if (step.method === 'delete') batch.delete(ref);
      else if (step.patch) batch.update(ref, real(step.patch));
      else batch.set(ref, real(step.data));
    }
    await batch.commit();
    return;
  }
  switch (sc.method) {
    case 'get':
      await getDoc(doc(db, sc.path));
      return;
    case 'list':
      await getDocs(collection(db, sc.path));
      return;
    case 'create':
      await setDoc(doc(db, sc.path), real(sc.data));
      return;
    case 'update':
      if (sc.patch) await updateDoc(doc(db, sc.path), real(sc.patch));
      else await setDoc(doc(db, sc.path), real(sc.data)); // a whole new version of a document that exists: the rules see an update
      return;
    case 'delete':
      await deleteDoc(doc(db, sc.path));
      return;
    default:
      throw new Error(`unknown method ${sc.method} in scenario ${sc.name}`);
  }
}

/**
 * 'allowed' or 'denied'. Any other kind of failure (the emulator is not running, the data is invalid...) is a problem of the test
 * itself: it must stop the run, because counting it as "denied" would let every "must be refused" scenario pass for the wrong reason.
 */
async function outcome(sc) {
  try {
    await attempt(sc);
    return 'allowed';
  } catch (e) {
    if (e?.code === 'permission-denied') return 'denied';
    throw new Error(`${sc.group} / ${sc.name}: the emulator gave an answer that is neither "allowed" nor "permission-denied": ${e?.code || ''} ${e?.message || e}`);
  }
}

describe('Firestore security rules on the real emulator', () => {
  before(async () => {
    try {
      env = await initializeTestEnvironment({ projectId: PROJECT_ID, firestore: { rules } });
    } catch (e) {
      throw new Error(
        `The test could not start: ${e?.message || e}\n` +
          '- If this says the emulator cannot be found or reached: start the test with "npm run test:rules" (it starts the emulator for you; the emulator needs Java 21 or newer).\n' +
          '- If it mentions the rules (a line number, "syntax", "unexpected"): firestore.rules has an error. Send this whole text to Claude.',
      );
    }
    await seed();
  });

  after(async () => {
    await env?.cleanup();
  });

  it('the emulator answers, with the rules of this project loaded', async (t) => {
    const digest = createHash('sha256').update(rules).digest('hex').slice(0, 12);
    t.diagnostic(`firestore.rules sha256 ${digest}; ${SCENARIOS.length} scenarios in ${new Set(SCENARIOS.map((s) => s.group)).size} groups`);
    await assert.rejects(getDoc(doc(dbOf(null), 'services/svc-a/members/m1')), (e) => e?.code === 'permission-denied', 'a signed-out request must be refused with "permission-denied"');
    const own = await getDoc(doc(dbOf('adminA'), 'services/svc-a/members/m1'));
    assert.equal(own.exists(), true, 'the administrator of svc-a must read a member of svc-a (is the seed loaded?)');
    await assert.rejects(getDoc(doc(dbOf('adminA'), 'services/svc-b/members/m1')), (e) => e?.code === 'permission-denied', 'the administrator of svc-a must NOT read a member of svc-b');
  });

  for (const group of [...new Set(SCENARIOS.map((s) => s.group))]) {
    it(`rules scenarios: ${group}`, async () => {
      const wrong = [];
      for (const sc of SCENARIOS.filter((x) => x.group === group)) {
        const got = await outcome(sc);
        if ((got === 'allowed') !== sc.expect) wrong.push(`${sc.name}: expected ${sc.expect ? 'ALLOWED' : 'DENIED'}, the emulator said ${got.toUpperCase()}`);
        if (got === 'allowed') {
          const touched = writesOf(sc).map((x) => x.path);
          if (touched.length) await restore(touched); // an allowed write changed the database: the next scenario starts from the seed again
        }
      }
      assert.deepEqual(wrong, [], `${wrong.length} scenario(s) of "${group}" got the wrong answer:\n  ${wrong.join('\n  ')}`);
    });
  }
});
