// Turns a parsed CSV (array of rows) into people ready to import. Pure: no DOM, no Firebase.
// Accepts Arabic or English column titles, Arabic digits, several date layouts, and the way our own
// export writes phones (="0101...") so a downloaded list can be edited and imported back.
import { normalizeArabic, toLatinDigits } from './arabic.js';
import { isoOf, isValidISO, todayISO } from './dates.js';
import { cleanMemberInput, hasErrors } from './member-schema.js';

const FIELDS = {
  name: ['الاسم', 'الاسم الكامل', 'اسم', 'name', 'full name', 'fullname'],
  phone: ['الموبايل', 'رقم الموبايل', 'موبايل', 'الهاتف', 'رقم الهاتف', 'التليفون', 'رقم التليفون', 'تليفون', 'phone', 'mobile', 'tel'],
  area: ['المنطقة', 'منطقة', 'العنوان', 'السكن', 'area', 'address'],
  college: ['الكلية', 'الكلية / المؤهل', 'المؤهل', 'college', 'faculty'],
  job: ['الوظيفة', 'العمل', 'job', 'work'],
  birthDate: ['تاريخ الميلاد', 'الميلاد', 'birthdate', 'birth date', 'birthday', 'dob'],
  gradYear: ['سنة التخرج', 'التخرج', 'gradyear', 'graduation year'],
  confessor: ['أب الاعتراف', 'اب الاعتراف', 'الأب الروحي', 'الاب الروحي', 'confessor'],
  needs: ['احتياجاته ومشاكله', 'احتياجاته', 'الاحتياجات', 'احتياجات', 'needs'],
  notes: ['ملاحظات', 'ملاحظه', 'notes'],
  kind: ['النوع', 'kind', 'type'],
  status: ['الحالة', 'status'],
  duty: ['الخدمة (للخدام)', 'الخدمة', 'duty'],
};

const key = (s) => normalizeArabic(s).replace(/[^\p{L}\p{N}]+/gu, '');
const HEADER_MAP = new Map();
for (const [field, names] of Object.entries(FIELDS)) for (const n of names) HEADER_MAP.set(key(n), field);

/** Removes the Excel text-wrapper (="...") and the apostrophe our export adds before = + - @. */
export const unwrap = (v) =>
  String(v ?? '')
    .trim()
    .replace(/^="(.*)"$/s, '$1')
    .replace(/^'(?=[=+\-@])/, '');

/** '' for empty, null when the text isn't a date we understand, otherwise YYYY-MM-DD. */
export function toISODate(raw) {
  const s = toLatinDigits(unwrap(raw)).trim();
  if (!s) return '';
  const ok = (y, m, d) => (isValidISO(isoOf(y, m, d)) ? isoOf(y, m, d) : null);
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:\D.*)?$/);
  if (m) return ok(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) {
    let day = +m[1];
    let month = +m[2];
    if (month > 12 && day <= 12) [day, month] = [month, day]; // typed month-first
    return ok(+m[3], month, day);
  }
  return null;
}

function statusOf(raw) {
  const v = key(raw);
  if (!v) return { value: 'active' };
  if (/^(نشط|active)/.test(v)) return { value: 'active' };
  if (/^(متقطع|irregular)/.test(v)) return { value: 'irregular' };
  if (/^(منقطع|lapsed)/.test(v)) return { value: 'lapsed' };
  if (/^(انتقل|moved)/.test(v)) return { value: 'moved' };
  return { value: 'active', unknown: true };
}

export const IMPORT_LIMIT = 1500;

/**
 * @param matrix   rows from parseCSV (first row = column titles)
 * @param members  people already in the service (to flag duplicates)
 * @returns {{ ok:boolean, error?:string, items:Array, ignored:string[] }}
 *   item = { line, input, errors, warnings, dup }  (input is the cleaned member value)
 */
