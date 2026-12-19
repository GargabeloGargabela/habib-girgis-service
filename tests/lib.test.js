import test from 'node:test';
import assert from 'node:assert/strict';
import { html, raw, esc } from '../public/js/lib/util.js';
import { normalizeArabic, searchTokens, matchesTokens, searchTextOf, toLatinDigits } from '../public/js/lib/arabic.js';
import { normalizePhone, telLink, waLink, formatPhone } from '../public/js/lib/phone.js';
import * as D from '../public/js/lib/dates.js';
import { randomToken, makeQrPayload, parseQrPayload } from '../public/js/lib/ids.js';
import { attKey, buildAttendanceIndex, countedMeetings, computeStreaks, buildQueues, meetingSummary } from '../public/js/lib/absence.js';
import { csvCell, toCSV, textCol } from '../public/js/lib/csv.js';
import { can } from '../public/js/lib/perm.js';

test('html`` escapes interpolated values but not nested html`` or raw()', () => {
  const evil = '<img src=x onerror="alert(1)">';
  assert.equal(String(html`<b>${evil}</b>`), '<b>&lt;img src=x onerror=&quot;alert(1)&quot;&gt;</b>');
  assert.equal(String(html`<ul>${[1, 2].map((n) => html`<li>${n}</li>`)}</ul>`), '<ul><li>1</li><li>2</li></ul>');
  assert.equal(String(html`${raw('<i>ok</i>')}`), '<i>ok</i>');
  assert.equal(String(html`${null}${undefined}${false}x`), 'x');
  assert.equal(esc(`a"b'c`), 'a&quot;b&#39;c');
});

test('arabic normalisation unifies spelling variants and digits', () => {
  assert.equal(normalizeArabic('أحمد'), normalizeArabic('احمد'));
  assert.equal(normalizeArabic('مَرْيَـم'), 'مريم');
  assert.equal(normalizeArabic('فاطمة'), normalizeArabic('فاطمه'));
  assert.equal(normalizeArabic('منى'), normalizeArabic('مني'));
  assert.equal(toLatinDigits('٠١٢٣٤٥٦٧٨٩۰۹'), '01234567890' + '9');
  assert.equal(normalizeArabic('  مينا   جرجس '), 'مينا جرجس');
});

test('search needs every token and ignores order', () => {
  const p = { name: 'إيريني يوسف', phone: '01012345678', area: 'مدينة نصر' };
  const hay = searchTextOf(p);
  assert.ok(matchesTokens(hay, searchTokens('ايريني')));
  assert.ok(matchesTokens(hay, searchTokens('يوسف ايريني')));
  assert.ok(matchesTokens(hay, searchTokens('٠١٠١٢٣')));
  assert.ok(matchesTokens(hay, searchTokens('نصر')));
  assert.ok(!matchesTokens(hay, searchTokens('ايريني مينا')));
  assert.deepEqual(searchTokens('   '), []);
});

test('phone normalisation covers the formats people really type', () => {
  for (const raw of ['01012345678', '٠١٠١٢٣٤٥٦٧٨', '+201012345678', '201012345678', '0020 101 234 5678', '1012345678', '010 1234-5678']) {
    const r = normalizePhone(raw);
    assert.equal(r.value, '01012345678', raw);
    assert.equal(r.valid, true);
    assert.equal(r.kind, 'eg-mobile');
  }
  assert.equal(normalizePhone('+49 151 1234 5678').value, '+4915112345678');
  assert.equal(normalizePhone('+49 151 1234 5678').kind, 'intl');
  assert.equal(normalizePhone('0225551234').kind, 'eg-landline');
  assert.equal(normalizePhone('123').valid, false);
  assert.equal(normalizePhone('').kind, 'empty');
  assert.equal(normalizePhone('01312345678').kind, 'other'); // 013 is not an Egyptian mobile prefix
  assert.equal(telLink('01012345678'), 'tel:+201012345678');
  assert.equal(waLink('01012345678', 'مرحبا'), 'https://wa.me/201012345678?text=%D9%85%D8%B1%D8%AD%D8%A8%D8%A7');
  assert.equal(waLink('+4915112345678'), 'https://wa.me/4915112345678');
  assert.equal(formatPhone('01012345678'), '010 1234 5678');
});

