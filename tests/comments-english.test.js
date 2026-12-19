// Guard: every code comment in the project must be written in English (UI text inside strings stays Arabic).
// The scanner itself is tested first, so the project check below cannot pass because the scanner is blind.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ARABIC, commentsOf, cssComments, findArabicComments, htmlComments, jsComments, listCodeFiles } from '../scripts/check-comments.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const arabicLines = (list) => list.filter((c) => ARABIC.test(c.text)).map((c) => c.line);

test('every comment in the project is written in English', () => {
  const found = findArabicComments(root);
  const report = found.map((f) => `${f.file}:${f.line}: ${f.text.slice(0, 110)}`).join('\n');
  assert.deepEqual(found, [], `These code comments contain Arabic. Translate them to English:\n${report}`);
});

test('the checker really scans the project (it cannot pass by looking at nothing)', () => {
  const files = listCodeFiles(root);
  for (const must of ['public/js/store.js', 'public/js/views/finance.js', 'public/css/app.css', 'public/index.html', 'public/sw.js', 'firestore.rules', 'tests/e2e.cjs', 'scripts/stamp.mjs']) {
    assert.ok(files.includes(must), `${must} is not scanned`);
  }
  assert.ok(files.length > 40, `only ${files.length} files scanned`);
  assert.ok(!files.some((f) => f.startsWith('node_modules/') || f.startsWith('docs/')));
});

test('scanner: Arabic in line, block and doc comments is found; Arabic in strings, templates and regexes is not', () => {
  const src = [
    "const url = 'http://example.com'; // ملاحظة", // 1: line comment after a string that contains "//"
    "const label = 'نص عربي // ليس تعليقا';", // 2: "//" inside a string
    "const tpl = `قيمة ${a + '//'} // نص`; /* تعليق */", // 3: "//" inside a template, then a real block comment
    'const re = /ا\\/\\/ب/; const half = x / 2; // fine', // 4: regex literal, division, English comment
    '/** وصف', // 5: doc comment over two lines
    ' * ثان */',
    'function f() {}',
  ].join('\n');
  assert.deepEqual(arabicLines(jsComments(src)), [1, 3, 5]);
});

test('scanner: tells division from regular expressions', () => {
  const src = [
    'const a = (b + c) / 2 / 3; // عربي', // 1: two divisions
    'const t = list.length / 2; // عربي', // 2: division after an identifier
    'function g(x) { return /a\\/\\/ب/.test(x); } // عربي', // 3: regex after "return"
    'const k = x.match(/[/]ب/); // عربي', // 4: slash inside a character class
    'if (ok) /ب\\//.test(s); // عربي', // 5: regex after ")" of an if is not handled, so it must still not crash
  ].join('\n');
  const found = arabicLines(jsComments(src));
  assert.deepEqual(found.slice(0, 4), [1, 2, 3, 4]);
});

test('scanner: line numbers stay right after multi-line templates and block comments', () => {
  const src = ['const t = `a', 'b ${x + `c', 'd`}', 'e`;', '/* one', 'two */ const z = 1;', '// عربي'].join('\n');
  assert.deepEqual(arabicLines(jsComments(src)), [7]);
});

test('scanner: Arabic-Indic digits and presentation forms count as Arabic', () => {
  assert.deepEqual(arabicLines(jsComments('// ٣ times\n// ﻻ\n// 3 times 🙂')), [1, 2]);
});

test('scanner: a shebang line is not a comment', () => {
  assert.deepEqual(jsComments('#!/usr/bin/env node\n// hello'), [{ line: 2, text: '// hello' }]);
});

test('scanner: CSS comments, but not text inside strings', () => {
  const css = ['a::before { content: "/* ليس تعليقا */"; }', '/* تعليق', 'سطر ثان */', 'b { color: red; } /* ok */'].join('\n');
  assert.deepEqual(arabicLines(cssComments(css)), [2]);
});

test('scanner: HTML comments and the comments inside inline script and style blocks', () => {
  const page = ['<!-- تعليق -->', '<p title="// ليس تعليقا">نص عادي</p>', '<script>', "const a = '//';", '// عربي', '</script>', '<style>', '/* عربي */', '</style>'].join('\n');
  assert.deepEqual(arabicLines(htmlComments(page)), [1, 5, 8]);
});

test('scanner: Firestore rules (only strings and comments are recognised)', () => {
  const rules = ['// تعليق', "match /members/{id} { allow read: if request.auth != null && 1 / 2 < 1; } // fine", '// ثان'].join('\n');
  assert.deepEqual(arabicLines(commentsOf('firestore.rules', rules)), [1, 3]);
});

test('scanner: file types without code comments are skipped', () => {
  assert.equal(commentsOf('data.json', '{"a":"عربي"}'), null);
  assert.equal(commentsOf('README.md', '# عربي'), null);
});

test('the project check does fail when a comment contains Arabic', () => {
  const dir = mkdtempSync(join(tmpdir(), 'comments-'));
  try {
    mkdirSync(join(dir, 'js'));
    writeFileSync(join(dir, 'js', 'ok.js'), "// fine\nexport const label = 'نص عربي';\n");
    assert.deepEqual(findArabicComments(dir), []);
    writeFileSync(join(dir, 'js', 'bad.js'), "export const x = 1;\n// تعليق عربي\n");
    const found = findArabicComments(dir);
    assert.equal(found.length, 1);
    assert.equal(found[0].file, 'js/bad.js');
    assert.equal(found[0].line, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
