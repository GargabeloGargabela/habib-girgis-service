import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV, toCSV, textCol } from '../public/js/lib/csv.js';
import { parseImportRows, toISODate, templateRows, unwrap, IMPORT_LIMIT } from '../public/js/lib/import.js';
import { membersRows, attendanceRows, backupJson } from '../public/js/views/exports.js';
import { normalizePhone } from '../public/js/lib/phone.js';

const TODAY = '2026-11-27';
const csv = (rows) => parseCSV(toCSV(rows));

test('parseCSV: BOM, quotes, doubled quotes, embedded commas and newlines, CRLF, blank lines', () => {
  const text = '﻿a,b,c\r\n1,"x, y","line1\nline2"\r\n\r\n"say ""hi""",,3\r\n';
  assert.deepEqual(parseCSV(text), [
    ['a', 'b', 'c'],
    ['1', 'x, y', 'line1\nline2'],
    ['say "hi"', '', '3'],
  ]);
});

test('parseCSV: picks the delimiter Excel used (; or tab) from the first line', () => {
  assert.deepEqual(parseCSV('الاسم;الموبايل\nمينا;0101'), [['الاسم', 'الموبايل'], ['مينا', '0101']]);
  assert.deepEqual(parseCSV('a\tb\n1\t2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCSV('"a;b",c\n1,2'), [['a;b', 'c'], ['1', '2']]); // ; inside quotes does not count
});

test('toCSV -> parseCSV round-trips text, quotes, newlines and our phone wrapper', () => {
  const rows = [['الاسم', 'الموبايل', 'ملاحظات'], ['مينا "الكبير"', textCol('01012345678'), 'سطر 1\nسطر 2, وفاصلة'], ['=SUM(A1)', '', '+1']];
  const back = csv(rows);
  assert.equal(back[1][0], 'مينا "الكبير"');
  assert.equal(back[1][1], '="01012345678"');
  assert.equal(back[1][2], 'سطر 1\nسطر 2, وفاصلة');
  assert.equal(back[2][0], "'=SUM(A1)"); // formulas are neutralised on export
  assert.equal(unwrap(back[1][1]), '01012345678');
  assert.equal(unwrap(back[2][0]), '=SUM(A1)'); // ... and restored on import
});

test('toISODate understands ISO, day-first, month-first (when unambiguous), Arabic digits', () => {
  assert.equal(toISODate('1999-03-15'), '1999-03-15');
  assert.equal(toISODate('15/03/1999'), '1999-03-15');
  assert.equal(toISODate('3/15/1999'), '1999-03-15'); // 15 can only be a day
  assert.equal(toISODate('٢٠٠٠-٠٥-٠١'), '2000-05-01');
  assert.equal(toISODate('1999/3/5'), '1999-03-05');
  assert.equal(toISODate('1999-03-15 00:00:00'), '1999-03-15');
  assert.equal(toISODate(''), '');
  assert.equal(toISODate('31/02/1999'), null);
  assert.equal(toISODate('كذا'), null);
});

test('normalizePhone refuses a wrong-length 01 number instead of storing a typo', () => {
  assert.equal(normalizePhone('010987654321').valid, false); // 12 digits
  assert.equal(normalizePhone('0109876543').valid, false); // 10 digits
  assert.equal(normalizePhone('01098765432').valid, true);
  assert.equal(normalizePhone('1098765432').value, '01098765432'); // Excel dropped the leading zero
  assert.equal(normalizePhone('+201098765432').value, '01098765432');
  assert.equal(normalizePhone('٠١٠٩٨٧٦٥٤٣٢').value, '01098765432');
  assert.equal(normalizePhone('+49 151 1234 5678').valid, true); // foreign numbers are fine with a +
});

test('parseImportRows: maps Arabic/English headers, cleans values, reports problems per row', () => {
  const existing = [{ id: 'm1', name: 'أحمد علي', phone: '01000000001' }];
  const matrix = [
    ['الاسم', 'رقم الموبايل', 'المنطقة', 'تاريخ الميلاد', 'سنة التخرج', 'النوع', 'الحالة', 'عمود غريب'],
    ['مينا جورج', '="01012345678"', 'شبرا', '15/03/1999', '٢٠٢٢', 'مخدوم', 'نشط', 'x'],
    ['  بيشوي   سمير ', '+20 111 222 3333', '', 'كذا', '1850', 'خادم', 'غير معروف', ''],
    ['', '0100', '', '', '', '', '', ''],
    ['أحمد علي', '01099999999', '', '', '', '', '', ''], // same name as an existing person
    ['شخص آخر', '01000000001', '', '', '', '', '', ''], // same phone as an existing person
    ['مينا جورج', '01012345678', '', '', '', '', '', ''], // repeated inside the file
    ['كريم', '010987654321', '', '', '', '', '', ''], // 12 digits
  ];
  const res = parseImportRows(matrix, { members: existing, today: TODAY });
  assert.equal(res.ok, true);
  assert.deepEqual(res.ignored, ['عمود غريب']);
  const [a, b, c, d, e, f, g] = res.items;

  assert.equal(a.line, 2);
  assert.equal(a.input.phone, '01012345678');
  assert.equal(a.input.birthDate, '1999-03-15');
  assert.equal(a.input.gradYear, 2022);
  assert.equal(a.input.kind, 'member');
  assert.equal(Object.keys(a.errors).length, 0);
  assert.equal(a.dup, null);

  assert.equal(b.input.name, 'بيشوي سمير');
  assert.equal(b.input.phone, '01112223333');
  assert.equal(b.input.kind, 'servant');
  assert.equal(b.input.birthDate, null);
  assert.equal(b.input.gradYear, null);
  assert.equal(b.input.status, 'active');
  assert.equal(b.warnings.length, 3); // bad birth date, silly year, unknown status

  assert.ok(c.errors.name);
  assert.match(d.dup, /الاسم/);
  assert.match(e.dup, /01000000001|أحمد/);
  assert.match(f.dup, /داخل الملف/);
  assert.ok(g.errors.phone);
});

test('parseImportRows: needs a name column and a sane size', () => {
  assert.equal(parseImportRows([['phone'], ['0101']]).ok, false);
  assert.equal(parseImportRows([]).ok, false);
  const big = [['name'], ...Array.from({ length: IMPORT_LIMIT + 1 }, (_, i) => [`p${i}`])];
  assert.equal(parseImportRows(big).ok, false);
});

test('parseImportRows accepts the status words we export and English headers', () => {
  const res = parseImportRows(
    [['Name', 'Mobile', 'Status', 'Type'], ['Mina', '01012345678', 'منقطع', 'servant'], ['Peter', '01112345678', 'انتقل لخدمة أخرى', 'member'], ['Sam', '01212345678', 'متقطّع', '']],
    { today: TODAY },
  );
  assert.deepEqual(res.items.map((i) => i.input.status), ['lapsed', 'moved', 'irregular']);
  assert.equal(res.items[0].input.kind, 'servant');
});

test('our own template and our own export can be imported back', () => {
  const tpl = parseImportRows(csv(templateRows()), { today: TODAY });
  assert.equal(tpl.ok, true);
  assert.equal(tpl.items.length, 1);
  assert.equal(Object.keys(tpl.items[0].errors).length, 0);
  assert.equal(tpl.items[0].input.phone, '01012345678');

  const people = [
    { id: '1', name: 'مينا جورج', kind: 'member', status: 'irregular', phone: '01012345678', area: 'شبرا', birthDate: '1999-03-15', gradYear: 2022, needs: 'يحتاج عملاً, وصلاة', notes: '=cmd' },
    { id: '2', name: 'أنطونيوس', kind: 'servant', status: 'active', phone: '', duty: 'أمين الخدمة' },
  ];
  const back = parseImportRows(csv(membersRows(people)), { today: TODAY });
  assert.equal(back.ok, true);
  assert.equal(back.items[0].input.name, 'أنطونيوس'); // sorted by name
  const mina = back.items.find((i) => i.input.name === 'مينا جورج').input;
  assert.equal(mina.phone, '01012345678');
  assert.equal(mina.status, 'irregular');
  assert.equal(mina.birthDate, '1999-03-15');
  assert.equal(mina.gradYear, 2022);
  assert.equal(mina.needs, 'يحتاج عملاً, وصلاة');
  assert.equal(mina.notes, '=cmd');
  assert.equal(back.items.find((i) => i.input.name === 'أنطونيوس').input.kind, 'servant');
});

test('membersRows: header, phone wrapper, follow-up and assigned servant columns', () => {
  const rows = membersRows(
    [{ id: '1', name: 'ب', kind: 'member', status: 'active', phone: '01012345678', assignedTo: 'a@x.com', fu: { lastDate: '2026-11-20', lastOutcome: 'no_answer' } }, { id: '2', name: 'أ', kind: 'servant', status: 'moved' }],
    [{ id: 'a@x.com', name: 'الأمين' }],
  );
  assert.equal(rows[0][0], 'الاسم');
  assert.equal(rows[1][0], 'أ'); // Arabic alphabetical order
  assert.equal(rows[2][10], 'الأمين');
  assert.equal(rows[2][11], '2026-11-20');
  assert.equal(rows[2][12], 'لم يرد');
  assert.equal(toCSV(rows).includes('="01012345678"'), true);
});

test('attendanceRows: present / excused / absent / not expected, totals and percentage', () => {
  const members = [
    { id: 'a', name: 'أ', kind: 'member', status: 'active', phone: '', createdAt: Date.parse('2026-01-01T10:00:00Z') },
    { id: 'b', name: 'ب', kind: 'member', status: 'active', phone: '', createdAt: Date.parse('2026-01-01T10:00:00Z') },
    { id: 's', name: 'س', kind: 'servant', status: 'active', phone: '', createdAt: Date.parse('2026-01-01T10:00:00Z') },
  ];
  const meetings = [
    { id: 'm1', date: '2026-11-06', audience: 'all', status: 'open' },
    { id: 'm2', date: '2026-11-13', audience: 'all', status: 'open' },
    { id: 'm3', date: '2026-11-20', audience: 'servants', status: 'open', title: 'خدام' },
    { id: 'm4', date: '2026-11-18', audience: 'all', status: 'cancelled' },
    { id: 'm5', date: '2026-12-04', audience: 'all', status: 'open' }, // future
  ];
  const attendance = [
    { meetingId: 'm1', memberId: 'a', state: 'present' },
    { meetingId: 'm2', memberId: 'a', state: 'excused' },
    { meetingId: 'm1', memberId: 'b', state: 'present' },
    { meetingId: 'm3', memberId: 's', state: 'present' },
  ];
  const rows = attendanceRows({ members, meetings, attendance }, TODAY);
  assert.deepEqual(rows[0].slice(4, 7), ['2026-11-06', '2026-11-13', '2026-11-20 خدام']); // cancelled + future are not columns
  const byName = Object.fromEntries(rows.slice(1).map((r) => [r[0], r]));
  assert.deepEqual(byName['أ'].slice(4), ['حاضر', 'معتذر', '—', 1, 1, 0, 100]); // excused is neutral
  assert.deepEqual(byName['ب'].slice(4), ['حاضر', 'غائب', '—', 1, 0, 1, 50]);
  assert.deepEqual(byName['س'].slice(4), ['غائب', 'غائب', 'حاضر', 1, 0, 2, 33]);
});

test('backupJson drops sync flags and keeps everything else', () => {
  const text = backupJson({ members: [{ id: '1', name: 'أ', _pending: true, _cache: false }], staff: [] }, { serviceId: 's', exportedAt: '2026-11-27T00:00:00Z' });
  const o = JSON.parse(text);
  assert.deepEqual(o.members, [{ id: '1', name: 'أ' }]);
  assert.equal(o.serviceId, 's');
  assert.equal(o.format, 1);
});