export function parseImportRows(matrix, { members = [], today = todayISO() } = {}) {
  if (!matrix.length) return { ok: false, error: 'الملف فارغ.', items: [], ignored: [] };
  const head = matrix[0].map((h) => HEADER_MAP.get(key(h)) || null);
  if (!head.includes('name')) {
    return { ok: false, error: 'لم أجد عمود «الاسم». يجب أن يحتوي الصف الأول على أسماء الأعمدة (الاسم، الموبايل، ...). حمّل النموذج واتبعه.', items: [], ignored: [] };
  }
  if (matrix.length - 1 > IMPORT_LIMIT) {
    return { ok: false, error: `الملف يحتوي أكثر من ${IMPORT_LIMIT} صف. قسّمه إلى ملفين أو أكثر.`, items: [], ignored: [] };
  }
  const ignored = matrix[0].filter((h, i) => !head[i] && String(h).trim());

  const knownPhones = new Map(members.filter((m) => m.phone).map((m) => [m.phone, m.name]));
  const knownNames = new Map(members.map((m) => [normalizeArabic(m.name), m.name]));
  const seenPhones = new Set();
  const seenNames = new Set();
  const items = [];

  matrix.slice(1).forEach((cells, i) => {
    const raw = {};
    head.forEach((f, c) => {
      if (f && cells[c] !== undefined) raw[f] = unwrap(cells[c]);
    });
    const warnings = [];

    const birth = toISODate(raw.birthDate);
    if (birth === null) warnings.push(`تاريخ الميلاد «${raw.birthDate}» غير مفهوم وسيُترك فارغاً`);
    const gradText = toLatinDigits(raw.gradYear || '').match(/\d{4}/)?.[0] || '';
    let gradYear = gradText;
    if (gradText && (+gradText < 1980 || +gradText > 2100)) {
      warnings.push(`سنة التخرج «${gradText}» غير منطقية وستُترك فارغة`);
      gradYear = '';
    } else if (raw.gradYear && !gradText) warnings.push(`سنة التخرج «${raw.gradYear}» غير مفهومة وستُترك فارغة`);
    const st = statusOf(raw.status);
    if (st.unknown) warnings.push(`الحالة «${raw.status}» غير معروفة، وستُسجَّل «نشط»`);

    const { value, errors } = cleanMemberInput(
      {
        ...raw,
        birthDate: birth || '',
        gradYear,
        kind: /^(خادم|خادمه|servant)/.test(key(raw.kind)) ? 'servant' : 'member',
        status: st.value,
      },
      { requirePhone: false, today },
    );

    let dup = null;
    if (!hasErrors(errors)) {
      const nm = normalizeArabic(value.name);
      if (value.phone && knownPhones.has(value.phone)) dup = `رقمه مسجّل لـ «${knownPhones.get(value.phone)}»`;
      else if (knownNames.has(nm)) dup = 'الاسم مسجّل بالفعل';
      else if (value.phone && seenPhones.has(value.phone)) dup = 'الرقم مكرر داخل الملف';
      else if (seenNames.has(nm)) dup = 'الاسم مكرر داخل الملف';
      if (value.phone) seenPhones.add(value.phone);
      seenNames.add(nm);
    }
    items.push({ line: i + 2, input: value, errors, warnings, dup });
  });

  return { ok: true, items, ignored };
}

/** A starter file people can fill in (header + one example row). */
export function templateRows() {
  return [
    ['الاسم', 'الموبايل', 'المنطقة', 'الكلية / المؤهل', 'الوظيفة', 'تاريخ الميلاد', 'سنة التخرج', 'أب الاعتراف', 'احتياجاته ومشاكله', 'ملاحظات', 'النوع', 'الحالة'],
    ['مثال: مينا جورج', { csvText: '01012345678' }, 'شبرا', 'هندسة', 'مهندس', '1999-03-15', '2022', '', '', '', 'مخدوم', 'نشط'],
  ];
}
