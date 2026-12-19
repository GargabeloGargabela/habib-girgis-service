// In-memory backend with sample data ("?demo" in the URL). Same interface as backend-firebase.js.
// Nothing is ever sent anywhere: refresh the page and everything resets. It also imitates the
// role restrictions of firestore.rules so the demo behaves like the real thing for each role.
import { addDays, nextWeekdayOnOrAfter, weekdayOf, isoFromMs } from '../lib/dates.js';
import { randomToken } from '../lib/ids.js';
import { addMonths, monthOf } from '../lib/finance.js';

const pad = (n) => String(n).padStart(2, '0');

function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MALE = ['مينا', 'مارك', 'بيشوي', 'كيرلس', 'أبانوب', 'يوسف', 'مكاريوس', 'دانيال', 'توما', 'أنطونيوس', 'بولا', 'فادي', 'مايكل', 'جورج', 'شنودة', 'مرقس', 'عماد', 'رامي', 'أندرو', 'يوحنا'];
const FEMALE = ['مريم', 'مارينا', 'إيريني', 'ماريا', 'يوستينا', 'دميانة', 'سارة', 'كاترين', 'نيفين', 'مونيكا', 'فيبي', 'هبة', 'ماجدة', 'إيمان', 'رحاب', 'ناردين', 'سيلفيا', 'فيرينا', 'جوليا', 'كريستين'];
const FAMILY = ['جرجس', 'ميخائيل', 'عزيز', 'سمعان', 'نصيف', 'بشارة', 'فرج', 'لبيب', 'وهبة', 'يعقوب', 'شحاتة', 'موريس', 'رزق', 'ثابت', 'سعد'];
const AREAS = ['مدينة نصر', 'مصر الجديدة', 'شبرا', 'المعادي', 'حلوان', 'الزيتون', 'العباسية', 'التجمع', 'أكتوبر', 'الهرم'];
const COLLEGES = ['هندسة عين شمس', 'طب القاهرة', 'تجارة', 'حاسبات ومعلومات', 'صيدلة', 'آداب', 'علوم', 'تمريض', 'إعلام', 'حقوق'];
const JOBS = ['مهندس برمجيات', 'صيدلي', 'محاسب', 'مدرّس', 'طبيب امتياز', 'موظف بنك', 'مصمم', 'مهندس مدني', 'أخصائي موارد بشرية', 'يبحث عن عمل'];
const NEEDS = ['يبحث عن فرصة عمل مناسبة', 'يمر بظروف صحية في الأسرة ويحتاج صلاة', 'يحتاج دعماً في التوفيق بين العمل والخدمة', 'مقبل على الخطوبة ويحتاج مرافقة', '', '', '', ''];

export const DEMO_USERS = {
  admin: { email: 'admin@demo.test', name: 'الأمين (تجريبي)', role: 'admin' },
  assistant: { email: 'assistant@demo.test', name: 'مساعد (تجريبي)', role: 'admin' },
  servant: { email: 'servant@demo.test', name: 'خادم (تجريبي)', role: 'servant' },
};

// The platform demo: an owner and the admins of two small class services (the main service above is the third one).
export const DEMO_EXTRA_USERS = {
  owner: { email: 'owner@demo.test', name: 'مالك المنصة (تجريبي)', role: 'owner' },
  admin4: { email: 'admin4@demo.test', name: 'أمين الصف الرابع (تجريبي)', role: 'admin', service: 'primary-4-girls' },
  admin5: { email: 'admin5@demo.test', name: 'أمين الصف الخامس (تجريبي)', role: 'admin', service: 'primary-5-girls' },
  stranger: { email: 'stranger@demo.test', name: 'غير مضاف (تجريبي)', role: 'none' }, // listed nowhere: sees the "not added" screen
};
export const DEMO_SMALL_SERVICES = [
  { id: 'primary-4-girls', name: 'خدمة الصف الرابع الابتدائي - بنات', cardTitle: 'الصف الرابع الابتدائي', cardSubtitle: 'بنات', admin: DEMO_EXTRA_USERS.admin4, servantEmail: 'servant4@demo.test', servantName: 'خادمة الرابع (تجريبي)', seed: 40404 },
  { id: 'primary-5-girls', name: 'خدمة الصف الخامس الابتدائي - بنات', cardTitle: 'الصف الخامس الابتدائي', cardSubtitle: 'بنات', admin: DEMO_EXTRA_USERS.admin5, servantEmail: 'servant5@demo.test', servantName: 'خادمة الخامس (تجريبي)', seed: 50505 },
];

