// Calendar dates are plain "YYYY-MM-DD" strings in the device's local time (no timezone drift,
// no DST surprises). Day arithmetic is done in UTC on those strings.

export const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
export const WEEKDAYS_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

const pad2 = (n) => String(n).padStart(2, '0');
export const isoOf = (y, m, d) => `${String(y).padStart(4, '0')}-${pad2(m)}-${pad2(d)}`;

export function todayISO(now = new Date()) {
  return isoOf(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/** Local calendar date of an epoch-milliseconds value. */
export const isoFromMs = (ms) => todayISO(new Date(ms));

export function parseISO(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
}

export function isValidISO(s) {
  const p = parseISO(s);
  if (!p) return false;
  const dt = new Date(Date.UTC(p.y, p.m - 1, p.d));
  return dt.getUTCFullYear() === p.y && dt.getUTCMonth() === p.m - 1 && dt.getUTCDate() === p.d;
}

const utcMs = (iso) => {
  const p = parseISO(iso);
  return Date.UTC(p.y, p.m - 1, p.d);
};

export function addDays(iso, n) {
  const dt = new Date(utcMs(iso) + n * 86400000);
  return isoOf(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/** a - b in whole days. */
export const diffDays = (a, b) => Math.round((utcMs(a) - utcMs(b)) / 86400000);
export const weekdayOf = (iso) => new Date(utcMs(iso)).getUTCDay(); // 0 = Sunday
export const monthKey = (iso) => String(iso).slice(0, 7);

export function nextWeekdayOnOrAfter(iso, weekday) {
  return addDays(iso, (weekday - weekdayOf(iso) + 7) % 7);
}

export function formatDateAr(iso, { weekday = false, year = true } = {}) {
  const p = parseISO(iso);
  if (!p) return '';
  const core = `${p.d} ${MONTHS_AR[p.m - 1]}${year ? ' ' + p.y : ''}`;
  return weekday ? `${WEEKDAYS_AR[weekdayOf(iso)]} ${core}` : core;
}

/** Arabic 12-hour clock time (for example "5:30 PM" in Arabic) from epoch milliseconds, device local time. */
export function formatTimeAr(ms) {
  const d = new Date(ms);
  const h = d.getHours();
  return `${h % 12 || 12}:${pad2(d.getMinutes())} ${h >= 12 ? 'م' : 'ص'}`;
}

function daysPhrase(n) {
  if (n === 2) return 'يومين';
  if (n >= 3 && n <= 10) return `${n} أيام`;
  return `${n} يوماً`;
}

function monthsPhrase(n) {
  if (n === 1) return 'شهر';
  if (n === 2) return 'شهرين';
  if (n >= 3 && n <= 10) return `${n} شهور`;
  return `${n} شهراً`;
}

/** n = signed number of days from today (0 today, -1 yesterday, 3 in three days). */
export function relativeDayAr(n) {
  if (n === 0) return 'اليوم';
  if (n === 1) return 'غداً';
  if (n === -1) return 'أمس';
  const abs = Math.abs(n);
  const phrase = abs < 60 ? daysPhrase(abs) : monthsPhrase(Math.round(abs / 30));
  return n < 0 ? `منذ ${phrase}` : `بعد ${phrase}`;
}

export function ageFrom(birthISO, today) {
  const b = parseISO(birthISO);
  const t = parseISO(today);
  if (!b || !t) return null;
  let age = t.y - b.y;
  if (t.m < b.m || (t.m === b.m && t.d < b.d)) age--;
  return age >= 0 && age < 130 ? age : null;
}

const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Next birthday on or after `today`: { iso, days, turning }. Feb 29 is celebrated on Feb 28 in common years. */
export function nextBirthday(birthISO, today) {
  const b = parseISO(birthISO);
  const t = parseISO(today);
  if (!b || !t) return null;
  const on = (y) => isoOf(y, b.m, b.m === 2 && b.d === 29 && !isLeap(y) ? 28 : b.d);
  let year = t.y;
  let iso = on(year);
  if (iso < today) iso = on(++year);
  return { iso, days: diffDays(iso, today), turning: year - b.y };
}

/** People whose birthday falls within the next `days` days (today included), soonest first. */
export function birthdaysWithin(people, today, days = 7) {
  const out = [];
  for (const person of people) {
    if (!person.birthDate) continue;
    const nb = nextBirthday(person.birthDate, today);
    if (nb && nb.days <= days) out.push({ person, days: nb.days, turning: nb.turning });
  }
  return out.sort((a, b) => a.days - b.days || String(a.person.name).localeCompare(String(b.person.name), 'ar'));
}
