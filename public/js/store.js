// Central state + every action the UI can perform. Writes are fire-and-forget on purpose: with the
// offline cache a write is saved locally at once and sent when the connection returns, so the UI
// never waits for the server. Server rejections (e.g. permission-denied) arrive via onWriteError.
import { todayISO, addDays, nextWeekdayOnOrAfter, isValidISO } from './lib/dates.js';
import { DEFAULT_SETTINGS, MEETING_COUNTS_DEFAULT } from './lib/labels.js';
import { buildAttendanceIndex, computeStreaks, buildQueues, attKey } from './lib/absence.js';
import { randomToken, parseQrPayload } from './lib/ids.js';
import { can } from './lib/perm.js';
import { decideLanding, membershipPath, membershipsPath, checkServiceId, checkLogo } from './lib/identity.js';
import { planTransfer } from './lib/transfer.js';
import { planIndexRepair, indexKey, isIndexable } from './lib/login-index.js';
import { normalizePhone } from './lib/phone.js';
import { searchTextOf, normalizeArabic } from './lib/arabic.js';
import { cleanMemberInput, hasErrors, EMAIL_RE } from './lib/member-schema.js';
import {
  buildFinanceView, cleanEntry, cleanPlan, cleanConfig, describeEntry, diffEntries, describePlan, allocatePayment,
  dueFor, defaultAmountFor, monthOf, formatMonthAr, formatMoney, setDefaultAmount, removeAmountChange, toCents, fromCents, MAX_AMOUNT_CHANGES,
} from './lib/finance.js';

export const ATT_WINDOW = 8; // how many recent meetings keep their attendance loaded
const ORIGIN = '0000-00-00';
// Firestore allows at most 20 document look-ups by the security rules per batched write. One admin write costs up to 4
// look-ups there (the caller's team entry up to 3 times, plus the service's pause flag), so batches of 4 writes stay at 16
// even if Firestore does not reuse any look-up, and a big import can never be rejected as a whole.
export const RULES_SAFE_BATCH = 4;
// A finance change is a ledger write plus its change-log write, so a batch holds half as many changes.
export const FINANCE_BATCH = RULES_SAFE_BATCH / 2;
const FINANCE_COLLECTIONS = ['ledger', 'ledgerLog', 'duesPlans', 'financeConfig'];
// The login-index repair waits for the server (it has to report what it did), so a dropped connection must not leave it waiting forever.
const REPAIR_WAIT_MS = 20000;
const withTimeout = (promise, ms) => {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'timeout' })), ms);
  });
  return Promise.race([Promise.resolve(promise), late]).finally(() => clearTimeout(timer));
};

