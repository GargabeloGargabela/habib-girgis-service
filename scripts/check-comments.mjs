// Checks that every code comment in the project is written in English (no Arabic letters or digits inside a comment).
// Arabic UI text inside strings and the Arabic guide in docs/ are not comments, so they are left alone.
// Usage: node scripts/check-comments.mjs     (the same check also runs in tests/comments-english.test.js)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Arabic, Arabic Supplement, Arabic Extended-A and the two presentation-form blocks (this includes the Arabic-Indic digits).
export const ARABIC = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;

const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'yield', 'await', 'instanceof']);
const REGEX_AFTER_CHAR = '(,=:[!&|?{;+-*%<>~^';
const countLines = (text) => (text.match(/\n/g) || []).length;

/**
 * Returns [{ line, text }] for every comment in JavaScript-like source: // and block comments, ignoring comment
 * markers that sit inside strings, template literals (including nested ${ } code) and regular-expression literals.
 * With { loose: true } (Firestore rules) only strings and comments are recognised.
 */
export function jsComments(src, { loose = false } = {}) {
  const out = [];
  const n = src.length;
  let i = src.startsWith('#!') ? src.indexOf('\n') : 0; // a shebang line is not a comment
  if (i < 0) i = n;
  let line = 1;
  let prev = ''; // class of the last significant token: '' start, 'w' word, 'v' value (string/number/regex), or the punctuation itself
  let word = '';

  const skipString = (quote) => {
    i++;
    while (i < n && src[i] !== quote && src[i] !== '\n') {
      if (src[i] === '\\') {
        if (src[i + 1] === '\n') line++;
        i++;
      }
      i++;
    }
    i++;
  };

  const skipRegex = () => {
    i++;
    let inClass = false;
    while (i < n && src[i] !== '\n') {
      const c = src[i];
      if (c === '\\') i++;
      else if (c === '[') inClass = true;
      else if (c === ']') inClass = false;
      else if (c === '/' && !inClass) {
        i++;
        break;
      }
      i++;
    }
    while (i < n && /[a-z]/i.test(src[i])) i++; // flags
  };

  const template = () => {
    while (i < n) {
      const c = src[i];
      if (c === '\\') {
        if (src[i + 1] === '\n') line++;
        i += 2;
      } else if (c === '`') {
        i++;
        return;
      } else if (c === '$' && src[i + 1] === '{') {
        i += 2;
        code(true);
      } else {
        if (c === '\n') line++;
        i++;
      }
    }
  };

  function code(inTemplate) {
    let depth = 0;
    while (i < n) {
      const c = src[i];
      const d = src[i + 1];
      if (c === '\n') {
        line++;
        i++;
      } else if (c === ' ' || c === '\t' || c === '\r') i++;
      else if (c === '/' && d === '/') {
        let j = i + 2;
        while (j < n && src[j] !== '\n') j++;
        out.push({ line, text: src.slice(i, j) });
        i = j;
      } else if (c === '/' && d === '*') {
        let j = src.indexOf('*/', i + 2);
        j = j < 0 ? n : j + 2;
        const text = src.slice(i, j);
        out.push({ line, text });
        line += countLines(text);
        i = j;
      } else if (c === '"' || c === "'") {
        skipString(c);
        prev = 'v';
        word = '';
      } else if (c === '`' && !loose) {
        i++;
        template();
        prev = 'v';
        word = '';
      } else if (c === '/') {
        const regex = !loose && (prev === '' || REGEX_AFTER_CHAR.includes(prev) || (prev === 'w' && REGEX_AFTER_WORD.has(word)));
        if (regex) {
          skipRegex();
          prev = 'v';
        } else {
          i++;
          prev = '/';
        }
        word = '';
      } else if (inTemplate && c === '}' && depth === 0) {
        i++;
        return;
      } else if (/[\p{L}\p{N}_$]/u.test(c)) {
        let j = i + 1;
        while (j < n && /[\p{L}\p{N}_$]/u.test(src[j])) j++;
        word = src.slice(i, j);
        prev = /^\d/.test(word) ? 'v' : 'w';
        if (prev === 'v') word = '';
        i = j;
      } else {
        if (inTemplate) {
          if (c === '{') depth++;
          else if (c === '}') depth--;
        }
        prev = c;
        word = '';
        i++;
      }
    }
  }

  code(false);
  return out;
}

/** Comments of a stylesheet: block comments only (strings may contain "/*"). */
export function cssComments(src) {
  const out = [];
  const n = src.length;
  let i = 0;
  let line = 1;
  while (i < n) {
    const c = src[i];
    if (c === '\n') {
      line++;
      i++;
    } else if (c === '"' || c === "'") {
      i++;
      while (i < n && src[i] !== c && src[i] !== '\n') i += src[i] === '\\' ? 2 : 1;
      i++;
    } else if (c === '/' && src[i + 1] === '*') {
      let j = src.indexOf('*/', i + 2);
      j = j < 0 ? n : j + 2;
      const text = src.slice(i, j);
      out.push({ line, text });
      line += countLines(text);
      i = j;
    } else i++;
  }
  return out;
}

/** Comments of an HTML page: <!-- --> comments plus the comments inside inline <script> and <style> blocks. */
export function htmlComments(src) {
  const out = [];
  const at = (index) => 1 + countLines(src.slice(0, index));
  for (const m of src.matchAll(/<!--([\s\S]*?)-->/g)) out.push({ line: at(m.index), text: m[0] });
  for (const m of src.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    const base = at(m.index + m[0].indexOf(m[1])) - 1;
    for (const c of jsComments(m[1])) out.push({ line: base + c.line, text: c.text });
  }
  for (const m of src.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    const base = at(m.index + m[0].indexOf(m[1])) - 1;
    for (const c of cssComments(m[1])) out.push({ line: base + c.line, text: c.text });
  }
  return out;
}

/** File types whose comments are checked. JSON, Markdown and images have no code comments. */
export const CODE_EXTENSIONS = ['.js', '.mjs', '.cjs', '.rules', '.css', '.html', '.htm', '.svg'];

export function commentsOf(file, src) {
  const ext = extname(file).toLowerCase();
  if (['.js', '.mjs', '.cjs'].includes(ext)) return jsComments(src);
  if (ext === '.rules') return jsComments(src, { loose: true });
  if (ext === '.css') return cssComments(src);
  if (['.html', '.htm', '.svg'].includes(ext)) return htmlComments(src);
  return null;
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'docs', '__']);
function* walk(dir) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (!SKIP_DIRS.has(name)) yield* walk(full);
    } else yield full;
  }
}

/** Every file whose comments are checked, as paths relative to the root with "/" separators. */
export function listCodeFiles(rootDir) {
  const files = [];
  for (const full of walk(rootDir)) if (CODE_EXTENSIONS.includes(extname(full).toLowerCase())) files.push(relative(rootDir, full).split(sep).join('/'));
  return files;
}

/** Every comment that contains an Arabic character: [{ file, line, text }]. */
export function findArabicComments(rootDir) {
  const found = [];
  for (const file of listCodeFiles(rootDir)) {
    for (const c of commentsOf(file, readFileSync(join(rootDir, file), 'utf8'))) if (ARABIC.test(c.text)) found.push({ file, line: c.line, text: c.text.replace(/\s+/g, ' ').trim() });
  }
  return found;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const found = findArabicComments(root);
  for (const f of found) console.log(`${f.file}:${f.line}: ${f.text.slice(0, 160)}`);
  console.log(found.length ? `\n${found.length} comment(s) still contain Arabic. Comments must be written in English.` : 'OK: every code comment is in English.');
  process.exit(found.length ? 1 : 0);
}
