// Validation + cleaning of a member/servant form. Used by the form (to show errors) and by the
// store (so nothing invalid is ever written). Pure functions, no DOM.
import { normalizePhone } from './phone.js';
import { isValidISO, ageFrom, todayISO } from './dates.js';

const STATUSES = ['active', 'irregular', 'lapsed', 'moved'];
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const squash = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const text = (s, max) => String(s ?? '').trim().slice(0, max);

/**
 * @param input  raw form values
 * @param opts   { requirePhone: true }
 * @returns { value, errors }   errors is { field: message } (empty when valid)
 */
export function cleanMemberInput(input, { requirePhone = true, today = todayISO() } = {}) {
  const errors = {};
  const value = {};

  value.kind = input.kind === 'servant' ? 'servant' : 'member';

  value.name = squash(input.name);
  if (value.name.length < 2) errors.name = 'اكتب الاسم (حرفان على الأقل)';
  else if (value.name.length > 120) errors.name = 'الاسم طويل جداً';

  const phone = normalizePhone(input.phone);
  value.phone = phone.value;
  if (!phone.value) {
    if (requirePhone) errors.phone = 'اكتب رقم الموبايل';
  } else if (!phone.valid) errors.phone = 'رقم الموبايل غير صحيح';

  const birth = String(input.birthDate ?? '').trim();
  if (!birth) value.birthDate = null;
  else if (!isValidISO(birth)) {
    value.birthDate = null;
    errors.birthDate = 'تاريخ الميلاد غير صحيح';
  } else {
    const age = ageFrom(birth, today);
    if (age === null || age > 100) errors.birthDate = 'تاريخ الميلاد غير منطقي';
    value.birthDate = birth;
  }

  const grad = String(input.gradYear ?? '').trim();
  if (!grad) value.gradYear = null;
  else {
    const y = Number(grad);
    if (!Number.isInteger(y) || y < 1980 || y > 2100) errors.gradYear = 'سنة التخرج غير صحيحة';
    value.gradYear = Number.isInteger(y) ? y : null;
  }

  value.area = text(input.area, 120);
  value.college = text(input.college, 120);
  value.job = text(input.job, 120);
  value.confessor = text(input.confessor, 120);
  value.needs = text(input.needs, 2000);
  value.notes = text(input.notes, 2000);
  value.status = STATUSES.includes(input.status) ? input.status : 'active';
  value.assignedTo = squash(input.assignedTo).toLowerCase() || null;
  value.duty = value.kind === 'servant' ? text(input.duty, 120) || null : null;

  // A servant's Google e-mail links the profile to their team (login) entry. Optional.
  const email = String(input.email ?? '').trim().toLowerCase();
  if (value.kind === 'servant' && email) {
    if (!EMAIL_RE.test(email) || email.length > 120) errors.email = 'البريد الإلكتروني غير صحيح';
    value.email = email;
  } else value.email = null;

  return { value, errors };
}

export const hasErrors = (errors) => Object.keys(errors).length > 0;

/** Profile completeness hints for the list (the "missing data" badge). */
export function missingFields(m) {
  const out = [];
  if (!m.birthDate) out.push('تاريخ الميلاد');
  if (!m.area) out.push('المنطقة');
  return out;
}