export function createStore(backend, config) {
  const listeners = new Set();
  const s = {
    // boot | signed-out | checking | denied | choose (one of several services) | platform (the owner's home) | paused | ready | error
    phase: 'boot',
    user: null,
    me: null,
    can: can(null),
    owner: false, // the platform owner: sees and edits every service
    memberships: [], // the services this person belongs to (his login-index entries)
    choices: [], // the same with the services' names, for the screen where he picks one
    services: [], // owner only: every service on the platform
    servicesError: null,
    serviceId: null, // the open service (null on the owner's home)
    deniedReason: null,
    checkingSlow: false,
    error: null,
    authError: null,
    service: null,
    logo: null, // the open service's logo (a small data address) or null for the default one
    settings: { ...DEFAULT_SETTINGS },
    staff: [],
    members: [],
    meetings: [],
    attendance: [],
    ledger: [], // finance (administrators only): subscription payments, donations, expenses
    plans: [], // per-servant dues arrangements
    financeConfig: null, // monthly amount, collection start, opening balance (null until set up)
    financeError: null,
    loaded: { service: false, services: false, staff: false, members: false, meetings: false, attendance: false, ledger: false, plans: false, config: false },
    online: typeof navigator === 'undefined' ? true : navigator.onLine,
    pending: 0,
    today: todayISO(),
    byId: new Map(),
    byQr: new Map(),
    search: new Map(),
    attIndex: new Map(),
    onWriteError: null,
    mode: backend.mode,
    info: backend.info,
  };

  // ---------- change notification ----------
  let scheduled = false;
  function emit() {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      for (const fn of listeners) {
        try {
          fn(s);
        } catch (e) {
          console.error(e);
        }
      }
    });
  }

  // ---------- derived data ----------
  function deriveMembers() {
    s.byId = new Map(s.members.map((m) => [m.id, m]));
    s.byQr = new Map(s.members.filter((m) => m.qr).map((m) => [m.qr, m]));
    s.search = new Map(s.members.map((m) => [m.id, searchTextOf(m)]));
  }
  const derivePending = () => {
    let n = 0;
    for (const list of [s.members, s.attendance, s.meetings, s.ledger, s.plans, s.services]) for (const d of list) if (d._pending) n++;
    if (s.financeConfig?._pending) n++;
    s.pending = n;
  };
  let memoS = null;
  let memoQ = null;
  function streaks() {
    const key = [s.members, s.meetings, s.attendance, s.today];
    if (memoS && memoS.key.every((k, i) => k === key[i])) return memoS.value;
    const value = computeStreaks({ members: s.members, meetings: s.meetings, index: s.attIndex, today: s.today, window: ATT_WINDOW });
    memoS = { key, value };
    return value;
  }
  function queues() {
    const st = streaks();
    const key = [st, s.members, s.today, s.settings.absenceThreshold];
    if (memoQ && memoQ.key.every((k, i) => k === key[i])) return memoQ.value;
    const value = buildQueues({ members: s.members, streaks: st, today: s.today, threshold: s.settings.absenceThreshold });
    memoQ = { key, value };
    return value;
  }

  let memoF = null;
  function finance() {
    const key = [s.ledger, s.plans, s.financeConfig, s.members, s.today];
    if (memoF && memoF.key.every((k, i) => k === key[i])) return memoF.value;
    const value = buildFinanceView({ ledger: s.ledger, plans: s.plans, config: s.financeConfig, members: s.members, today: s.today });
    memoF = { key, value };
    return value;
  }

  // ---------- session ----------
  // Signing in answers two questions: WHO this is (the platform owner, or a member of one or more services) and WHICH service
  // is open. The owner opens any service and works there as its administrator; a member opens only his own. Everything below
  // (members, meetings, finance...) belongs to the one open service: switching service clears it and starts over.
  const LEGACY_AFTER_MS = 4000; // answers still missing after this long: try the service of this installation (a start without internet)
  const GRACE_ONLINE_MS = 1500; // how long the owner answer is awaited once the person is known to belong to a service
  const GRACE_OFFLINE_MS = 300;
  const REMEMBER_KEY = 'hg-open-service';
  const freshWho = () => ({ owner: null, members: null, graceOver: false, slow: false });
  let who = freshWho(); // what the platform has answered so far about this person
  let open = null; // the service being opened: { id, tentative, staff (undefined = not heard, null = not listed), docsStarted }
  let idSubs = []; // "who am I" listeners: the owner entry and the login index
  let platSubs = []; // the owner's list of all services
  let gateSub = null; // the person's own team entry in the open service (the door)
  let docSubs = []; // the service document and its logo: kept while the service is paused, so a resume is noticed
  let subs = []; // data listeners of the open service
  let finSubs = [];
  let attUnsub = null;
  let attCutoff = null;
  let slowTimer = null;
  let graceTimer = null;
  let legacyTimer = null;
  let dataStarted = false;
  let accessCheck = null;
  let lastRestart = 0;

  // The service a person had open a moment ago in this browser tab: a reload (for example an app update) keeps the place.
  const remembered = (email) => {
    try {
      const v = JSON.parse(sessionStorage.getItem(REMEMBER_KEY) || 'null');
      return v && v.email === email ? v.id : null;
    } catch (_) {
      return null;
    }
  };
  const remember = (email, id) => {
    try {
      if (id) sessionStorage.setItem(REMEMBER_KEY, JSON.stringify({ email, id }));
      else sessionStorage.removeItem(REMEMBER_KEY);
    } catch (_) {
      /* storage blocked: the person simply starts from the list next time */
    }
  };

  const stopData = () => {
    subs.forEach((u) => u());
    subs = [];
    attUnsub?.();
    attUnsub = null;
    attCutoff = null;
    dataStarted = false;
    stopFinance();
  };

  function stopDocs() {
    docSubs.forEach((u) => u());
    docSubs = [];
    if (open) open.docsStarted = false;
  }

  // The lists of the open service (what the screens read). Kept apart from the service document, so a paused service keeps its name and logo.
  function clearLists() {
    Object.assign(s, { staff: [], members: [], meetings: [], attendance: [], ledger: [], plans: [], financeConfig: null, financeError: null, attendanceFrom: undefined });
    Object.assign(s.loaded, { staff: false, members: false, meetings: false, attendance: false, ledger: false, plans: false, config: false });
    deriveMembers();
    s.attIndex = new Map();
    derivePending();
  }

  function resetData() {
    clearLists();
    Object.assign(s, { service: null, logo: null, settings: { ...DEFAULT_SETTINGS } });
    s.loaded.service = false;
  }

  const ownerMe = () => ({ email: s.user.email, name: s.user.name || s.user.email, role: 'admin', active: true, owner: true, photo: s.user.photo });

  function deny(reason) {
    stopDocs();
    stopData();
    resetData();
    s.me = null;
    s.can = can(null);
    s.phase = 'denied';
    s.deniedReason = reason;
    clearTimeout(slowTimer);
    emit();
  }

  function fail(err) {
    console.error(err);
    stopData();
    s.phase = 'error';
    s.error = err;
    emit();
  }

  // The owner has paused the service: the team sees the "under repair" screen. Its listeners stop (they would be refused anyway),
  // the service document stays watched so that a resume is noticed.
  function enterPaused() {
    if (s.phase === 'paused' && !dataStarted) return;
    stopData();
    clearLists();
    s.phase = 'paused';
    emit();
  }

  /**
   * A data listener was refused. Either the owner has just paused the service (the team may still read its document), or this
   * person was removed (then even that is refused). One look at the service document, on the server, tells which. A pause that
   * was lifted again in between is recognised by the person's own team entry still being valid: the listeners just start again.
   */
  function checkAccess() {
    const mine = open;
    if (!mine || accessCheck === mine) return;
    accessCheck = mine;
    const settle = () => {
      if (accessCheck === mine) accessCheck = null;
    };
    backend
      .getRootDoc(`services/${mine.id}`)
      .then(async (doc) => {
        if (open !== mine) return;
        if (doc?.paused === true && !s.owner) {
          s.service = doc;
          s.settings = { ...DEFAULT_SETTINGS, ...(doc.settings || {}) };
          s.loaded.service = true;
          return enterPaused();
        }
        const entry = s.owner ? null : await backend.getRootDoc(`services/${mine.id}/staff/${s.user.email}`).catch(() => null);
        if (open !== mine) return;
        if (entry && entry.active !== false && Date.now() - lastRestart > 30000) {
          lastRestart = Date.now();
          stopData();
          return evaluate();
        }
        deny('revoked');
      })
      .catch((e) => {
        if (open !== mine) return;
        if (e?.code === 'permission-denied') deny('revoked');
        else console.error('access check failed', e);
      })
      .then(settle, settle);
  }

  const onDataError = (err) => {
    if (err?.code === 'permission-denied') checkAccess();
    else {
      console.error('listener error', err);
      s.onWriteError?.(err, 'listen');
    }
  };

  function ensureAttendanceWatch() {
    const past = s.meetings.filter((m) => m.date <= s.today).sort((a, b) => b.date.localeCompare(a.date));
    const cutoff = past.length >= ATT_WINDOW ? past[ATT_WINDOW - 1].date : ORIGIN;
    if (attCutoff !== null && cutoff >= attCutoff) return; // already covers the window
    attUnsub?.();
    attCutoff = cutoff;
    s.attendanceFrom = cutoff;
    attUnsub = backend.watchCollection(
      'attendance',
      { where: [['date', '>=', cutoff]] },
      (docs) => {
        s.attendance = docs;
        s.attIndex = buildAttendanceIndex(docs);
        s.loaded.attendance = true;
        derivePending();
        emit();
      },
      onDataError,
    );
  }

  // Finance is read only by administrators (firestore.rules: reads included), so its listeners start only for them.
  function stopFinance() {
    finSubs.forEach((u) => u());
    finSubs = [];
  }
  const onFinanceError = (err) => {
    console.error('finance listener error', err);
    s.financeError = err?.code || 'error';
    emit();
  };
  function ensureFinance() {
    if (!s.can.finance) {
      if (finSubs.length || s.ledger.length || s.financeConfig) {
        stopFinance();
        Object.assign(s, { ledger: [], plans: [], financeConfig: null, financeError: null });
        s.loaded.ledger = s.loaded.plans = s.loaded.config = false;
      }
      return;
    }
    if (finSubs.length) return;
    s.financeError = null;
    finSubs.push(
      backend.watchCollection('ledger', {}, (docs) => {
        s.ledger = docs;
        s.loaded.ledger = true;
        s.financeError = null;
        derivePending();
        emit();
      }, onFinanceError),
      backend.watchCollection('duesPlans', {}, (docs) => {
        s.plans = docs;
        s.loaded.plans = true;
        derivePending();
        emit();
      }, onFinanceError),
      backend.watchDoc('financeConfig/main', (doc, meta) => {
        if (!doc && meta?.fromCache) return; // not downloaded yet: wait for the server before offering "set up"
        s.financeConfig = doc;
        s.loaded.config = true;
        derivePending();
        emit();
      }, onFinanceError),
    );
  }

  function startData() {
    dataStarted = true;
    subs.push(
      backend.watchCollection('staff', {}, (docs) => {
        s.staff = docs;
        s.loaded.staff = true;
        emit();
      }, onDataError),
      backend.watchCollection('members', {}, (docs) => {
        s.members = docs;
        deriveMembers();
        s.loaded.members = true;
        derivePending();
        emit();
      }, onDataError),
      backend.watchCollection('meetings', { orderBy: ['date', 'desc'], limit: 40 }, (docs) => {
        s.meetings = docs;
        s.loaded.meetings = true;
        derivePending();
        ensureAttendanceWatch();
        emit();
      }, onDataError),
    );
  }

  // The service document (name, card lines, pause, settings) and its logo. Started once the person is let in.
  function startServiceDocs() {
    if (!open || open.docsStarted) return;
    const own = open;
    own.docsStarted = true;
    docSubs.push(
      backend.watchDoc(
        '',
        (doc, meta) => {
          if (open !== own || (!doc && meta?.fromCache)) return; // "not downloaded yet" is not an answer
          s.service = doc;
          s.settings = { ...DEFAULT_SETTINGS, ...(doc?.settings || {}) };
          s.loaded.service = true;
          evaluate();
          emit();
        },
        onDataError,
      ),
      backend.watchDoc(
        'branding/main',
        (doc, meta) => {
          if (open !== own || (!doc && meta?.fromCache)) return;
          s.logo = doc?.logo || null;
          emit();
        },
        () => {}, // the logo is optional: a failure just leaves the default one
      ),
    );
  }

  // Called whenever something that decides "may this person work in this service now?" changes.
  function evaluate() {
    if (!open || !s.user) return;
    if (s.owner) {
      s.me = ownerMe();
      s.can = can('admin', { owner: true });
    } else {
      const staff = open.staff;
      if (staff === undefined) return; // not heard yet
      if (staff === null) {
        if (open.tentative) return; // the identity is still unknown: another service may turn up
        return deny('not-listed');
      }
      if (staff.active === false) return deny('disabled');
      s.me = { ...staff, email: s.user.email, name: staff.name || s.user.name || s.user.email, photo: s.user.photo };
      s.can = can(staff.role);
    }
    startServiceDocs();
    if (!s.loaded.service) return; // wait for the service document (from the cache or the server)
    s.deniedReason = null;
    clearTimeout(slowTimer);
    if (s.service?.paused === true && !s.owner) return enterPaused();
    if (!dataStarted) startData();
    ensureFinance();
    s.phase = 'ready';
    emit();
  }

  function armSlowTimer() {
    clearTimeout(slowTimer);
    s.checkingSlow = false;
    slowTimer = setTimeout(() => {
      if (s.phase === 'checking') {
        s.checkingSlow = true;
        emit();
      }
    }, 8000);
  }

  function closeService() {
    gateSub?.();
    gateSub = null;
    stopDocs();
    stopData();
    open = null;
    s.serviceId = null;
    backend.useService(null);
    resetData();
  }

  // Opens a service for the person who is signed in: a member (his team entry is the door) or the owner (always let in).
  function enterService(id, { tentative = false } = {}) {
    if (open?.id === id) {
      open.tentative = tentative;
      evaluate();
      return;
    }
    closeService();
    const own = (open = { id, tentative, staff: undefined, docsStarted: false });
    s.serviceId = id;
    s.phase = 'checking';
    s.deniedReason = null;
    backend.useService(id);
    remember(s.user.email, id);
    armSlowTimer();
    if (!s.owner) {
      gateSub = backend.watchDoc(
        `staff/${s.user.email}`,
        (doc, meta) => {
          if (open !== own || (!doc && meta?.fromCache)) return; // "not downloaded yet" is not an answer: wait for the server
          own.staff = doc;
          evaluate();
        },
        (err) => {
          if (open !== own) return;
          if (err?.code === 'permission-denied') {
            own.staff = null;
            evaluate();
          } else fail(err);
        },
      );
    }
    emit();
    if (s.owner) evaluate();
  }

  // The owner's home: the list of all services (no service is open).
  function goPlatform() {
    if (s.phase === 'platform' && !open) return;
    closeService();
    s.me = ownerMe();
    s.can = can('admin', { owner: true });
    s.deniedReason = null;
    clearTimeout(slowTimer);
    s.phase = 'platform';
    emit();
  }

  // A person who belongs to several services picks one.
  function goChoose() {
    if (s.phase === 'choose') return;
    closeService();
    s.me = null;
    s.can = can(null);
    clearTimeout(slowTimer);
    s.phase = 'choose';
    emit();
    const ids = s.memberships.map((m) => m.id);
    Promise.all(ids.map((id) => backend.getRootDoc(`services/${id}`).catch(() => null))).then((docs) => {
      if (s.phase !== 'choose') return;
      s.choices = ids.map((id, i) => ({ id, name: docs[i]?.name || id, paused: docs[i]?.paused === true }));
      emit();
    });
  }

  function startPlatform() {
    if (platSubs.length) return;
    platSubs.push(
      backend.watchRootCollection(
        'services',
        (docs) => {
          s.services = docs;
          s.loaded.services = true;
          s.servicesError = null;
          derivePending();
          emit();
        },
        (err) => {
          console.error('services list error', err);
          s.servicesError = err?.code || 'error';
          emit();
        },
      ),
    );
  }

  function applyLanding(t) {
    if (t.kind === 'wait') return;
    s.owner = who.owner === true;
    if (s.owner) startPlatform();
    if (t.kind === 'platform') return goPlatform();
    if (t.kind === 'choose') return goChoose();
    if (t.kind === 'denied') return deny('not-listed');
    enterService(t.id, { tentative: !!t.tentative });
  }

  // Decides again where the person lands. Once he is somewhere (a service or the owner's home) later answers do not move him.
  function resolve() {
    if (!s.user || ['ready', 'paused', 'platform'].includes(s.phase)) return;
    applyLanding(decideLanding({ owner: who.owner, members: who.members, defaultId: config.serviceId, remembered: remembered(s.user.email), graceOver: who.graceOver, slow: who.slow }));
  }

  function onIdentity() {
    if (!s.user) return;
    if (who.owner === null && who.members?.length && !graceTimer) {
      graceTimer = setTimeout(() => {
        who.graceOver = true;
        onIdentity();
      }, s.online ? GRACE_ONLINE_MS : GRACE_OFFLINE_MS);
    }
    // The owner answer differs from what the session was built with (it came late, or the person was made owner): start over.
    if (['ready', 'paused', 'platform', 'choose', 'denied'].includes(s.phase) && who.owner !== null && who.owner !== s.owner) return beginSession(s.user);
    resolve();
  }

  function endIdentity() {
    idSubs.forEach((u) => u());
    idSubs = [];
    platSubs.forEach((u) => u());
    platSubs = [];
    clearTimeout(graceTimer);
    graceTimer = null;
    clearTimeout(legacyTimer);
    legacyTimer = null;
    clearTimeout(slowTimer);
  }

  function beginSession(user) {
    endIdentity();
    closeService();
    who = freshWho();
    Object.assign(s, { user, me: null, can: can(null), owner: false, memberships: [], services: [], servicesError: null, choices: [], phase: 'checking', authError: null, deniedReason: null });
    s.loaded.services = false;
    armSlowTimer();
    legacyTimer = setTimeout(() => {
      who.slow = true;
      resolve();
    }, LEGACY_AFTER_MS);
    emit();
    idSubs.push(
      backend.watchRootDoc(
        `owners/${user.email}`,
        (doc, meta) => {
          if (doc) who.owner = true;
          else if (meta?.fromCache) return; // "not downloaded yet" is not an answer
          else who.owner = false;
          onIdentity();
        },
        () => {
          who.owner = false; // rules that do not know owners (an installation that predates the platform)
          onIdentity();
        },
      ),
      backend.watchRootCollection(
        membershipsPath(user.email),
        (docs, meta) => {
          if (docs.length) who.members = docs.map((d) => d.id);
          else if (meta?.fromCache) return;
          else who.members = [];
          s.memberships = docs;
          onIdentity();
        },
        () => {
          who.members = []; // same: no login index on the server yet
          s.memberships = [];
          onIdentity();
        },
      ),
    );
  }

  function endSession() {
    endIdentity();
    closeService();
    Object.assign(s, { user: null, me: null, can: can(null), owner: false, memberships: [], services: [], servicesError: null, choices: [], phase: 'signed-out' });
    s.loaded.services = false;
    emit();
  }

  // ---------- writes ----------
  const now = () => Date.now();
  const need = () => {
    if (!s.me || !s.serviceId) throw new Error('not-signed-in');
    return s.me;
  };
  const OWNER_ONLY = { ok: false, error: 'هذه العملية لمالك المنصة فقط' };
  /** The login-index write that goes with a team entry: "this e-mail belongs to this service". */
  const membershipOp = (email, serviceId = s.serviceId) => ({
    op: 'set',
    path: membershipPath(email, serviceId),
    data: { email, serviceId, updatedAt: now(), updatedBy: s.me.email },
  });
  const audit = () => ({ by: need().email, byName: s.me.name || s.me.email });
  const write = (promise, what) => {
    Promise.resolve(promise).catch((e) => {
      console.error(what, e);
      s.onWriteError?.(e, what);
    });
    return promise;
  };

  // ---------- finance writes ----------
  // Every finance change travels in ONE batch with its change-log entry, so the log can never miss a change
  // and a rejected change leaves no half-written trace. Entries are stamped with the editor's e-mail.
  const FIN_DENIED = { ok: false, error: 'الماليات للإدارة فقط' };
  const FIN_NOT_READY = { ok: false, error: 'اضبط إعدادات الماليات أولاً (المبلغ الشهري وشهر البداية)' };
  const plain = (doc) => Object.fromEntries(Object.entries(doc).filter(([k, v]) => k !== 'id' && !k.startsWith('_') && v !== undefined));
  const servantName = (id) => s.byId.get(id)?.name || '';
  function logOp({ entryId, kind, action, summary, before = null, after = null }) {
    return {
      op: 'set',
      collection: 'ledgerLog',
      id: backend.newId('ledgerLog'),
      data: { entryId, kind, action, summary: String(summary).slice(0, 400), before, after, ...audit(), at: now(), ts: backend.serverTimestamp() },
    };
  }
  // Ops come in (change, log) pairs and the batch size is even, so a pair is never split across two batches.
  function sendFinance(ops, what) {
    for (let i = 0; i < ops.length; i += RULES_SAFE_BATCH) write(backend.batch(ops.slice(i, i + RULES_SAFE_BATCH)), what);
  }
  function addSingle(type, input, what) {
    need();
    if (!s.can.finance) return FIN_DENIED;
    const { value, errors } = cleanEntry(input, type, { servantName });
    if (value.memberId && !s.byId.get(value.memberId)) errors.member = 'اختر الخادم من القائمة';
    if (hasErrors(errors)) return { ok: false, errors };
    const id = backend.newId('ledger');
    const doc = { ...value, createdAt: now(), createdBy: s.me.email };
    sendFinance([{ op: 'set', collection: 'ledger', id, data: doc }, logOp({ entryId: id, kind: type, action: 'create', summary: describeEntry(doc), after: doc })], what);
    return { ok: true, id, doc: { ...doc, id } };
  }

  function newQrToken() {
    for (let i = 0; i < 10; i++) {
      const t = randomToken(12);
      if (!s.byQr.has(t)) return t;
    }
    throw new Error('qr-token-collision');
  }

  /**
   * Writes that give a team member a servant profile (the record that appears in attendance and in the monthly dues):
   *  - 'exists'  a servant profile with this e-mail is already there, nothing to write;
   *  - 'linked'  a servant with the same name and no e-mail yet is reused, only its e-mail is filled in;
   *  - 'created' a new servant profile (with its own QR code);
   *  - 'invalid' the name is too short to make a profile (errors say why).
   * `claimed` collects the ids reused so far when several accounts are handled in one go.
   */
  function servantProfileOps({ email, name, phone = '' }, claimed = new Set()) {
    const mine = s.members.find((m) => m.kind === 'servant' && m.email === email);
    if (mine) return { status: 'exists', id: mine.id, ops: [] };
    const key = normalizeArabic(name);
    const sameName = key ? s.members.find((m) => m.kind === 'servant' && !m.email && !claimed.has(m.id) && normalizeArabic(m.name) === key) : null;
    if (sameName) {
      claimed.add(sameName.id); // another account in the same run must not take this profile too
      return { status: 'linked', id: sameName.id, ops: [{ op: 'update', collection: 'members', id: sameName.id, data: { email, updatedAt: now(), updatedBy: s.me.email } }] };
    }
    const { value, errors } = cleanMemberInput({ kind: 'servant', name, phone, email }, { requirePhone: false, today: s.today });
    if (hasErrors(errors)) return { status: 'invalid', errors, ops: [] };
    const id = backend.newId('members');
    const doc = { ...value, qr: newQrToken(), createdAt: now(), createdBy: s.me.email, updatedAt: now(), updatedBy: s.me.email };
    return { status: 'created', id, ops: [{ op: 'set', collection: 'members', id, data: doc }] };
  }

  const actions = {
    // --- members ---
    findDuplicates(input, excludeId = null) {
      const phone = normalizePhone(input.phone).value;
      const name = normalizeArabic(input.name);
      return s.members.filter((m) => m.id !== excludeId && ((phone && m.phone === phone) || (name && normalizeArabic(m.name) === name)));
    },

    /** Validates and creates a person. Returns { ok, errors } or { ok: true, id }. */
    addMember(input, { requirePhone = true } = {}) {
      need();
      const { value, errors } = cleanMemberInput(input, { requirePhone, today: s.today });
      if (value.kind === 'servant' && !s.can.createServantProfile) errors.kind = 'غير مسموح';
      if (hasErrors(errors)) return { ok: false, errors };
      const id = backend.newId('members');
      const doc = { ...value, qr: newQrToken(), createdAt: now(), createdBy: s.me.email, updatedAt: now(), updatedBy: s.me.email };
      if (!s.can.assignServant) doc.assignedTo = null;
      write(backend.set('members', id, doc), 'addMember');
      return { ok: true, id };
    },

    updateMember(id, input) {
      need();
      const old = s.byId.get(id);
      if (!old) return { ok: false, errors: { name: 'غير موجود' } };
      const { value, errors } = cleanMemberInput({ ...old, ...input }, { today: s.today });
      if (hasErrors(errors)) return { ok: false, errors };
      write(backend.update('members', id, { ...value, updatedAt: now(), updatedBy: s.me.email }), 'updateMember');
      return { ok: true, id };
    },

    setMemberStatus(id, status) {
      need();
      write(backend.update('members', id, { status, updatedAt: now(), updatedBy: s.me.email }), 'setMemberStatus');
    },

    regenerateQr(id) {
      need();
      write(backend.update('members', id, { qr: newQrToken(), updatedAt: now(), updatedBy: s.me.email }), 'regenerateQr');
    },

    deleteMember(id) {
      need();
      return write(backend.remove('members', id), 'deleteMember');
    },

    /**
     * Bulk-creates people from an imported list (one write batch per 400 rows). Rows that fail
     * validation are skipped and reported, never half-written. Returns { created, skipped:[{index,errors}] }.
     */
    importMembers(inputs) {
      need();
      const used = new Set(s.byQr.keys());
      const ops = [];
      const skipped = [];
      inputs.forEach((input, index) => {
        const { value, errors } = cleanMemberInput(input, { requirePhone: false, today: s.today });
        if (value.kind === 'servant' && !s.can.createServantProfile) errors.kind = 'غير مسموح';
        if (hasErrors(errors)) return skipped.push({ index, errors });
        let qr;
        do qr = randomToken(12);
        while (used.has(qr));
        used.add(qr);
        const doc = { ...value, qr, createdAt: now(), createdBy: s.me.email, updatedAt: now(), updatedBy: s.me.email };
        if (!s.can.assignServant) doc.assignedTo = null;
        ops.push({ op: 'set', collection: 'members', id: backend.newId('members'), data: doc });
      });
      for (let i = 0; i < ops.length; i += RULES_SAFE_BATCH) write(backend.batch(ops.slice(i, i + RULES_SAFE_BATCH)), 'importMembers');
      return { created: ops.length, skipped };
    },

    // --- attendance ---
    attendanceOf(meetingId) {
      return s.attendance.filter((a) => a.meetingId === meetingId).sort((a, b) => (b.at || 0) - (a.at || 0));
    },

    /** state: 'present' | 'excused'. Returns { status: 'created'|'updated'|'duplicate'|'error', member, record? } */
    markAttendance({ meetingId, memberId, state = 'present', method = 'manual' }) {
      need();
      const meeting = s.meetings.find((m) => m.id === meetingId);
      const member = s.byId.get(memberId);
      if (!meeting || meeting.status === 'cancelled' || !member) return { status: 'error', member };
      const key = attKey(meetingId, memberId);
      const existing = s.attIndex.get(key);
      if (existing && existing.state === state) return { status: 'duplicate', member, record: existing };
      const doc = { meetingId, memberId, date: meeting.date, state, method, ...audit(), at: now(), ts: backend.serverTimestamp() };
      write(backend.set('attendance', key, doc), 'markAttendance');
      // Reflect it immediately for the next scan (the listener confirms it a moment later).
      s.attIndex = new Map(s.attIndex).set(key, { ...doc, id: key, _pending: true });
      s.attendance = [...s.attendance.filter((a) => a.id !== key), { ...doc, id: key, _pending: true }];
      derivePending();
      emit();
      return { status: existing ? 'updated' : 'created', member, record: doc };
    },

    markByQr(meetingId, payload) {
      const token = parseQrPayload(payload, config.qrPrefix);
      if (!token) return { status: 'foreign' };
      const member = s.byQr.get(token);
      if (!member) return { status: 'unknown' };
      if (member.status === 'moved') return { status: 'moved', member }; // his card still works in the service he moved to, not here
      return actions.markAttendance({ meetingId, memberId: member.id, state: 'present', method: 'qr' });
    },

    unmarkAttendance(meetingId, memberId) {
      need();
      const key = attKey(meetingId, memberId);
      write(backend.remove('attendance', key), 'unmarkAttendance');
      s.attIndex = new Map(s.attIndex);
      s.attIndex.delete(key);
      s.attendance = s.attendance.filter((a) => a.id !== key);
      emit();
    },

    // --- follow-up ---
    addFollowUp(memberId, { type = 'call', date, outcome = 'reached', summary = '', nextAt = null }) {
      need();
      const member = s.byId.get(memberId);
      if (!member) return { ok: false };
      const errors = {};
      if (!isValidISO(date)) errors.date = 'اختر تاريخ التواصل';
      if (nextAt && !isValidISO(nextAt)) errors.nextAt = 'تاريخ غير صحيح';
      if (hasErrors(errors)) return { ok: false, errors };
      const id = backend.newId('followups');
      const doc = { memberId, memberName: member.name, type, date, outcome, summary: String(summary).trim().slice(0, 2000), nextAt: nextAt || null, ...audit(), at: now(), ts: backend.serverTimestamp() };
      const ops = [{ op: 'set', collection: 'followups', id, data: doc }];
      // The member card keeps only the latest contact (so lists need no extra queries).
      if (!member.fu?.lastDate || date >= member.fu.lastDate) {
        const fu = { lastDate: date, lastBy: s.me.name, lastOutcome: outcome, lastType: type, nextAt: nextAt || null, needsAction: outcome === 'needs_action' };
        ops.push({ op: 'update', collection: 'members', id: memberId, data: { fu } });
      }
      write(backend.batch(ops), 'addFollowUp');
      return { ok: true, id, doc: { ...doc, id } };
    },

    /** Attendance + follow-up history of one person (fetched on demand, newest first). */
    async loadHistory(memberId) {
      const [att, fus] = await Promise.all([
        backend.getCollection('attendance', { where: [['memberId', '==', memberId]] }),
        backend.getCollection('followups', { where: [['memberId', '==', memberId]] }),
      ]);
      return {
        attendance: att.sort((a, b) => b.date.localeCompare(a.date)),
        followups: fus.sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0)),
      };
    },

    // --- meetings ---
    currentMeeting() {
      const live = s.meetings.filter((m) => m.status !== 'cancelled');
      return live.find((m) => m.date === s.today) || live.filter((m) => m.date < s.today).sort((a, b) => b.date.localeCompare(a.date))[0] || null;
    },
    /** Meetings whose attendance is loaded (the ones the attendance screen may work on). */
    selectableMeetings() {
      return s.meetings.filter((m) => m.date >= (attCutoff ?? ORIGIN) && m.date <= addDays(s.today, 7)).sort((a, b) => b.date.localeCompare(a.date));
    },

    createMeeting({ date, type = 'regular', title = '', audience, countsForAbsence }) {
      need();
      if (!isValidISO(date)) return { ok: false, error: 'التاريخ غير صحيح' };
      const id = `${date}_${type}`;
      const existing = s.meetings.find((m) => m.id === id);
      if (existing) return { ok: true, id, existed: true };
      const doc = {
        date,
        type,
        title: String(title).trim().slice(0, 120),
        audience: audience || (type === 'servants' ? 'servants' : 'all'),
        countsForAbsence: countsForAbsence ?? MEETING_COUNTS_DEFAULT[type] ?? false,
        status: 'open',
        createdAt: now(),
        createdBy: s.me.email,
      };
      write(backend.set('meetings', id, doc), 'createMeeting');
      return { ok: true, id };
    },

    updateMeeting(id, patch) {
      need();
      write(backend.update('meetings', id, { ...patch, updatedAt: now(), updatedBy: s.me.email }), 'updateMeeting');
    },

    /** Creates a regular meeting for the next `weeks` occurrences of `weekday` (skips existing ones). */
    scheduleWeekly({ weekday, weeks }) {
      need();
      const first = nextWeekdayOnOrAfter(s.today, weekday);
      const count = Math.min(Math.max(1, Math.floor(Number(weeks)) || 1), 12); // the app keeps the latest 40 meetings in view
      const ops = [];
      for (let i = 0; i < count; i++) {
        const date = addDays(first, 7 * i);
        const id = `${date}_regular`;
        if (s.meetings.some((m) => m.id === id)) continue;
        ops.push({ op: 'set', collection: 'meetings', id, data: { date, type: 'regular', title: '', audience: 'all', countsForAbsence: true, status: 'open', createdAt: now(), createdBy: s.me.email } });
      }
      for (let i = 0; i < ops.length; i += RULES_SAFE_BATCH) write(backend.batch(ops.slice(i, i + RULES_SAFE_BATCH)), 'scheduleWeekly');
      return { created: ops.length };
    },

    // --- team & settings ---
    /**
     * Adds or edits a team member (a person who may sign in). With `createServant`, a NEW member also gets a servant
     * profile in the same batch, so they show up in attendance and in the monthly dues from the first day.
     * Returns { ok: true, profile } (profile: 'none' | 'created' | 'linked' | 'exists') or { ok: false, error, errors }.
     */
    saveStaff({ email, name, role, active = true, createServant = false, phone = '' }) {
      need();
      if (!s.can.manageTeam) return { ok: false, error: 'إدارة الفريق للإدارة فقط' };
      const e = String(email || '').trim().toLowerCase();
      if (!EMAIL_RE.test(e)) return { ok: false, error: 'البريد الإلكتروني غير صحيح' };
      if (e === s.me.email && (role !== 'admin' || !active)) return { ok: false, error: 'لا يمكنك تقليل صلاحياتك أو إيقاف حسابك' };
      const existing = s.staff.find((x) => x.id === e);
      const cleanName = String(name || '').trim().slice(0, 120);
      const data = { email: e, name: cleanName, role: role === 'admin' ? 'admin' : 'servant', active: !!active };
      if (!existing) Object.assign(data, { addedBy: s.me.email, createdAt: now() });
      const ops = [{ op: 'set', collection: 'staff', id: e, data, merge: true }];
      if (!existing) ops.push(membershipOp(e)); // the login index: it is how this person's phone finds the service
      let profile = 'none';
      if (createServant && !existing) {
        const made = servantProfileOps({ email: e, name: cleanName, phone });
        if (made.status === 'invalid') return { ok: false, error: made.errors.name || made.errors.phone, errors: made.errors };
        profile = made.status;
        ops.push(...made.ops);
      }
      write(ops.length > 1 ? backend.batch(ops) : backend.set('staff', e, data, { merge: true }), 'saveStaff');
      return { ok: true, profile };
    },

    /** Gives an existing team member a servant profile (see servantProfileOps). Returns { ok, profile, id }. */
    createServantProfile(email) {
      need();
      if (!s.can.createServantProfile) return { ok: false, error: 'غير مسموح' };
      const e = String(email || '').trim().toLowerCase();
      const member = s.staff.find((x) => x.id === e);
      if (!member) return { ok: false, error: 'هذا الحساب ليس في الفريق' };
      const made = servantProfileOps({ email: e, name: member.name });
      if (made.status === 'invalid') return { ok: false, error: 'اكتب اسم هذا الحساب في الفريق أولاً (حرفان على الأقل)', errors: made.errors };
      if (made.ops.length) write(backend.batch(made.ops), 'createServantProfile');
      return { ok: true, profile: made.status, id: made.id };
    },

    /** Gives every team member who has no servant profile one, in as few batches as possible. Accounts without a usable name are skipped. */
    createMissingServantProfiles() {
      need();
      if (!s.can.createServantProfile) return { ok: false, error: 'غير مسموح' };
      const claimed = new Set();
      const ops = [];
      const out = { ok: true, created: 0, linked: 0, skipped: 0 };
      for (const member of s.staff) {
        const made = servantProfileOps({ email: member.id, name: member.name }, claimed);
        if (made.status === 'invalid') out.skipped++;
        else if (made.status === 'created') out.created++;
        else if (made.status === 'linked') out.linked++;
        ops.push(...made.ops);
      }
      for (let i = 0; i < ops.length; i += RULES_SAFE_BATCH) write(backend.batch(ops.slice(i, i + RULES_SAFE_BATCH)), 'createMissingServantProfiles');
      return out;
    },

    removeStaff(email) {
      need();
      if (email === s.me.email) return { ok: false, error: 'لا يمكنك حذف حسابك' };
      write(backend.batch([{ op: 'delete', collection: 'staff', id: email }, { op: 'delete', path: membershipPath(email, s.serviceId) }]), 'removeStaff');
      return { ok: true };
    },

    saveSettings({ name, cardTitle, cardSubtitle, settings }) {
      need();
      const data = { updatedAt: now(), updatedBy: s.me.email };
      const errors = {};
      if (name !== undefined) {
        data.name = String(name).trim().slice(0, 120);
        if (data.name.length < 2) errors.name = 'اكتب اسم الخدمة (حرفان على الأقل)';
      }
      if (cardTitle !== undefined) data.cardTitle = String(cardTitle).trim().slice(0, 80);
      if (cardSubtitle !== undefined) data.cardSubtitle = String(cardSubtitle).trim().slice(0, 80);
      if (hasErrors(errors)) return { ok: false, errors };
      if (settings) data.settings = { ...s.settings, ...settings };
      write(backend.setService(data), 'saveSettings');
      return { ok: true };
    },

    // --- platform: services (the owner; firestore.rules enforces it as well) ---
    /** Opens a service: the owner any service, everybody else only one of his own. */
    openService(id) {
      if (!s.user) return { ok: false };
      if (!s.owner && !s.memberships.some((m) => m.id === id)) return { ok: false, error: 'هذه الخدمة ليست من خدماتك' };
      enterService(id);
      return { ok: true };
    },

    /** Back to the owner's home (or to the list of services for a person who belongs to several). */
    leaveService() {
      if (!s.user) return;
      remember(s.user.email, null);
      if (s.owner) goPlatform();
      else if (s.memberships.length > 1) goChoose();
    },

    /**
     * Makes a new service, together with its first administrator when an e-mail is given (one batch: the service, the team
     * entry and the login-index entry). Returns { ok, id } or { ok: false, errors }.
     */
    createService({ id, name, cardTitle = '', cardSubtitle = '', adminEmail = '', adminName = '' }) {
      if (!s.can.owner || !s.user) return OWNER_ONLY;
      const sid = String(id ?? '').trim();
      const errors = {};
      const idProblem = checkServiceId(sid);
      if (idProblem) errors.id = idProblem;
      else if (s.services.some((x) => x.id === sid)) errors.id = 'هذا المعرّف مستخدم لخدمة أخرى';
      const cleanName = String(name ?? '').trim().slice(0, 120);
      if (cleanName.length < 2) errors.name = 'اكتب اسم الخدمة (حرفان على الأقل)';
      const email = String(adminEmail ?? '').trim().toLowerCase();
      if (email && !EMAIL_RE.test(email)) errors.adminEmail = 'البريد الإلكتروني غير صحيح';
      if (hasErrors(errors)) return { ok: false, errors };
      const by = s.me.email;
      const title = String(cardTitle ?? '').trim().slice(0, 80) || cleanName.slice(0, 80); // a card with an empty title looks unfinished: the name is the default
      const ops = [
        {
          op: 'set',
          path: `services/${sid}`,
          data: { name: cleanName, cardTitle: title, cardSubtitle: String(cardSubtitle ?? '').trim().slice(0, 80), settings: {}, createdAt: now(), createdBy: by },
        },
      ];
      if (email) {
        ops.push(
          { op: 'set', path: `services/${sid}/staff/${email}`, data: { email, name: String(adminName ?? '').trim().slice(0, 120), role: 'admin', active: true, addedBy: by, createdAt: now() } },
          { op: 'set', path: membershipPath(email, sid), data: { email, serviceId: sid, updatedAt: now(), updatedBy: by } },
        );
      }
      write(backend.batch(ops), 'createService');
      return { ok: true, id: sid };
    },

    /** The pause button: while paused the service's own people see "under repair" and nothing else. The owner still works in it. */
    setServicePaused(id, paused, note = '') {
      if (!s.can.owner || !s.user) return OWNER_ONLY;
      if (id !== s.serviceId && !s.services.some((x) => x.id === id)) return { ok: false, error: 'الخدمة غير موجودة' };
      const by = s.me.email;
      const data = paused
        ? { paused: true, pauseNote: String(note ?? '').trim().slice(0, 500), pausedAt: now(), pausedBy: by, updatedAt: now(), updatedBy: by }
        : { paused: false, pauseNote: '', pausedAt: null, pausedBy: '', updatedAt: now(), updatedBy: by };
      write(backend.batch([{ op: 'set', path: `services/${id}`, data, merge: true }]), 'setServicePaused');
      return { ok: true };
    },

    /** Name and the two card lines of a service: the owner changes any service, an administrator his own. */
    saveServiceIdentity(id, { name, cardTitle, cardSubtitle }) {
      if (!s.me) return { ok: false, error: 'غير مسموح' };
      if (!(s.can.owner || (id === s.serviceId && s.can.manageSettings))) return { ok: false, error: 'غير مسموح' };
      const data = { updatedAt: now(), updatedBy: s.me.email };
      const errors = {};
      if (name !== undefined) {
        data.name = String(name).trim().slice(0, 120);
        if (data.name.length < 2) errors.name = 'اكتب اسم الخدمة (حرفان على الأقل)';
      }
      if (cardTitle !== undefined) data.cardTitle = String(cardTitle).trim().slice(0, 80);
      if (cardSubtitle !== undefined) data.cardSubtitle = String(cardSubtitle).trim().slice(0, 80);
      if (hasErrors(errors)) return { ok: false, errors };
      write(backend.batch([{ op: 'set', path: `services/${id}`, data, merge: true }]), 'saveServiceIdentity');
      return { ok: true };
    },

    /** The service logo: an image the app has already shrunk to a small data address (see checkLogo). `null` removes it. */
    saveLogo(id, dataUrl) {
      if (!s.me) return { ok: false, error: 'غير مسموح' };
      if (!(s.can.owner || (id === s.serviceId && s.can.manageSettings))) return { ok: false, error: 'غير مسموح' };
      const path = `services/${id}/branding/main`;
      if (dataUrl === null) {
        write(backend.batch([{ op: 'delete', path }]), 'removeLogo');
        return { ok: true };
      }
      const problem = checkLogo(dataUrl);
      if (problem) return { ok: false, error: problem };
      write(backend.batch([{ op: 'set', path, data: { logo: dataUrl, updatedAt: now(), updatedBy: s.me.email } }]), 'saveLogo');
      return { ok: true };
    },

    /**
     * Moves people of the open service to another service (the platform owner only; see lib/transfer.js for what a move does).
     * One batch per two people, each holding the new record and the "moved" mark, so a person is never lost or listed twice half-way.
     * Returns { ok, moved, skipped, toName } or { ok: false, error }.
     */
    transferMembers(ids, toId) {
      if (!s.can.owner || !s.user) return OWNER_ONLY;
      need();
      const to = s.services.find((x) => x.id === toId);
      if (!to) return { ok: false, error: 'اختر الخدمة التي سينتقلون إليها' };
      const people = (ids || []).map((id) => s.byId.get(id)).filter(Boolean);
      const plan = planTransfer(people, { fromId: s.serviceId, fromName: s.service?.name || config.serviceName, toId, toName: to.name, by: s.me.email, nowMs: now(), today: s.today });
      if (!plan.ok) return plan;
      for (const ops of plan.batches) write(backend.batch(ops), 'transferMembers');
      return { ok: true, moved: plan.moved, skipped: plan.skipped, toName: to.name };
    },

    /**
     * Completes the login index (the platform owner only): reads the team of every service and writes the index entry of everybody
     * who has none, so that person's phone finds the service. Entries that exist are left alone and nothing is deleted.
     * Unlike the other writes this one waits for the server, because the report ("3 entries were missing") is the point of it.
     * `waitMs` is how long a batch may wait for the server before the connection is called dropped (tests shorten it).
     * Returns { ok, services, people, checked, repaired, skipped } or { ok: false, error }.
     */
    async rebuildLoginIndex({ waitMs = REPAIR_WAIT_MS } = {}) {
      if (!s.can.owner || !s.user) return OWNER_ONLY;
      const by = s.me.email;
      try {
        const teams = await Promise.all(s.services.map(async (x) => (await backend.getRootCollection(`services/${x.id}/staff`)).map((d) => ({ serviceId: x.id, id: d.id }))));
        const staff = teams.flat();
        const people = [...new Set(staff.map((x) => x.id).filter(isIndexable))];
        const indexed = new Set();
        for (let i = 0; i < people.length; i += 10) {
          const part = await Promise.all(people.slice(i, i + 10).map(async (email) => (await backend.getRootCollection(membershipsPath(email))).map((d) => indexKey(email, d.id))));
          for (const keys of part) for (const key of keys) indexed.add(key);
        }
        const plan = planIndexRepair({ staff, indexed, by, nowMs: now() });
        for (let i = 0; i < plan.ops.length; i += RULES_SAFE_BATCH) await withTimeout(backend.batch(plan.ops.slice(i, i + RULES_SAFE_BATCH)), waitMs);
        return { ok: true, services: s.services.length, people: people.length, checked: plan.checked, repaired: plan.missing.length, skipped: plan.skipped.length };
      } catch (e) {
        console.error('rebuildLoginIndex', e);
        if (e?.code === 'timeout') return { ok: false, error: 'انقطع الاتصال أثناء الحفظ. ستُكتب الأسطر الناقصة عند عودة الإنترنت، وبعدها افحص مرة أخرى للتأكد.' };
        if (e?.code === 'permission-denied') return { ok: false, error: 'لا تملك صلاحية القراءة أو الكتابة المطلوبة' };
        return { ok: false, error: 'تعذّر إكمال الفحص. تأكد من الاتصال بالإنترنت ثم حاول مرة أخرى.' };
      }
    },

    /** The logo stored for a service, read once (the owner's edit sheet shows the logo of a service he has not opened). Null when there is none or it cannot be read. */
    async loadLogo(id) {
      if (!s.user) return null;
      if (id === s.serviceId && s.loaded.service) return s.logo;
      try {
        return (await backend.getRootDoc(`services/${id}/branding/main`))?.logo || null;
      } catch (_) {
        return null;
      }
    },

    // --- finance (administrators only; firestore.rules enforces it as well) ---
    /** First call sets finance up; later calls change it. `amount` applies from `fromMonth` onward (earlier months keep theirs). */
    saveFinanceConfig({ amount, fromMonth, startMonth, openingBalance }) {
      need();
      if (!s.can.finance) return FIN_DENIED;
      if (!s.loaded.config) return { ok: false, error: 'انتظر حتى يكتمل تحميل الماليات ثم أعد المحاولة' };
      const old = s.financeConfig;
      const { value, errors } = cleanConfig({ defaultAmount: amount, startMonth, openingBalance });
      if (hasErrors(errors)) return { ok: false, errors };
      let defaultAmount = value.defaultAmount;
      let changes = [];
      const notes = [];
      if (old) {
        defaultAmount = Number(old.defaultAmount);
        changes = old.changes || [];
        const from = fromMonth || monthOf(s.today);
        if (defaultAmountFor(old, from) !== value.defaultAmount) {
          const next = setDefaultAmount(old, value.defaultAmount, from);
          if (next.changes.length > MAX_AMOUNT_CHANGES) return { ok: false, errors: { defaultAmount: 'عدد تغييرات المبلغ كبير، احذف بعضها أولاً' } };
          notes.push(`المبلغ الشهري: ${formatMoney(defaultAmountFor(old, from))} ← ${formatMoney(value.defaultAmount)} ج.م من ${formatMonthAr(from)}`);
          ({ defaultAmount, changes } = next);
        }
        if (old.startMonth !== value.startMonth) notes.push(`بداية التحصيل: ${formatMonthAr(old.startMonth)} ← ${formatMonthAr(value.startMonth)}`);
        if (Number(old.openingBalance) !== value.openingBalance) notes.push(`الرصيد الافتتاحي: ${formatMoney(old.openingBalance)} ← ${formatMoney(value.openingBalance)} ج.م`);
        if (!notes.length) return { ok: true, unchanged: true };
      }
      const doc = { defaultAmount, changes, startMonth: value.startMonth, openingBalance: value.openingBalance, setupAt: old?.setupAt ?? now(), updatedAt: now(), updatedBy: s.me.email };
      const summary = old
        ? `تعديل إعدادات الماليات: ${notes.join('، ')}`
        : `إعداد الماليات: المبلغ الشهري ${formatMoney(defaultAmount)} ج.م، يبدأ التحصيل من ${formatMonthAr(value.startMonth)}، الرصيد الافتتاحي ${formatMoney(value.openingBalance)} ج.م`;
      sendFinance([{ op: 'set', collection: 'financeConfig', id: 'main', data: doc }, logOp({ entryId: 'main', kind: 'config', action: old ? 'update' : 'create', summary, before: old ? plain(old) : null, after: doc })], 'saveFinanceConfig');
      return { ok: true };
    },

    deleteAmountChange(from) {
      need();
      if (!s.can.finance) return FIN_DENIED;
      const old = s.financeConfig;
      if (!old) return FIN_NOT_READY;
      const doc = { ...plain(old), ...removeAmountChange(old, from), updatedAt: now(), updatedBy: s.me.email };
      sendFinance([{ op: 'set', collection: 'financeConfig', id: 'main', data: doc }, logOp({ entryId: 'main', kind: 'config', action: 'update', summary: `حذف تغيير المبلغ الشهري الذي يبدأ من ${formatMonthAr(from)}`, before: plain(old), after: doc })], 'deleteAmountChange');
      return { ok: true };
    },

    /** One servant's own arrangement (different amount, exemptions, first / last month). Empty = back to the general amount. */
    saveDuesPlan(memberId, input) {
      need();
      if (!s.can.finance) return FIN_DENIED;
      const member = s.byId.get(memberId);
      if (!member || member.kind !== 'servant') return { ok: false, error: 'اختر خادماً' };
      const { value, errors, empty } = cleanPlan(input);
      if (hasErrors(errors)) return { ok: false, errors };
      const old = s.plans.find((p) => p.id === memberId) || null;
      if (empty && !old) return { ok: true, unchanged: true };
      if (empty) {
        sendFinance([{ op: 'delete', collection: 'duesPlans', id: memberId }, logOp({ entryId: memberId, kind: 'plan', action: 'delete', summary: `إلغاء ترتيبات اشتراك ${member.name} (يعود للمبلغ العام)`, before: plain(old) })], 'saveDuesPlan');
        return { ok: true, removed: true };
      }
      const doc = { ...value, updatedAt: now(), updatedBy: s.me.email };
      sendFinance([{ op: 'set', collection: 'duesPlans', id: memberId, data: doc }, logOp({ entryId: memberId, kind: 'plan', action: old ? 'update' : 'create', summary: `ترتيبات اشتراك ${member.name}: ${describePlan(value)}`, before: old ? plain(old) : null, after: doc })], 'saveDuesPlan');
      return { ok: true };
    },

    /**
     * Records a servant's payment. The amount settles months from `month` onward, oldest first: paying less than a month's
     * due leaves that month partial, paying more covers the following months too (one ledger entry per month).
     * Returns { ok, parts: [{ month, amount }] }.
     */
    addPayment({ memberId, month, amount, date, note = '' }, { spread = true } = {}) {
      need();
      if (!s.can.finance) return FIN_DENIED;
      if (!s.financeConfig) return FIN_NOT_READY;
      const member = s.byId.get(memberId);
      const { value, errors } = cleanEntry({ memberId, month, amount, date, note }, 'payment', { servantName });
      if (!member || member.kind !== 'servant') errors.member = 'اختر الخادم من القائمة';
      if (hasErrors(errors)) return { ok: false, errors };
      const plan = s.plans.find((p) => p.id === memberId) || null;
      const config = s.financeConfig;
      const paid = new Map();
      for (const e of s.ledger) if (e.type === 'payment' && e.memberId === memberId) paid.set(e.month, (paid.get(e.month) || 0) + toCents(e.amount));
      const parts = spread
        ? allocatePayment({ amount: value.amount, startMonth: value.month, dueOf: (m) => dueFor({ member, plan, config }, m).amount, paidOf: (m) => fromCents(paid.get(m) || 0) })
        : [{ month: value.month, amount: value.amount }];
      const ops = [];
      const ids = [];
      for (const part of parts) {
        const id = backend.newId('ledger');
        const doc = { ...value, month: part.month, amount: part.amount, createdAt: now(), createdBy: s.me.email };
        ids.push(id);
        ops.push({ op: 'set', collection: 'ledger', id, data: doc }, logOp({ entryId: id, kind: 'payment', action: 'create', summary: describeEntry(doc), after: doc }));
      }
      sendFinance(ops, 'addPayment');
      return { ok: true, ids, parts };
    },

    addDonation: (input) => addSingle('donation', input, 'addDonation'),
    addExpense: (input) => addSingle('expense', input, 'addExpense'),

    /** Edits one entry (its type cannot change). The change log keeps what it was before. */
    updateEntry(id, input) {
      need();
      if (!s.can.finance) return FIN_DENIED;
      const old = s.ledger.find((e) => e.id === id);
      if (!old) return { ok: false, error: 'العملية غير موجودة (ربما حُذفت)' };
      const { value, errors } = cleanEntry({ ...old, ...input }, old.type, { servantName });
      if (value.memberId && !s.byId.get(value.memberId) && value.memberId !== old.memberId) errors.member = 'اختر الخادم من القائمة';
      if (hasErrors(errors)) return { ok: false, errors };
      const before = plain(old);
      const doc = { ...value, createdAt: old.createdAt, createdBy: old.createdBy, updatedAt: now(), updatedBy: s.me.email };
      const changes = diffEntries(before, doc);
      if (!changes.length) return { ok: true, unchanged: true };
      sendFinance([{ op: 'set', collection: 'ledger', id, data: doc }, logOp({ entryId: id, kind: old.type, action: 'update', summary: `تعديل ${describeEntry(old)} — ${changes.join('، ')}`, before, after: doc })], 'updateEntry');
      return { ok: true, id };
    },

    deleteEntry(id) {
      need();
      if (!s.can.finance) return FIN_DENIED;
      const old = s.ledger.find((e) => e.id === id);
      if (!old) return { ok: false, error: 'العملية غير موجودة (ربما حُذفت)' };
      sendFinance([{ op: 'delete', collection: 'ledger', id }, logOp({ entryId: id, kind: old.type, action: 'delete', summary: `حذف ${describeEntry(old)}`, before: plain(old) })], 'deleteEntry');
      return { ok: true };
    },

    /** Brings back an entry that was deleted (from its change-log record). */
    restoreEntry(log) {
      need();
      if (!s.can.finance) return FIN_DENIED;
      if (log?.action !== 'delete' || !log.before || !['payment', 'donation', 'expense'].includes(log.kind)) return { ok: false, error: 'لا يمكن استرجاع هذه العملية' };
      if (s.ledger.some((e) => e.id === log.entryId)) return { ok: false, error: 'العملية موجودة بالفعل' };
      const { updatedAt, updatedBy, ...rest } = log.before;
      const doc = { ...rest, createdBy: s.me.email };
      sendFinance([{ op: 'set', collection: 'ledger', id: log.entryId, data: doc }, logOp({ entryId: log.entryId, kind: log.kind, action: 'create', summary: `استرجاع ${describeEntry(doc)}`, after: doc })], 'restoreEntry');
      return { ok: true };
    },

    /** Change log, newest first (fetched on demand: it is only needed on its own screen). */
    async loadLog({ limit = 100 } = {}) {
      need();
      if (!s.can.finance) throw Object.assign(new Error('permission-denied'), { code: 'permission-denied' });
      return backend.getCollection('ledgerLog', { orderBy: ['ts', 'desc'], limit });
    },

    async exportAll() {
      const names = ['staff', 'members', 'meetings', 'attendance', 'followups', ...(s.can.finance ? FINANCE_COLLECTIONS : [])];
      const lists = await Promise.all(names.map((n) => backend.getCollection(n)));
      return Object.fromEntries(names.map((n, i) => [n, lists[i]]));
    },
  };

  return {
    state: s,
    actions,
    streaks,
    queues,
    finance,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    emit,
    start() {
      deriveMembers();
      const err = backend.takeAuthError?.();
      if (err) s.authError = err;
      backend.onAuthChange((user) => (user ? beginSession(user) : endSession()));
    },
    signIn: () => backend.signIn(),
    signOut: () => backend.signOut(),
    setOnline(v) {
      s.online = !!v;
      emit();
    },
    refreshToday() {
      const t = todayISO();
      if (t !== s.today) {
        s.today = t;
        emit();
      }
    },
    retry() {
      if (s.user) beginSession(s.user);
    },
    backend,
  };
}
