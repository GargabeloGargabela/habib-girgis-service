// Phone helpers (Egypt first). Stored value is normalised: Egyptian mobiles as 01XXXXXXXXX,
// Egyptian landlines as 0XXXXXXXXX, other international numbers as +digits.
import { toLatinDigits } from './arabic.js';

const EG_MOBILE = /^01[0125]\d{8}$/;
const EG_LANDLINE = /^0[2-9]\d{7,9}$/; // 02 Cairo, 03 Alexandria, 04x-09x governorates

/** @returns {{value:string, kind:'empty'|'eg-mobile'|'eg-landline'|'intl'|'other', valid:boolean}} */
export function normalizePhone(raw) {
  const s = toLatinDigits(raw).trim();
  if (!s) return { value: '', kind: 'empty', valid: false };
  const plus = s.startsWith('+');
  const zeros = s.startsWith('00');
  let d = s.replace(/\D/g, '');
  if (zeros) d = d.slice(2);

  if (plus || zeros) {
    if (d.startsWith('20')) {
      const national = '0' + d.slice(2);
      if (EG_MOBILE.test(national)) return { value: national, kind: 'eg-mobile', valid: true };
      if (EG_LANDLINE.test(national)) return { value: national, kind: 'eg-landline', valid: true };
    }
    return { value: '+' + d, kind: 'intl', valid: d.length >= 8 && d.length <= 15 };
  }
  if (/^201[0125]\d{8}$/.test(d)) return { value: '0' + d.slice(2), kind: 'eg-mobile', valid: true }; // 20 typed without +
  if (EG_MOBILE.test(d)) return { value: d, kind: 'eg-mobile', valid: true };
  if (/^1[0125]\d{8}$/.test(d)) return { value: '0' + d, kind: 'eg-mobile', valid: true }; // leading 0 forgotten
  if (EG_LANDLINE.test(d)) return { value: d, kind: 'eg-landline', valid: true };
  // A national-looking number (leading 0) that fits no Egyptian pattern is almost always a typo (a digit too many or few).
  return { value: d, kind: 'other', valid: !d.startsWith('0') && d.length >= 7 && d.length <= 15 };
}

/** 01012345678 -> "010 1234 5678"; anything else is shown as stored. */
export function formatPhone(value) {
  const v = String(value ?? '');
  return EG_MOBILE.test(v) ? `${v.slice(0, 3)} ${v.slice(3, 7)} ${v.slice(7)}` : v;
}

/** tel: link in international form, or null when there is no number. */
export function telLink(phone) {
  const n = normalizePhone(phone);
  if (n.kind === 'eg-mobile' || n.kind === 'eg-landline') return `tel:+20${n.value.slice(1)}`;
  return n.value ? `tel:${n.value}` : null;
}

/** Digits for wa.me, or null when it cannot be a WhatsApp number (landline / unknown format). */
export function waDigits(phone) {
  const n = normalizePhone(phone);
  if (n.kind === 'eg-mobile') return '20' + n.value.slice(1);
  if (n.kind === 'intl' && n.valid) return n.value.slice(1);
  return null;
}

export function waLink(phone, text) {
  const d = waDigits(phone);
  return d ? `https://wa.me/${d}${text ? `?text=${encodeURIComponent(text)}` : ''}` : null;
}
