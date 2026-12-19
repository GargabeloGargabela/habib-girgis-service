// Service worker: lets the app open and work with no connection.
//  - The app shell (page, scripts, styles, icons) is stored in one cache per release. The release id and
//    the file list are written by scripts/stamp.mjs on every deploy. While the id is "dev" (not stamped)
//    this worker stays out of the way, so local edits are never served stale.
//  - Firebase SDK modules and the QR-reader fallback are cached the first time they are downloaded.
//  - Firestore / Auth network traffic is never touched: Firestore's own offline cache handles the data.
//  - reset.html (the rescue page that clears the stored app) is never stored and never answered from the cache.

// <stamp>
const VERSION = '2026-12-13-2cf6bd8c17';
const PRECACHE = [
  "./css/app.css",
  "./icons/apple-touch-icon.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/maskable-512.png",
  "./index.html",
  "./js/build.js",
  "./js/config.js",
  "./js/data/backend-demo.js",
  "./js/data/backend-firebase.js",
  "./js/data/firebase-sdk.js",
  "./js/lib/absence.js",
  "./js/lib/arabic.js",
  "./js/lib/csv.js",
  "./js/lib/dates.js",
  "./js/lib/finance-export.js",
  "./js/lib/finance.js",
  "./js/lib/identity.js",
  "./js/lib/ids.js",
  "./js/lib/import.js",
  "./js/lib/labels.js",
  "./js/lib/login-index.js",
  "./js/lib/logo.js",
  "./js/lib/member-schema.js",
  "./js/lib/perm.js",
  "./js/lib/phone.js",
  "./js/lib/qr-encode.js",
  "./js/lib/qr-scan.js",
  "./js/lib/transfer.js",
  "./js/lib/util.js",
  "./js/main.js",
  "./js/store.js",
  "./js/ui/app.js",
  "./js/ui/kit.js",
  "./js/ui/maintenance.js",
  "./js/ui/qr.js",
  "./js/views/attendance.js",
  "./js/views/common.js",
  "./js/views/exports.js",
  "./js/views/finance-common.js",
  "./js/views/finance-dues.js",
  "./js/views/finance-ledger.js",
  "./js/views/finance-log.js",
  "./js/views/finance-settings.js",
  "./js/views/finance-sheets.js",
  "./js/views/finance.js",
  "./js/views/followups.js",
  "./js/views/gate.js",
  "./js/views/home.js",
  "./js/views/import.js",
  "./js/views/logo-field.js",
  "./js/views/meetings.js",
  "./js/views/member-form.js",
  "./js/views/member.js",
  "./js/views/members.js",
  "./js/views/more.js",
  "./js/views/platform-account.js",
  "./js/views/platform.js",
  "./js/views/qrcards.js",
  "./js/views/routes.js",
  "./js/views/settings.js",
  "./js/views/sheets.js",
  "./js/views/system.js",
  "./js/views/team.js",
  "./js/views/transfer.js",
  "./manifest.webmanifest"
];
// </stamp>

const DEV = VERSION === 'dev';
const SHELL = `shell-${VERSION}`;
const RUNTIME = 'runtime-v1';

const isRuntimeAsset = (url) =>
  (url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) ||
  ['cdn.jsdelivr.net', 'unpkg.com', 'cdnjs.cloudflare.com'].includes(url.hostname);

self.addEventListener('install', (event) => {
  if (DEV) {
    self.skipWaiting();
    return;
  }
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      // cache: 'reload' skips the HTTP cache, so a release is never assembled from stale files.
      await Promise.all(
        PRECACHE.map(async (path) => {
          const res = await fetch(new Request(path, { cache: 'reload' }));
          if (!res.ok) throw new Error(`precache failed: ${path} (${res.status})`);
          await cache.put(path, res);
        }),
      );
      // First install: take over at once. Later releases wait until the user taps "update now".
      if (!self.registration.active) self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== SHELL && key !== RUNTIME) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

async function fromShell(req) {
  const cache = await caches.open(SHELL);
  if (req.mode === 'navigate') return (await cache.match('./index.html')) || fetch(req);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  try {
    return await fetch(req);
  } catch (_) {
    return Response.error();
  }
}

async function fromRuntime(req) {
  const cache = await caches.open(RUNTIME);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  if (DEV) return;
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith('/__/')) return; // Firebase Hosting reserved paths (sign-in handler)
    if (url.pathname.endsWith('/reset.html')) return; // the rescue page always comes from the network, even when the stored app is broken
    event.respondWith(fromShell(req));
  } else if (isRuntimeAsset(url)) {
    event.respondWith(fromRuntime(req));
  }
});
