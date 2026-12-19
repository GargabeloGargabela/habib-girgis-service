// Pure business logic: who is absent, who needs follow-up. No DOM, no Firebase.
import { diffDays, isoFromMs } from './dates.js';

export const attKey = (meetingId, memberId) => `${meetingId}__${memberId}`;

export function buildAttendanceIndex(list) {
  const map = new Map();
  for (const a of list) map.set(attKey(a.meetingId, a.memberId), a);
  return map;
}

const ACTIVE = ['active', 'irregular'];

/** Date from which a person is expected at meetings (the day they were registered). */
export function joinedISO(p) {
  return typeof p.createdAt === 'number' ? isoFromMs(p.createdAt) : null;
}

/**
 * Meetings that count towards absence, newest first. A meeting counts once its day has passed (or
 * it was closed), never when cancelled, and never when "counts for absence" is off (trips, events).
 */
export function countedMeetings(meetings, today) {
  return meetings
    .filter(
      (m) =>
        m.status !== 'cancelled' &&
        m.countsForAbsence !== false &&
        (m.date < today || (m.date === today && m.status === 'closed')),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || String(b.id).localeCompare(String(a.id)));
}

/** People expected at a meeting: active/irregular, already registered, right audience. */
export function expectedFor(meeting, people) {
  return people.filter((p) => {
    if (!ACTIVE.includes(p.status)) return false;
    if (meeting.audience === 'servants' && p.kind !== 'servant') return false;
    const joined = joinedISO(p);
    return !joined || joined <= meeting.date;
  });
}

/**
 * Per person: consecutive unexcused misses, newest meeting first. An excused absence is neutral
 * (neither adds to nor breaks the streak); the first "present" ends it. Servants are measured
 * against every counted meeting, members only against meetings meant for them. People who moved
 * to another service are exempt, and meetings before a person was registered don't count.
 * @returns {Map<string,{streak:number, missedLast:boolean, lastPresent:string|null, lastMeetingDate:string|null}>}
 */
export function computeStreaks({ members, meetings, index, today, window = 8 }) {
  const counted = countedMeetings(meetings, today);
  const forMembers = counted.filter((m) => m.audience !== 'servants');
  const out = new Map();
  for (const p of members) {
    const entry = { streak: 0, missedLast: false, lastPresent: null, lastMeetingDate: null };
    out.set(p.id, entry);
    if (p.status === 'moved') continue;
    const joined = joinedISO(p);
    const list = p.kind === 'servant' ? counted : forMembers;
    let lastState = null;
    let seen = 0;
    for (const m of list) {
      if (seen >= window || (joined && m.date < joined)) break;
      seen++;
      const rec = index.get(attKey(m.id, p.id));
      const state = rec ? rec.state : 'absent';
      if (lastState === null) {
        lastState = state;
        entry.lastMeetingDate = m.date;
      }
      if (state === 'present') {
        entry.lastPresent = m.date;
        break;
      }
      if (state === 'absent') entry.streak++;
    }
    entry.missedLast = lastState === 'absent';
  }
  return out;
}

const RANK = { needsAction: 0, frequent: 1, due: 2, missedLast: 3 };

/**
 * The follow-up (pastoral visit) list: members (not servants) who are active or irregular and
 *  - needsAction: the last contact was flagged "needs action"
 *  - frequent:    missed `threshold` or more meetings in a row
 *  - due:         a next-contact date was set and has arrived
 *  - missedLast:  missed the latest meeting and nobody contacted them since it
 * @returns {Array<{member, reasons:string[], streak:number, lastPresent:string|null, overdueDays:number}>}
 */
export function buildQueues({ members, streaks, today, threshold = 3 }) {
  const rows = [];
  for (const member of members) {
    if (member.kind !== 'member' || !ACTIVE.includes(member.status)) continue;
    const st = streaks.get(member.id) || { streak: 0, missedLast: false, lastPresent: null, lastMeetingDate: null };
    const fu = member.fu || {};
    const reasons = [];
    let overdueDays = 0;
    if (fu.needsAction) reasons.push('needsAction');
    if (st.streak >= threshold) reasons.push('frequent');
    if (fu.nextAt && fu.nextAt <= today) {
      reasons.push('due');
      overdueDays = diffDays(today, fu.nextAt);
    }
    if (st.missedLast && st.streak < threshold) {
      const contacted = !!(fu.lastDate && st.lastMeetingDate && fu.lastDate >= st.lastMeetingDate);
      if (!contacted) reasons.push('missedLast');
    }
    if (reasons.length) rows.push({ member, reasons, streak: st.streak, lastPresent: st.lastPresent, overdueDays });
  }
  const rank = (r) => Math.min(...r.reasons.map((x) => RANK[x]));
  return rows.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      b.streak - a.streak ||
      b.overdueDays - a.overdueDays ||
      String(a.member.name).localeCompare(String(b.member.name), 'ar'),
  );
}

/** Counts for one meeting plus the list of people who are expected but have no record. */
export function meetingSummary(meeting, members, index) {
  let present = 0;
  let servants = 0;
  let excused = 0;
  for (const p of members) {
    const rec = index.get(attKey(meeting.id, p.id));
    if (!rec) continue;
    if (rec.state === 'present') {
      if (p.kind === 'servant') servants++;
      else present++;
    } else if (rec.state === 'excused') excused++;
  }
  const expected = expectedFor(meeting, members);
  const absent = expected.filter((p) => !index.has(attKey(meeting.id, p.id)));
  return { members: present, servants, present: present + servants, excused, absent, expected: expected.length };
}

/** Short Arabic wording for a streak, e.g. "missed 3 times in a row". */
export function describeStreak(streak) {
  if (streak <= 0) return '';
  if (streak === 1) return 'غاب مرة';
  if (streak === 2) return 'غاب مرتين متتاليتين';
  return `غاب ${streak} مرات متتالية`;
}