test('dates: arithmetic is calendar based and DST safe', () => {
  assert.equal(D.todayISO(new Date(2026, 10, 25, 23, 59)), '2026-11-25');
  assert.equal(D.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(D.addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(D.addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(D.diffDays('2026-11-25', '2026-04-24'), 215); // spans Egypt's DST change
  assert.equal(D.weekdayOf('2026-11-27'), 5); // Friday
  assert.equal(D.nextWeekdayOnOrAfter('2026-11-25', 5), '2026-11-27');
  assert.equal(D.nextWeekdayOnOrAfter('2026-11-27', 5), '2026-11-27');
  assert.equal(D.formatDateAr('2026-11-27', { weekday: true }), 'الجمعة 27 نوفمبر 2026');
  assert.equal(D.formatDateAr('2026-11-27', { year: false }), '27 نوفمبر');
  assert.equal(D.isValidISO('2026-02-30'), false);
  assert.equal(D.isValidISO('2026-2-3'), false);
  assert.equal(D.isValidISO('2028-02-29'), true);
  assert.equal(D.formatTimeAr(new Date(2026, 0, 1, 19, 5).getTime()), '7:05 م');
  assert.equal(D.formatTimeAr(new Date(2026, 0, 1, 0, 30).getTime()), '12:30 ص');
});

test('dates: age, birthdays and relative wording', () => {
  assert.equal(D.ageFrom('2000-12-01', '2026-11-25'), 25);
  assert.equal(D.ageFrom('2000-11-25', '2026-11-25'), 26);
  assert.equal(D.ageFrom('2030-01-01', '2026-11-25'), null);
  assert.deepEqual(D.nextBirthday('1999-11-25', '2026-11-25'), { iso: '2026-11-25', days: 0, turning: 27 });
  assert.deepEqual(D.nextBirthday('1999-11-24', '2026-11-25'), { iso: '2027-11-24', days: 364, turning: 28 });
  assert.equal(D.nextBirthday('2000-02-29', '2027-02-27').iso, '2027-02-28');
  assert.equal(D.nextBirthday('2000-02-29', '2028-02-27').iso, '2028-02-29');
  const people = [
    { name: 'ب', birthDate: '1999-11-28' },
    { name: 'أ', birthDate: '2001-11-25' },
    { name: 'ج', birthDate: '1998-12-30' },
    { name: 'د', birthDate: null },
  ];
  assert.deepEqual(D.birthdaysWithin(people, '2026-11-25', 7).map((b) => [b.person.name, b.days]), [['أ', 0], ['ب', 3]]);
  assert.deepEqual([0, 1, 2, 5, 12, -1, -2, -5].map(D.relativeDayAr), ['اليوم', 'غداً', 'بعد يومين', 'بعد 5 أيام', 'بعد 12 يوماً', 'أمس', 'منذ يومين', 'منذ 5 أيام']);
});

test('QR payload: random token alphabet, uniformity guard, parsing', () => {
  const t = randomToken(12);
  assert.match(t, /^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{12}$/);
  assert.equal(new Set(Array.from({ length: 500 }, () => randomToken(12))).size, 500);
  // bytes >= 240 are rejected (250, 255, 240); accepted: 3 -> 'D', 30 -> 'A', 59 -> '9', 1 -> 'B'
  const feed = [250, 255, 3, 30, 240, 59, 1, 2];
  let i = 0;
  const rng = (n) => Uint8Array.from({ length: n }, () => feed[i++ % feed.length]);
  assert.equal(randomToken(4, rng), 'DA9B');
  assert.equal(makeQrPayload('HG', 'ABCDEFGH2345'), 'HG-ABCDEFGH2345');
  assert.equal(parseQrPayload(' hg-abcdefgh2345 ', 'HG'), 'ABCDEFGH2345');
  assert.equal(parseQrPayload('XX-ABCDEFGH2345', 'HG'), null);
  assert.equal(parseQrPayload('HG-SHORT', 'HG'), null);
  assert.equal(parseQrPayload('https://evil.example/HG-ABCDEFGH2345', 'HG'), null);
  assert.equal(parseQrPayload(null, 'HG'), null);
});

// ---- absence / follow-up logic ----
const TODAY = '2026-11-25';
const mt = (id, date, extra = {}) => ({ id, date, type: 'regular', status: 'open', audience: 'all', countsForAbsence: true, ...extra });
const meetings = [
  mt('m1', '2026-11-06'),
  mt('m2', '2026-11-13'),
  mt('trip', '2026-11-15', { type: 'trip', countsForAbsence: false }),
  mt('m3', '2026-11-20'),
  mt('cancelled', '2026-11-18', { status: 'cancelled' }),
  mt('srv', '2026-11-19', { type: 'servants', audience: 'servants' }),
  mt('today', TODAY),
];
const ms = (iso) => new Date(iso + 'T12:00:00').getTime();
const person = (id, extra = {}) => ({ id, name: id, kind: 'member', status: 'active', createdAt: ms('2026-10-01'), ...extra });
const att = (meetingId, memberId, state = 'present') => ({ meetingId, memberId, state, date: '' });

test('countedMeetings skips today, cancelled and non-counting meetings', () => {
  assert.deepEqual(countedMeetings(meetings, TODAY).map((m) => m.id), ['m3', 'srv', 'm2', 'm1']);
  const closed = meetings.map((m) => (m.id === 'today' ? { ...m, status: 'closed' } : m));
  assert.equal(countedMeetings(closed, TODAY)[0].id, 'today');
});

test('streaks: consecutive unexplained misses, excused is neutral, joined-later and moved are exempt', () => {
  const members = [
    person('A'), // came last time
    person('B'), // never came
    person('C'), // came m1 only
    person('D'), // excused at m3, absent m2, came m1
    person('E', { createdAt: ms('2026-11-10') }), // joined after m1
    person('F', { status: 'moved' }),
    person('S', { kind: 'servant' }),
  ];
  const index = buildAttendanceIndex([
    att('m3', 'A'), att('m1', 'A'),
    att('m1', 'C'),
    att('m3', 'D', 'excused'), att('m1', 'D'),
    att('srv', 'S'),
  ]);
  const st = computeStreaks({ members, meetings, index, today: TODAY });
  assert.equal(st.get('A').streak, 0);
  assert.equal(st.get('A').missedLast, false);
  assert.equal(st.get('B').streak, 3); // m3, m2, m1 (servants-only meeting doesn't apply to members)
  assert.equal(st.get('B').missedLast, true);
  assert.equal(st.get('C').streak, 2);
  assert.equal(st.get('C').lastPresent, '2026-11-06');
  assert.equal(st.get('D').streak, 1);
  assert.equal(st.get('D').missedLast, false);
  assert.equal(st.get('E').streak, 2); // m1 predates E
  assert.equal(st.get('F').streak, 0);
  assert.equal(st.get('S').streak, 1); // missed m3, but came to the servants-only meeting before it
  assert.equal(st.get('S').lastPresent, '2026-11-19');
});

test('follow-up queue reasons, contact suppression and ordering', () => {
  const members = [
    person('B'),
    person('C'),
    person('C2', { fu: { lastDate: '2026-11-22', nextAt: null } }), // contacted after the last meeting
    person('X', { fu: { nextAt: '2026-11-20', lastDate: '2026-11-10' } }),
    person('N', { fu: { needsAction: true } }),
    person('L', { status: 'lapsed' }),
    person('Sv', { kind: 'servant' }),
  ];
  const index = buildAttendanceIndex([att('m1', 'C'), att('m1', 'C2'), att('m3', 'X'), att('m3', 'N'), att('m3', 'L')]);
  const streaks = computeStreaks({ members, meetings, index, today: TODAY });
  const q = buildQueues({ members, streaks, today: TODAY, threshold: 3 });
  const byId = Object.fromEntries(q.map((r) => [r.member.id, r]));
  assert.deepEqual(byId.B.reasons, ['frequent']);
  assert.deepEqual(byId.C.reasons, ['missedLast']); // streak 2 < 3
  assert.equal(byId.C2, undefined); // contacted since the last meeting
  assert.deepEqual(byId.X.reasons, ['due']);
  assert.equal(byId.X.overdueDays, 5);
  assert.deepEqual(byId.N.reasons, ['needsAction']);
  assert.equal(byId.L, undefined); // lapsed people are not chased automatically
  assert.equal(byId.Sv, undefined);
  assert.equal(q[0].member.id, 'N'); // needs-action first
  assert.equal(q[1].member.id, 'B'); // then the longest streak
});

test('meetingSummary counts present members/servants, excused and the absent list', () => {
  const members = [person('A'), person('B'), person('C'), person('S', { kind: 'servant' }), person('L', { status: 'lapsed' })];
  const index = buildAttendanceIndex([att('m3', 'A'), att('m3', 'S'), att('m3', 'C', 'excused')]);
  const s = meetingSummary(meetings.find((m) => m.id === 'm3'), members, index);
  assert.equal(s.members, 1);
  assert.equal(s.servants, 1);
  assert.equal(s.present, 2);
  assert.equal(s.excused, 1);
  assert.deepEqual(s.absent.map((m) => m.id), ['B']); // lapsed people aren't listed as "absent today"
  assert.equal(attKey('m3', 'A'), 'm3__A');
});

test('csv: quoting, formula guard, BOM and text columns', () => {
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('line1\nline2'), '"line1\nline2"');
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell('@cmd'), "'@cmd");
  assert.equal(csvCell('+201012345678'), '+201012345678');
  assert.equal(csvCell(null), '');
  const out = toCSV([['الاسم', 'الهاتف'], ['مينا', textCol('01012345678')]]);
  assert.ok(out.startsWith('﻿الاسم,الهاتف\r\n'));
  assert.ok(out.endsWith('مينا,="01012345678"\r\n'));
});

test('permissions: admins manage, servants operate', () => {
  const a = can('admin');
  const s = can('servant');
  assert.ok(a.editMember && a.manageMeetings && a.manageTeam && a.exportData);
  assert.ok(!s.editMember && !s.manageMeetings && !s.manageTeam && !s.exportData && !s.deleteMember && !s.createServantProfile);
  assert.ok(s.markAttendance && s.addFollowUp && s.addMember);
});
