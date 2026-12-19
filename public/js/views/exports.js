// Spreadsheet and backup exports. The row builders are pure (unit-tested in tests/exports.test.js).
import { textCol } from '../lib/csv.js';
import { KIND, STATUS, FU_OUTCOMES } from '../lib/labels.js';
import { attKey, buildAttendanceIndex, expectedFor } from '../lib/absence.js';

const collator = new Intl.Collator('ar');
const byName = (a, b) => collator.compare(a.name || '', b.name || '');

export function membersRows(members, staff = []) {
  const staffName = (email) => (email ? staff.find((s) => s.id === email)?.name || email : '');
  const header = ['الاسم', 'النوع', 'الحالة', 'الموبايل', 'المنطقة', 'الكلية / المؤهل', 'الوظيفة', 'تاريخ الميلاد', 'سنة التخرج', 'أب الاعتراف', 'الخادم المسؤول', 'آخر متابعة', 'نتيجة آخر متابعة', 'احتياجاته ومشاكله', 'ملاحظات', 'الخدمة (للخدام)', 'بريد الدخول (للخدام)'];
  const rows = [...members].sort(byName).map((m) => [
    m.name,
    KIND[m.kind] || KIND.member,
    STATUS[m.status] || STATUS.active,
    textCol(m.phone),
    m.area,
    m.college,
    m.job,
    m.birthDate || '',
    m.gradYear || '',
    m.confessor,
    staffName(m.assignedTo),
    m.fu?.lastDate || '',
    FU_OUTCOMES[m.fu?.lastOutcome] || '',
    m.needs,
    m.notes,
    m.duty || '',
    m.email || '',
  ]);
  return [header, ...rows];
}

/**
 * One row per person, one column per (non-cancelled, past) meeting: present / excused / absent / a dash (not expected),
 * then totals. The percentage ignores excused absences.
 */
export function attendanceRows({ members, meetings, attendance }, today) {
  const index = buildAttendanceIndex(attendance);
  const list = meetings
    .filter((m) => m.status !== 'cancelled' && m.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)));
  const header = ['الاسم', 'النوع', 'الحالة', 'الموبايل', ...list.map((m) => (m.title ? `${m.date} ${m.title}` : m.date)), 'مرات الحضور', 'مرات الاعتذار', 'مرات الغياب', 'نسبة الحضور %'];
  const rows = [...members].sort(byName).map((p) => {
    let present = 0;
    let excused = 0;
    let absent = 0;
    const cells = list.map((m) => {
      const rec = index.get(attKey(m.id, p.id));
      if (rec?.state === 'present') {
        present++;
        return 'حاضر';
      }
      if (rec?.state === 'excused') {
        excused++;
        return 'معتذر';
      }
      if (expectedFor(m, [p]).length) {
        absent++;
        return 'غائب';
      }
      return '—';
    });
    const pct = present + absent ? Math.round((100 * present) / (present + absent)) : '';
    return [p.name, KIND[p.kind] || KIND.member, STATUS[p.status] || STATUS.active, textCol(p.phone), ...cells, present, excused, absent, pct];
  });
  return [header, ...rows];
}

const clean = (doc) => Object.fromEntries(Object.entries(doc).filter(([k]) => !k.startsWith('_')));

/** Full backup as JSON text (everything in the service except internal sync flags). */
export function backupJson(data, { serviceId, exportedAt = new Date().toISOString() } = {}) {
  const out = { app: 'habib-girgis-service', format: 1, serviceId, exportedAt };
  for (const [name, list] of Object.entries(data)) out[name] = list.map(clean);
  return JSON.stringify(out, null, 1);
}