/** Deterministic sample data relative to `today` (YYYY-MM-DD). */
export function makeSeed(today) {
  const rand = prng(20261125);
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const rng = (n) => Uint8Array.from({ length: n }, () => Math.floor(rand() * 256));
  const nowMs = Date.now();
  const staffEmails = Object.values(DEMO_USERS).map((u) => u.email);

  const members = [];
  const make = (i, kind) => {
    const female = rand() < 0.5;
    const phone = `01${pick(['0', '1', '2', '5'])}${String(Math.floor(rand() * 1e8)).padStart(8, '0')}`;
    const birth = `${1996 + Math.floor(rand() * 8)}-${pad(1 + Math.floor(rand() * 12))}-${pad(1 + Math.floor(rand() * 28))}`;
    return {
      id: `demo-${kind === 'servant' ? 's' : 'm'}${pad(i)}`,
      kind,
      name: `${pick(female ? FEMALE : MALE)} ${pick(MALE)} ${pick(FAMILY)}`,
      phone,
      birthDate: birth,
      qr: randomToken(12, rng),
      area: pick(AREAS),
      college: pick(COLLEGES),
      gradYear: 2017 + Math.floor(rand() * 8),
      job: pick(JOBS),
      confessor: kind === 'member' ? pick(['أبونا بيشوي', 'أبونا مرقس', 'أبونا يوحنا', '']) : '',
      needs: kind === 'member' ? pick(NEEDS) : '',
      notes: '',
      status: 'active',
      assignedTo: kind === 'member' ? pick(staffEmails) : null,
      duty: kind === 'servant' ? pick(['مسؤول الافتقاد', 'الترانيم', 'الأنشطة', 'التربية الكنسية', 'الخدمة العامة']) : null,
      email: null,
      createdAt: nowMs - 90 * 86400000,
      createdBy: DEMO_USERS.admin.email,
      updatedAt: nowMs - 90 * 86400000,
      updatedBy: DEMO_USERS.admin.email,
      _engagement: kind === 'servant' ? 0.9 : 0.15 + rand() * 0.8,
    };
  };
  for (let i = 1; i <= 26; i++) members.push(make(i, 'member'));
  for (let i = 1; i <= 5; i++) members.push(make(i, 'servant'));
  // Two servants are linked to demo logins (the third demo login has no servant profile yet).
  members[26].email = DEMO_USERS.servant.email;
  members[27].email = DEMO_USERS.assistant.email;
  members[3].status = 'irregular';
  members[7].status = 'lapsed';
  members[11].status = 'moved';
  // A few birthdays this week.
  [0, 2, 5].forEach((offset, k) => {
    const d = addDays(today, offset);
    members[14 + k].birthDate = `${1998 + k}-${d.slice(5)}`;
  });
  // Quick-add leftovers: some profiles still miss a birth date.
  members[20].birthDate = null;
  members[21].birthDate = null;

  // Meetings: the last 6 weekly meetings (same weekday as the next Friday) + today's.
  const weekday = 5;
  let d = nextWeekdayOnOrAfter(today, weekday);
  while (d >= today) d = addDays(d, -7);
  const pastDates = [];
  for (let i = 0; i < 6; i++, d = addDays(d, -7)) pastDates.unshift(d);
  const meetings = pastDates.map((date) => ({ id: `${date}_regular`, date, type: 'regular', title: 'اجتماع الأسبوع', audience: 'all', countsForAbsence: true, status: 'open', createdAt: nowMs - 80 * 86400000, createdBy: DEMO_USERS.admin.email }));
  meetings.push({ id: `${today}_regular`, date: today, type: 'regular', title: 'اجتماع اليوم', audience: 'all', countsForAbsence: true, status: 'open', createdAt: nowMs, createdBy: DEMO_USERS.admin.email });

  // Three members who stopped coming recently (frequent absence demo).
  const stoppers = new Set([members[1].id, members[5].id, members[9].id]);
  const attendance = [];
  const addAtt = (meeting, m, state, method = 'qr') => {
    attendance.push({ id: `${meeting.id}__${m.id}`, meetingId: meeting.id, memberId: m.id, date: meeting.date, state, method, by: DEMO_USERS.servant.email, byName: DEMO_USERS.servant.name, at: nowMs - 86400000, ts: nowMs - 86400000 });
  };
  meetings.slice(0, -1).forEach((mt, idx) => {
    for (const m of members) {
      if (m.status === 'moved') continue;
      const recent = idx >= meetings.length - 4;
      if (stoppers.has(m.id) && recent) continue;
      const r = rand();
      if (r < m._engagement) addAtt(mt, m, 'present');
      else if (r < m._engagement + 0.05) addAtt(mt, m, 'excused', 'manual');
    }
  });
  const todayMeeting = meetings[meetings.length - 1];
  members.forEach((m, i) => {
    if (m.status !== 'moved' && !stoppers.has(m.id) && (m.kind === 'servant' ? i % 5 !== 0 : rand() < 0.35)) addAtt(todayMeeting, m, 'present', i % 2 ? 'qr' : 'manual');
  });

  const followups = [];
  const outcomes = ['reached', 'no_answer', 'needs_action'];
  [2, 4, 6, 9, 12, 16].forEach((idx, k) => {
    const m = members[idx];
    const date = addDays(today, -(k + 1) * 3);
    const outcome = outcomes[k % 3];
    const nextAt = k === 1 ? addDays(today, -1) : k === 3 ? addDays(today, 4) : null;
    followups.push({ id: `demo-f${k}`, memberId: m.id, memberName: m.name, type: k % 2 ? 'visit' : 'call', date, outcome, summary: ['اتصلت به وسأل عن موعد الاجتماع القادم', 'لم يرد على الاتصال، سأعاود المحاولة', 'مرّ بظروف صعبة في العمل ويحتاج لقاءً مع أبونا', 'زرته في البيت وكان سعيداً بالزيارة'][k % 4], nextAt, by: DEMO_USERS.servant.email, byName: DEMO_USERS.servant.name, at: nowMs - (k + 1) * 3 * 86400000, ts: nowMs });
    m.fu = { lastDate: date, lastBy: DEMO_USERS.servant.name, lastOutcome: outcome, lastType: k % 2 ? 'visit' : 'call', nextAt, needsAction: outcome === 'needs_action' };
  });

  const staff = Object.values(DEMO_USERS).map((u) => ({ id: u.email, email: u.email, name: u.name, role: u.role, active: true, addedBy: DEMO_USERS.admin.email, createdAt: nowMs }));
  for (const m of members) delete m._engagement;
  return { members, meetings, attendance, followups, staff, ...makeFinanceSeed(today, members, nowMs) };
}

