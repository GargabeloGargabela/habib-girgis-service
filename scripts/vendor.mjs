// Optional: downloads the QR-reader fallback (jsQR) into public/js/vendor/ so the app does not depend on a
// CDN for it. Run once on a computer with internet:  npm run vendor   (then deploy as usual).
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const URLS = [
  'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js',
  'https://unpkg.com/jsqr@1.4.0/dist/jsQR.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jsQR/1.4.0/jsQR.min.js',
];
const dir = fileURLToPath(new URL('../public/js/vendor/', import.meta.url));

let lastError;
for (const url of URLS) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    const text = await res.text();
    if (!text.includes('jsQR')) throw new Error('unexpected content');
    await mkdir(dir, { recursive: true });
    await writeFile(dir + 'jsQR.min.js', text);
    console.log(`Saved public/js/vendor/jsQR.min.js (${(text.length / 1024).toFixed(0)} KB) from ${url}`);
    process.exit(0);
  } catch (e) {
    lastError = e;
    console.warn(`Failed: ${url} - ${e.message}`);
  }
}
console.error('Could not download jsQR:', lastError?.message);
process.exit(1);
