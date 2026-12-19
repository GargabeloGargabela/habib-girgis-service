// CSV export that opens correctly in Excel with Arabic text (UTF-8 BOM), keeps phone numbers'
// leading zero (textCol), and can't be abused for spreadsheet-formula injection from names or notes.

const PLAIN_NUMBER = /^\+?\d[\d\s]*$/;

/** Wrap a value that must stay text in Excel (e.g. phone numbers with a leading 0). */
export const textCol = (v) => ({ csvText: String(v ?? '') });

export function csvCell(value) {
  // A real number can never be a formula, and a negative one (a balance, an expense) must stay a number for Excel.
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (value && typeof value === 'object' && 'csvText' in value) {
    return value.csvText === '' ? '' : `="${value.csvText.replace(/"/g, '""')}"`;
  }
  let s = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s) && !PLAIN_NUMBER.test(s)) s = "'" + s;
  if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

/** Rows -> CSV text with a BOM and CRLF line ends. */
export const toCSV = (rows) => '﻿' + rows.map((r) => r.map(csvCell).join(',') + '\r\n').join('');

export const csvBlob = (rows) => new Blob([toCSV(rows)], { type: 'text/csv;charset=utf-8' });

/**
 * Parses CSV/TSV text into rows of strings. Excel in Arabic regions saves with ";" (or tabs), so the
 * delimiter is detected from the first line. Handles quotes, doubled quotes, CRLF and a BOM.
 */
export function parseCSV(text) {
  const s = String(text ?? '').replace(/^﻿/, '');
  const first = s.split(/\r?\n/).find((l) => l.trim()) || '';
  const count = (ch) => {
    let n = 0;
    let quoted = false;
    for (const c of first) {
      if (c === '"') quoted = !quoted;
      else if (!quoted && c === ch) n++;
    }
    return n;
  };
  const best = [',', ';', '\t'].map((d) => [d, count(d)]).sort((a, b) => b[1] - a[1])[0];
  const D = best[1] > 0 ? best[0] : ',';

  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    cell = '';
    if (row.some((x) => x.trim() !== '')) rows.push(row);
    row = [];
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === D) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      endRow();
    } else cell += c;
  }
  endRow();
  return rows;
}