/** A small class service: eight girls, a servant, three past meetings and today's, no finance yet. */
export function makeSmallSeed(today, spec) {
  const rand = prng(spec.seed);
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const rng = (n) => Uint8Array.from({ length: n }, () => Math.floor(rand() * 256));
  const nowMs = Date.now();
  const adminEmail = spec.admin.email;
  const person = (id, kind) => ({
    id,
    kind,
    name: `${pick(FEMALE)} ${pick(MALE)} ${pick(FAMILY)}`,
    phone: `01${pick(['0', '1', '2', '5'])}${String(Math.floor(rand() * 1e8)).padStart(8, '0')}`,
    birthDate: kind === 'member' ? `${2015 + Math.floor(rand() * 2)}-${pad(1 + Math.floor(rand() * 12))}-${pad(1 + Math.floor(rand() * 28))}` : null,
    qr: randomToken(12, rng),
    area: pick(AREAS),
    college: '',
    gradYear: null,
    job: '',
    confessor: '',
    needs: '',
    notes: '',
    status: 'active',
    assignedTo: null,
    duty: null,
    email: null,
    createdAt: nowMs - 30 * 86400000,
    createdBy: adminEmail,
    updatedAt: nowMs - 30 * 86400000,
    updatedBy: adminEmail,
  });
  const members = [];
  for (let i = 1; i <= 8; i++) members.push(person(`${spec.id}-m${pad(i)}`, 'member'));
  const servantProfile = person(`${spec.id}-s01`, 'servant');
  servantProfile.email = spec.servantEmail;
  servantProfile.duty = 'خدمة الفصل';
  members.push(servantProfile);

  let d = nextWeekdayOnOrAfter(today, 5);
  while (d >= today) d = addDays(d, -7);
  const pastDates = [];
  for (let i = 0; i < 3; i++, d = addDays(d, -7)) pastDates.unshift(d);
  const meetings = pastDates.map((date) => ({ id: `${date}_regular`, date, type: 'regular', title: '', audience: 'all', countsForAbsence: true, status: 'open', createdAt: nowMs - 20 * 86400000, createdBy: adminEmail }));
  meetings.push({ id: `${today}_regular`, date: today, type: 'regular', title: 'اجتماع اليوم', audience: 'all', countsForAbsence: true, status: 'open', createdAt: nowMs, createdBy: adminEmail });
  const attendance = [];
  meetings.slice(0, -1).forEach((mt) => {
    for (const m of members) {
      if (rand() < 0.75) attendance.push({ id: `${mt.id}__${m.id}`, meetingId: mt.id, memberId: m.id, date: mt.date, state: 'present', method: 'qr', by: adminEmail, byName: spec.admin.name, at: nowMs - 86400000, ts: nowMs - 86400000 });
    }
  });
  const staff = [
    { id: adminEmail, email: adminEmail, name: spec.admin.name, role: 'admin', active: true, addedBy: 'owner@demo.test', createdAt: nowMs },
    { id: spec.servantEmail, email: spec.servantEmail, name: spec.servantName, role: 'servant', active: true, addedBy: adminEmail, createdAt: nowMs },
  ];
  return { members, meetings, attendance, followups: [], staff, ledger: [], ledgerLog: [], duesPlans: [], financeConfig: [] };
}

