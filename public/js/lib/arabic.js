// Arabic-aware text helpers: digit conversion, normalisation and forgiving name search.

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
// harakat, dagger alef, Quranic marks, tatweel
const MARKS = /[ً-ٰٟۖ-ۭـ]/g;
const INVISIBLE = /[​-‏‪-‮⁦-⁩﻿]/g;

export function toLatinDigits(s) {
  return String(s ?? '').replace(/[٠-٩۰-۹]/g, (c) => {
    const i = AR_DIGITS.indexOf(c);
    return String(i >= 0 ? i : FA_DIGITS.indexOf(c));
  });
}

/** Lower-cases, strips marks/tatweel, folds alef/yaa/taa-marbuta/hamza variants, Latin digits. */
export function normalizeArabic(s) {
  return toLatinDigits(s)
    .toLowerCase()
    .replace(INVISIBLE, '')
    .replace(MARKS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

export const searchTokens = (query) => normalizeArabic(query).split(' ').filter(Boolean);

/**
 * `haystack` comes from searchTextOf(). Every word of the query must appear; failing that, the
 * whole query with spaces removed may appear in the spaceless text, so a name typed as one word
 * still finds the same name written as two words.
 */
export function matchesTokens(haystack, tokens) {
  if (!tokens.length) return true;
  if (tokens.every((t) => haystack.includes(t))) return true;
  return haystack.replace(/ /g, '').includes(tokens.join(''));
}

/** Normalised text a person is searched by (name, phone, area, college, job). */
export function searchTextOf(p) {
  return normalizeArabic([p.name, p.phone, p.area, p.college, p.job].filter(Boolean).join(' '));
}
