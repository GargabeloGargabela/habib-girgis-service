// Stamps a release: hashes every file the app serves, writes js/build.js, and puts the release id and
// the list of files to store for offline use into sw.js (between the <stamp> markers).
// Runs automatically before `firebase deploy` (see firebase.json). Safe to run any number of times:
// nothing changes while the files themselves are unchanged.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../public/', import.meta.url));
const SKIP_DIRS = new Set(['node_modules', '__']);
// reset.html is the rescue page: it must always come from the network, so the service worker never stores it.
const SKIP_FILES = new Set(['sw.js', 'reset.html', '.DS_Store', 'Thumbs.db']);

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith('.') && name !== '.well-known') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (!SKIP_DIRS.has(name)) out.push(...walk(full));
    } else if (!SKIP_FILES.has(name) && !name.endsWith('.map')) out.push(full);
  }
  return out;
}

const files = walk(root).map((f) => relative(root, f).split(sep).join('/'));
const hash = createHash('sha256');
for (const f of files) {
  if (f === 'js/build.js') continue; // written below from this very hash
  hash.update(f + '\0');
  hash.update(readFileSync(join(root, f)));
  hash.update('\0');
}
const digest = hash.digest('hex').slice(0, 10);

const buildPath = join(root, 'js/build.js');
const swPath = join(root, 'sw.js');
const buildNow = readFileSync(buildPath, 'utf8');
const previous = /id: '([^']*)'/.exec(buildNow)?.[1];
const id = previous && previous.endsWith(`-${digest}`) ? previous : `${new Date().toISOString().slice(0, 10)}-${digest}`;
const time = previous === id ? /time: '([^']*)'/.exec(buildNow)?.[1] || new Date().toISOString() : new Date().toISOString();

const build = `// Rewritten by scripts/stamp.mjs on every deploy (\`npm run stamp\`). The service worker is versioned
// with the same id, so a new deploy is picked up by installed copies of the app.
export const BUILD = { id: '${id}', time: '${time}' };
`;
if (build !== buildNow) writeFileSync(buildPath, build);

const precache = files.map((f) => `./${f}`);
const block = `// <stamp>\nconst VERSION = '${id}';\nconst PRECACHE = ${JSON.stringify(precache, null, 2)};\n// </stamp>`;
const sw = readFileSync(swPath, 'utf8');
const next = sw.replace(/\/\/ <stamp>[\s\S]*?\/\/ <\/stamp>/, block);
if (next === sw && !sw.includes(block)) throw new Error('stamp markers not found in sw.js');
if (next !== sw) writeFileSync(swPath, next);

console.log(`Stamped release ${id} (${files.length} files)`);