/** Sample finance: dues for the last months (full, partial, advance, own amount, exempt), donations and expenses. */
function makeFinanceSeed(today, members, nowMs) {
  const admin = DEMO_USERS.admin.email;
  const thisMonth = monthOf(today);
  const m = (n) => addMonths(thisMonth, n);
  const startMonth = m(-3);
  const clamp = (iso) => (iso > today ? today : iso);
  const day = (month, d) => clamp(`${month}-${pad(d)}`);
  const [s1, s2, s3, s4, s5] = members.filter((x) => x.kind === 'servant');
  const ledger = [];
  const add = (doc) => ledger.push({ id: `demo-l${pad(ledger.length + 1)}`, createdAt: nowMs - (100 - ledger.length) * 60000, createdBy: admin, ...doc });
  const pay = (s, month, amount, date) => add({ type: 'payment', memberId: s.id, memberName: s.name, month, amount, date });
  for (const k of [-3, -2, -1, 0]) pay(s1, m(k), 100, day(m(k), 5)); // pays every month, this one included
  pay(s2, m(-3), 100, day(m(-3), 6));
  pay(s2, m(-2), 100, day(m(-2), 6));
  pay(s2, m(-1), 60, day(m(-1), 9)); // partial
  for (const k of [-3, -2, -1]) pay(s3, m(k), 50, day(m(k), 7)); // has his own amount (50)
  pay(s3, m(1), 50, day(m(-1), 20)); // ... and paid next month in advance
  pay(s4, m(-3), 100, day(m(-3), 8)); // then stopped paying
  add({ type: 'donation', donorType: 'priest', donorName: 'أبونا', amount: 500, date: day(m(-3), 20) });
  add({ type: 'donation', donorType: 'servant', memberId: s1.id, memberName: s1.name, amount: 200, date: day(m(-2), 12) });
  add({ type: 'donation', donorType: 'other', donorName: 'تبرع عام', amount: 150, date: day(m(-1), 15) });
  add({ type: 'expense', category: 'bookings', title: 'حجز مكان الرحلة', amount: 800, date: day(m(-3), 25) });
  add({ type: 'expense', category: 'gifts', title: 'هدايا عيد الميلاد', amount: 350, date: day(m(-2), 18) });
  add({ type: 'expense', category: 'drinks', title: 'مشروبات الاجتماع', amount: 120, date: day(m(-1), 3) });
  add({ type: 'expense', category: 'food', title: 'وجبة الرحلة', amount: 600, date: day(m(-1), 21) });
  const duesPlans = [
    { id: s3.id, amount: 50, amountFrom: startMonth, updatedAt: nowMs, updatedBy: admin },
    { id: s5.id, exempt: true, note: 'ظروف خاصة', updatedAt: nowMs, updatedBy: admin },
  ];
  // Set up after the servants were registered, so everybody owes from the first month.
  const financeConfig = [{ id: 'main', defaultAmount: 100, changes: [], startMonth, openingBalance: 500, setupAt: nowMs - 60 * 86400000, updatedAt: nowMs - 60 * 86400000, updatedBy: admin }];
  return { ledger, duesPlans, financeConfig, ledgerLog: [] };
}

const denied = (m = 'permission-denied') => Object.assign(new Error(m), { code: 'permission-denied' });
const PAUSE_KEYS = ['paused', 'pauseNote', 'pausedAt', 'pausedBy'];
const FINANCE = new Set(['ledger', 'ledgerLog', 'duesPlans', 'financeConfig']);
const COLLECTIONS = ['members', 'meetings', 'attendance', 'followups', 'staff', 'ledger', 'ledgerLog', 'duesPlans', 'financeConfig', 'branding'];

