// App entry: chooses the backend (demo or Firebase), connects the store to the screens, keeps the
// device clock-aware (new day, online/offline) and registers the service worker.
import { CONFIG, isConfigured } from './config.js';
import { todayISO } from './lib/dates.js';
import { createStore } from './store.js';
import { createApp } from './ui/app.js';
import { toast } from './ui/kit.js';
import { cleanReloadParam } from './ui/maintenance.js';

cleanReloadParam(); // drop the cache-busting parameter that "clear cache" adds to the address

const demo = new URLSearchParams(location.search).has('demo');
const app = createApp({ root: document.getElementById('app'), config: CONFIG });

// ---------- friendly messages for failed writes ----------
const WRITE_ERRORS = {
  'permission-denied': 'ليست لديك صلاحية لهذه العملية.',
  unauthenticated: 'انتهت جلسة الدخول. سجّل الدخول من جديد.',
  'resource-exhausted': 'تم تجاوز الحد اليومي المجاني لقاعدة البيانات. سيعود الحفظ تلقائياً غداً.',
  'invalid-argument': 'تعذّر حفظ البيانات لأنها غير صالحة.',
  'failed-precondition': 'تعذّر الحفظ بسبب إعدادات قاعدة البيانات.',
  'not-found': 'هذا العنصر لم يعد موجوداً.',
};
let lastMessage = '';
let lastAt = 0;
function reportWriteError(err, what) {
  if (what === 'listen' && ['unavailable', 'cancelled', 'aborted'].includes(err?.code)) return; // offline blips
  const message = WRITE_ERRORS[err?.code] || `تعذّر حفظ آخر عملية (${err?.code || err?.message || 'خطأ'}).`;
  const now = Date.now();
  if (message === lastMessage && now - lastAt < 4000) return;
  lastMessage = message;
  lastAt = now;
  toast(message, { kind: 'bad', ms: 6500 });
}

// ---------- service worker (offline app shell + update prompt) ----------
let storeRef = null;
let updateWaiting = false;
const flagUpdate = () => {
  updateWaiting = true;
  if (storeRef) {
    storeRef.state.updateReady = true;
    storeRef.emit();
  }
};

const FOREGROUND_CHECK_MS = 15 * 60 * 1000;

/**
 * A release that was downloaded earlier but never applied is applied as soon as the app has opened, before the person
 * starts working, so nobody keeps running an old copy. Returns false when it must not be tried (a reload loop guard).
 */
function applyWaitingOnStart(reg) {
  try {
    const last = Number(sessionStorage.getItem('hg-auto-update') || 0);
    if (Date.now() - last < 60 * 1000) return false;
    sessionStorage.setItem('hg-auto-update', String(Date.now()));
  } catch (_) {
    return false;
  }
  reg.waiting.postMessage({ type: 'SKIP_WAITING' });
  return true;
}

/**
 * Runs `fn` once the page and its files have finished loading. A takeover requested while the old worker is still
 * answering the page's own file requests can be held up by the browser, so the request waits for a quiet moment.
 */
function whenSettled(fn, delay = 1200) {
  const go = () => setTimeout(fn, delay);
  if (document.readyState === 'complete') go();
  else window.addEventListener('load', go, { once: true });
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const secure = location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname);
  if (!secure) return;
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return; // the very first install takes control silently
    reloading = true;
    location.reload();
  });
  navigator.serviceWorker
    .register('sw.js', { updateViaCache: 'none' })
    .then((reg) => {
      if (reg.waiting && navigator.serviceWorker.controller) {
        whenSettled(() => {
          if (!reg.waiting) return; // it was applied in the meantime
          if (applyWaitingOnStart(reg)) setTimeout(flagUpdate, 6000); // still here after 6 s: the takeover failed, so offer the button
          else flagUpdate();
        });
      }
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) flagUpdate();
        });
      });
      // Installed apps stay open in the background for days: look for a release when the app comes back to the front.
      let lastCheck = Date.now();
      const checkSoon = () => {
        if (document.hidden || Date.now() - lastCheck < FOREGROUND_CHECK_MS) return;
        lastCheck = Date.now();
        reg.update().catch(() => {});
      };
      document.addEventListener('visibilitychange', checkSoon);
      window.addEventListener('online', checkSoon);
      setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
    })
    .catch((e) => console.warn('Service worker not registered', e));
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  window.__installPrompt = e;
  app.rerender();
});

// ---------- boot ----------
async function boot() {
  registerServiceWorker();

  let backend;
  if (demo) {
    const { createBackend } = await import('./data/backend-demo.js');
    backend = await createBackend({ serviceId: CONFIG.serviceId, serviceName: CONFIG.serviceName, today: todayISO() });
  } else if (!isConfigured()) {
    app.gate('setup');
    return;
  } else {
    try {
      const { createBackend } = await import('./data/backend-firebase.js');
      backend = await createBackend({ firebase: CONFIG.firebase }); // the store opens the person's service once it knows who he is
    } catch (err) {
      console.error(err);
      app.gate('sdk-error', err);
      return;
    }
  }

  const store = createStore(backend, CONFIG);
  storeRef = store;
  store.state.onWriteError = reportWriteError;
  if (updateWaiting) store.state.updateReady = true;
  if (backend.isOffline?.()) store.setOnline(false);
  app.attach(store);
  store.start();

  window.addEventListener('online', () => store.setOnline(true));
  window.addEventListener('offline', () => store.setOnline(false));
  document.addEventListener('visibilitychange', () => !document.hidden && store.refreshToday());
  setInterval(() => store.refreshToday(), 60 * 1000);

  // Warm the QR-reader fallback while online, so scanning also works offline on phones without a native detector.
  const stop = store.subscribe((s) => {
    if (s.phase !== 'ready') return;
    stop();
    if (navigator.onLine && !demo) {
      import('./lib/qr-scan.js').then((m) => (window.requestIdleCallback || setTimeout)(() => m.loadJsQR().catch(() => {})));
    }
  });

  if (demo) window.__app = { store, backend, app };
}

boot().catch((err) => {
  console.error(err);
  app.gate('error', err);
});
