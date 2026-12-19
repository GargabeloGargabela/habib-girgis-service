// Moving people from one service to another: the platform owner's tool for a class that grows up into the next year's service.
// The plan is built here without touching the database (so it is unit-tested); the store sends the batches and the screen shows the result.
//
// What a move does, per person:
//   * the target service gets a NEW record with the same document id and the SAME QR code, so the printed card keeps working;
//   * the old record stays where it is, marked "moved", with its attendance and follow-up history (nothing is deleted).
// Both writes travel in one batch, so nobody is ever lost or listed twice half-way.
import { checkServiceId } from './identity.js';

/** People per batch: a person is two writes and a batch holds at most RULES_SAFE_BATCH (4) writes. tests/transfer.test.js keeps the two in step. */
export const PEOPLE_PER_BATCH = 2;

/** The longest "notes" text the rules accept (validMember in firestore.rules). */
export const NOTES_MAX = 2000;

/** What travels with the person. Everything else belongs to the old service (who follows him up, his follow-up summary, his duty). */
export const CARRIED_FIELDS = Object.freeze(['kind', 'name', 'phone', 'birthDate', 'gradYear', 'area', 'college', 'job', 'confessor', 'needs', 'email', 'qr']);

/** '' when this person can be moved, otherwise an Arabic reason. Only the people a service serves move; a servant stays (his login and dues are in his service). */
export function whyNotMovable(p) {
  if (!p || !p.id) return 'غير موجود';
  if (p.kind !== 'member') return 'الخادم يبقى في خدمته (حسابه وماليّاته فيها)';
  if (p.status === 'moved') return 'مُعلَّم بأنه انتقل من قبل';
  if (!p.qr) return 'بلا كود حضور';
  return '';
}

/** Adds a line to the end of a text without ever passing `max` characters: the oldest part of a long text is cut off, not the new line. */
export function appendLine(text, line, max = NOTES_MAX) {
  const base = String(text ?? '').trimEnd();
  if (!base) return line.slice(0, max);
  const room = max - line.length - 1; // one character for the line break
  if (room <= 0) return line.slice(0, max);
  return (base.length > room ? '…' + base.slice(base.length - room + 1) : base) + '\n' + line;
}

/**
 * Plans the move of `people` (member documents of the service `fromId`) to the service `toId`.
 * `info` is { fromId, fromName, toId, toName, by (the owner's e-mail), nowMs, today ('YYYY-MM-DD') }.
 * Returns { ok: true, moved: [{id, name}], skipped: [{id, name, reason}], batches } where each batch is a list of at most 4 write operations
 * (the format of backend.batch), or { ok: false, error, skipped? }.
 */
export function planTransfer(people, { fromId, fromName = '', toId, toName = '', by, nowMs, today }) {
  const badId = checkServiceId(fromId) || checkServiceId(toId);
  if (badId) return { ok: false, error: badId };
  if (fromId === toId) return { ok: false, error: 'الخدمة التي ستنتقل إليها هي نفسها الخدمة الحالية' };
  if (!by) return { ok: false, error: 'غير مسموح' };

  const seen = new Set();
  const movable = [];
  const skipped = [];
  for (const p of people || []) {
    if (p?.id && seen.has(p.id)) continue; // the same person picked twice
    if (p?.id) seen.add(p.id);
    const reason = whyNotMovable(p);
    if (reason) skipped.push({ id: p?.id || '', name: p?.name || '', reason });
    else movable.push(p);
  }
  if (!movable.length) return { ok: false, error: 'لا يوجد أحد يمكن نقله من المحدَّدين', skipped };

  const pairs = movable.map((p) => {
    const fresh = {};
    for (const key of CARRIED_FIELDS) if (p[key] !== undefined) fresh[key] = p[key];
    Object.assign(fresh, {
      status: 'active',
      assignedTo: null,
      duty: null,
      notes: appendLine(p.notes, `نُقل من «${fromName}» بتاريخ ${today}`),
      createdAt: nowMs,
      createdBy: by,
      updatedAt: nowMs,
      updatedBy: by,
    });
    return [
      { op: 'set', path: `services/${toId}/members/${p.id}`, data: fresh }, // the same id: moving back later restores his old history there
      { op: 'update', path: `services/${fromId}/members/${p.id}`, data: { status: 'moved', notes: appendLine(p.notes, `نُقل إلى «${toName}» بتاريخ ${today}`), updatedAt: nowMs, updatedBy: by } },
    ];
  });

  const batches = [];
  for (let i = 0; i < pairs.length; i += PEOPLE_PER_BATCH) batches.push(pairs.slice(i, i + PEOPLE_PER_BATCH).flat());
  return { ok: true, moved: movable.map((p) => ({ id: p.id, name: p.name })), skipped, batches };
}