export async function createBackend({ serviceId, serviceName, today }) {
  const params = new URLSearchParams(location.search);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const demoUsers = { ...DEMO_USERS, ...DEMO_EXTRA_USERS };

  // ---------- the platform in memory: services (each with its own collections), the owners and the login index
  const services = new Map();
  const emptyCols = () => Object.fromEntries(COLLECTIONS.map((c) => [c, new Map()]));
  const addService = (id, doc, seed = {}) => {
    const cols = emptyCols();
    for (const name of COLLECTIONS) for (const d of seed[name] || []) cols[name].set(d.id, d);
    services.set(id, { doc, cols });
  };
  addService(serviceId, { name: serviceName, settings: {}, createdAt: Date.now() }, makeSeed(today));
  for (const spec of DEMO_SMALL_SERVICES) {
    addService(spec.id, { name: spec.name, cardTitle: spec.cardTitle, cardSubtitle: spec.cardSubtitle, settings: {}, createdAt: Date.now() }, makeSmallSeed(today, spec));
  }
  // ?fin=none starts with the finance section not set up yet (to try the first-time setup screen).
  if (params.get('fin') === 'none') for (const name of FINANCE) services.get(serviceId).cols[name].clear();
  const owners = new Set([DEMO_EXTRA_USERS.owner.email]);
  const index = new Map(); // e-mail -> Map(service id -> entry): "this e-mail belongs to that service"
  const indexPut = (email, sid, entry) => {
    if (!index.has(email)) index.set(email, new Map());
    index.get(email).set(sid, entry);
  };
  for (const [sid, svc] of services) for (const st of svc.cols.staff.values()) indexPut(st.id, sid, { email: st.id, serviceId: sid, updatedAt: Date.now(), updatedBy: 'owner@demo.test' });
  if (params.get('index') === 'none') index.clear(); // ?index=none: nobody is in the login index yet (to try "rebuild the index")

  let sid = serviceId; // the service the service-level calls talk about (the owner can switch it)
  const svc = (id) => services.get(id);
  const colOf = (id, name) => svc(id)?.cols[name];

  let user = null;
  const authCbs = new Set();
  const startUser = demoUsers[params.get('as')] || DEMO_USERS.admin;
  user = { email: startUser.email, name: startUser.name, photo: '' };

  let offline = params.has('offline');
  const pending = new Set(); // `${service}/${collection}/${id}` of writes that are "not sent" yet
  const flushQueue = [];
  const listeners = new Set();

  const cmp = (a, op, b) => (op === '==' ? a === b : op === '>=' ? a >= b : op === '<=' ? a <= b : op === '>' ? a > b : op === '<' ? a < b : op === 'in' ? b.includes(a) : false);
  const view = (id, name, docId) => ({ id: docId, ...clone(colOf(id, name).get(docId)), _pending: pending.has(`${id}/${name}/${docId}`), _cache: false });
  function runQuery(id, name, { where = [], orderBy = null, limit = null } = {}) {
    const map = colOf(id, name);
    let ids = [...map.keys()].sort();
    ids = ids.filter((docId) => where.every(([f, op, v]) => cmp(map.get(docId)[f], op, v)));
    if (orderBy) {
      const [f, dir = 'asc'] = orderBy;
      ids.sort((a, b) => {
        const x = map.get(a)[f];
        const y = map.get(b)[f];
        return (x > y ? 1 : x < y ? -1 : 0) * (dir === 'desc' ? -1 : 1);
      });
    }
    if (limit) ids = ids.slice(0, limit);
    return ids.map((docId) => view(id, name, docId));
  }

  // ---------- who may do what (an imitation of firestore.rules: isOwner / teamMember / isStaff / isAdmin)
  const me = () => user?.email;
  const isOwner = () => !!me() && owners.has(me());
  const roleIn = (id) => {
    const d = colOf(id, 'staff')?.get(me());
    return d && d.active !== false ? d.role || 'servant' : null;
  };
  const isOpen = (id) => svc(id)?.doc.paused !== true;
  const isTeam = (id) => isOwner() || roleIn(id) !== null; // may read the service document and the logo, even when paused
  const isStaff = (id) => isOwner() || (roleIn(id) !== null && isOpen(id));
  const isAdminOf = (id) => isOwner() || (roleIn(id) === 'admin' && isOpen(id));
  const finDenied = params.get('fin') === 'denied'; // ?fin=denied behaves like Firestore rules that do not allow finance yet
  const readAllowed = (id, name) => !!svc(id) && isStaff(id) && (!FINANCE.has(name) || (isAdminOf(id) && !finDenied));

  // Where an operation lands: { sid, col, id } with col 'service' (the service document) or 'index' (a login-index entry).
  function target(o) {
    if (!o.path) return { sid, col: o.collection, id: o.id };
    const p = o.path.split('/');
    if (p[0] === 'services' && p.length === 2) return { sid: p[1], col: 'service', id: p[1] };
    if (p[0] === 'services' && p.length === 4) return { sid: p[1], col: p[2], id: p[3] };
    if (p[0] === 'userServices' && p.length === 4 && p[2] === 'services') return { sid: p[3], col: 'index', id: p[1] };
    throw new Error(`demo backend: unsupported path ${o.path}`);
  }
  const readTarget = (t) => (t.col === 'service' ? svc(t.sid)?.doc : t.col === 'index' ? index.get(t.id)?.get(t.sid) : colOf(t.sid, t.col)?.get(t.id));

  function assertAllowed(op, t, data, creating) {
    const known = !!svc(t.sid) || creating.has(t.sid);
    if (t.col === 'service') {
      if (op === 'delete') throw denied();
      if (!svc(t.sid)) {
        if (!isOwner()) throw denied(); // only the owner creates a service
        return;
      }
      if (isOwner()) return;
      if (!(roleIn(t.sid) === 'admin' && isOpen(t.sid))) throw denied();
      for (const k of PAUSE_KEYS) if (k in data && JSON.stringify(data[k]) !== JSON.stringify(svc(t.sid).doc[k])) throw denied(); // an admin cannot touch the pause
      return;
    }
    if (t.col === 'index') {
      if (!(isOwner() || (roleIn(t.sid) === 'admin' && isOpen(t.sid)))) throw denied();
      return;
    }
    if (!known) throw denied();
    if (creating.has(t.sid) && isOwner()) return; // a service being created in this same batch
    if (t.col === 'branding') {
      if (t.id !== 'main' || !isAdminOf(t.sid)) throw denied();
      if (op !== 'delete' && !/^data:image\/(png|jpeg|webp);base64,/.test(data?.logo || '')) throw denied();
      return;
    }
    if (!isStaff(t.sid)) throw denied();
    const admin = isAdminOf(t.sid);
    const email = me();
    const name = t.col;
    const existing = readTarget(t);
    if (FINANCE.has(name)) {
      if (!admin || finDenied) throw denied();
      if (name === 'ledgerLog' && (op !== 'set' || existing || data?.by !== email)) throw denied();
      if (name === 'financeConfig' && (op === 'delete' || t.id !== 'main')) throw denied();
      if (name === 'ledger' && op === 'set' && !existing && data?.createdBy !== email) throw denied();
      if (name === 'ledger' && existing && op !== 'delete' && data?.updatedBy !== email) throw denied();
      return;
    }
    if (admin) {
      if (name === 'meetings' && op === 'delete') throw denied();
      return;
    }
    if (name === 'attendance') {
      if (op === 'delete' ? existing?.by !== email : data?.by !== email) throw denied();
      return;
    }
    if (name === 'followups' && op === 'set' && !existing && data?.by === email) return;
    if (name === 'members') {
      if (op === 'set' && !existing && data?.kind === 'member') return;
      if (op === 'update' && Object.keys(data).every((k) => k === 'fu')) return;
    }
    throw denied();
  }

  // ---------- listeners. Each keeps the rights it was given when it was registered and loses them when they are taken away
  // (like a Firestore listener that fails with permission-denied when a service is paused).
  const register = ({ keys, allowed, fire, onError }) => {
    const l = { keys, allowed, fire, onError };
    const run = () => {
      if (!listeners.has(l)) return;
      if (!l.allowed()) {
        listeners.delete(l);
        onError?.(denied());
      } else fire();
    };
    l.run = run;
    if (!allowed()) {
      queueMicrotask(() => onError?.(denied()));
      return () => {};
    }
    listeners.add(l);
    queueMicrotask(run);
    return () => listeners.delete(l);
  };
  const notify = (keys) => {
    for (const l of [...listeners]) if (l.keys.some((k) => keys.has(k))) queueMicrotask(l.run);
  };

  function commit(ops) {
    let targets;
    try {
      targets = ops.map((o) => ({ o, t: target(o) }));
      const creating = new Set(targets.filter(({ t }) => t.col === 'service' && !svc(t.sid)).map(({ t }) => t.sid));
      for (const { o, t } of targets) {
        assertAllowed(o.op, t, o.data, creating);
        if (o.op === 'update' && readTarget(t) === undefined && !creating.has(t.sid)) throw Object.assign(new Error('not-found'), { code: 'not-found' });
      }
    } catch (e) {
      return Promise.reject(e);
    }
    const keys = new Set();
    for (const { o, t } of targets) {
      if (t.col === 'service') {
        if (!svc(t.sid)) services.set(t.sid, { doc: {}, cols: emptyCols() });
        const s = svc(t.sid);
        s.doc = o.merge || o.op === 'update' ? { ...s.doc, ...clone(o.data) } : clone(o.data);
        keys.add(`${t.sid}/`).add('root:services').add(`${t.sid}/*`);
      } else if (t.col === 'index') {
        if (o.op === 'delete') index.get(t.id)?.delete(t.sid);
        else indexPut(t.id, t.sid, { ...(o.merge ? index.get(t.id)?.get(t.sid) : null), ...clone(o.data) });
        keys.add('root:userServices');
      } else {
        const map = colOf(t.sid, t.col) || (svc(t.sid) ? null : (services.set(t.sid, { doc: {}, cols: emptyCols() }), colOf(t.sid, t.col)));
        if (o.op === 'set') map.set(t.id, o.merge ? { ...(map.get(t.id) || {}), ...clone(o.data) } : clone(o.data));
        else if (o.op === 'update') map.set(t.id, { ...map.get(t.id), ...clone(o.data) });
        else if (o.op === 'delete') map.delete(t.id);
        keys.add(`${t.sid}/${t.col}`);
      }
      pending.add(`${t.sid}/${t.col}/${t.id}`);
    }
    notify(keys);
    const done = () => {
      for (const { t } of targets) pending.delete(`${t.sid}/${t.col}/${t.id}`);
      notify(keys);
    };
    if (offline) return new Promise((resolve) => flushQueue.push(() => (done(), resolve())));
    return new Promise((resolve) => setTimeout(() => (done(), resolve()), 40));
  }

  const one = (op, collection, id, data, merge) => commit([{ op, collection, id, data, merge }]);

  return {
    mode: 'demo',
    get serviceId() {
      return sid;
    },
    useService(id) {
      sid = id || null;
    },
    info: { sdkVersion: '—', persistence: 'demo' },
    takeAuthError: () => null,
    isOffline: () => offline,
    setOffline(v) {
      offline = !!v;
      if (!offline) {
        const q = flushQueue.splice(0);
        q.forEach((f) => f());
      }
    },
    demoUsers,
    demoSwitchUser(key) {
      const u = demoUsers[key];
      user = { email: u.email, name: u.name, photo: '' };
      authCbs.forEach((cb) => cb(user));
    },

    onAuthChange(cb) {
      authCbs.add(cb);
      queueMicrotask(() => cb(user));
      return () => authCbs.delete(cb);
    },
    async signIn() {
      user = { email: startUser.email, name: startUser.name, photo: '' };
      authCbs.forEach((cb) => cb(user));
    },
    async signOut() {
      user = null;
      authCbs.forEach((cb) => cb(null));
    },

    watchDoc(path, onData, onError) {
      const mine = sid;
      const [name, docId] = path ? path.split('/') : ['', ''];
      const key = path ? `${mine}/${name}` : `${mine}/`;
      const allowed = () => !!svc(mine) && (!path || name === 'branding' ? isTeam(mine) : name === 'staff' && docId === me() ? true : readAllowed(mine, name));
      const fire = () => {
        if (!path) return onData({ id: mine, ...clone(svc(mine).doc), _pending: pending.has(`${mine}/service/${mine}`), _cache: false }, { fromCache: false });
        onData(colOf(mine, name).has(docId) ? view(mine, name, docId) : null, { fromCache: false });
      };
      return register({ keys: [key, `${mine}/*`], allowed, fire, onError });
    },

    watchCollection(name, query, onData, onError) {
      const mine = sid;
      return register({
        keys: [`${mine}/${name}`, `${mine}/*`],
        allowed: () => readAllowed(mine, name),
        fire: () => onData(runQuery(mine, name, query), { fromCache: false }),
        onError,
      });
    },

    async getCollection(name, query) {
      if (!readAllowed(sid, name)) throw denied();
      return runQuery(sid, name, query);
    },

    // Platform level
    watchRootDoc(path, onData, onError) {
      const [kind, docId] = path.split('/');
      if (kind === 'owners') {
        return register({ keys: ['root:owners'], allowed: () => docId === me(), fire: () => onData(owners.has(docId) ? { id: docId } : null, { fromCache: false }), onError });
      }
      if (kind === 'services') {
        return register({ keys: ['root:services'], allowed: () => isTeam(docId), fire: () => onData(svc(docId) ? { id: docId, ...clone(svc(docId).doc) } : null, { fromCache: false }), onError });
      }
      throw new Error(`demo backend: unsupported path ${path}`);
    },

    watchRootCollection(path, onData, onError) {
      const p = path.split('/');
      if (path === 'services') {
        return register({
          keys: ['root:services'],
          allowed: () => isOwner(),
          fire: () => onData([...services.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([id, s]) => ({ id, ...clone(s.doc), _pending: pending.has(`${id}/service/${id}`), _cache: false })), { fromCache: false }),
          onError,
        });
      }
      if (p[0] === 'userServices' && p.length === 3 && p[2] === 'services') {
        return register({
          keys: ['root:userServices'],
          allowed: () => p[1] === me() || isOwner(),
          fire: () => onData([...(index.get(p[1])?.entries() || [])].map(([id, e]) => ({ id, ...clone(e), _pending: false, _cache: false })), { fromCache: false }),
          onError,
        });
      }
      throw new Error(`demo backend: unsupported path ${path}`);
    },

    async getRootDoc(path) {
      const p = path.split('/');
      if (p[0] === 'services' && p.length === 2) {
        if (!isTeam(p[1])) throw denied();
        return svc(p[1]) ? { id: p[1], ...clone(svc(p[1]).doc) } : null;
      }
      if (p[0] === 'services' && p.length === 4 && p[2] === 'staff') {
        if (p[3] !== me() && !isStaff(p[1])) throw denied(); // everybody reads their own entry; the team reads the others while the service is open
        const d = colOf(p[1], 'staff')?.get(p[3]);
        return d ? { id: p[3], ...clone(d) } : null;
      }
      if (p[0] === 'services' && p.length === 4 && p[2] === 'branding') {
        if (!isTeam(p[1])) throw denied(); // the logo stays readable while the service is paused
        const d = colOf(p[1], 'branding')?.get(p[3]);
        return d ? { id: p[3], ...clone(d) } : null;
      }
      if (p[0] === 'owners' && p.length === 2) {
        if (p[1] !== me()) throw denied();
        return owners.has(p[1]) ? { id: p[1] } : null;
      }
      throw new Error(`demo backend: unsupported path ${path}`);
    },

    /** A whole collection outside the opened service: the team of any service the person may read, or one person's login-index entries. */
    async getRootCollection(path) {
      const p = path.split('/');
      if (p[0] === 'services' && p.length === 3 && p[2] === 'staff') {
        if (!isStaff(p[1])) throw denied();
        return [...(colOf(p[1], 'staff')?.entries() || [])].map(([id, d]) => ({ id, ...clone(d), _pending: false, _cache: false }));
      }
      if (p[0] === 'userServices' && p.length === 3 && p[2] === 'services') {
        if (p[1] !== me() && !isOwner()) throw denied();
        return [...(index.get(p[1])?.entries() || [])].map(([id, e]) => ({ id, ...clone(e), _pending: false, _cache: false }));
      }
      throw new Error(`demo backend: unsupported path ${path}`);
    },

    newId: () => randomToken(20),
    serverTimestamp: () => Date.now(),

    set: (name, id, data, { merge = false } = {}) => one('set', name, id, stripMeta(data), merge),
    update: (name, id, patch) => one('update', name, id, stripMeta(patch)),
    remove: (name, id) => one('delete', name, id),
    setService: (data) => commit([{ op: 'set', path: `services/${sid}`, data: stripMeta(data), merge: true }]),
    batch: (ops) => commit(ops.map((o) => ({ ...o, data: o.data && stripMeta(o.data) }))),
    _debug: {
      cols: svc(serviceId).cols,
      get service() {
        return svc(sid)?.doc;
      },
      services,
      owners,
      index,
      // Test hook: after changing the maps above directly (as another device would, with no permission check), tell every listener.
      touch() {
        for (const l of [...listeners]) queueMicrotask(l.run);
      },
      isoFromMs,
      weekdayOf,
    },
  };
}

function stripMeta(data) {
  return Object.fromEntries(Object.entries(data).filter(([k, v]) => !k.startsWith('_') && k !== 'id' && v !== undefined));
}
