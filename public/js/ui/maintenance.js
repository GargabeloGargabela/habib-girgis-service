// Keeping the app current: look for a new release, apply it, or wipe the stored app files and load everything again.
// None of this touches the service's data (Firestore keeps that in its own offline storage), only the app's files.
import { html } from '../lib/util.js';
import { BUILD } from '../build.js';
import { icon, toast, confirmDialog } from './kit.js';

/** Query parameter added by hardRefresh(): the address is new, so no browser or proxy can answer with an old page. */
export const RELOAD_PARAM = '_r';

const state = { busy: '' };

async function getRegistration() {
  try {
    return 'serviceWorker' in navigator ? (await navigator.serviceWorker.getRegistration()) || null : null;
  } catch (_) {
    return null;
  }
}

/** The query string without the reload parameter, as a list of "name=value" parts (the other parameters stay byte for byte). */
const otherParams = (search) =>
  String(search || '')
    .replace(/^\?/, '')
    .split('&')
    .filter((part) => part && part.split('=')[0] !== RELOAD_PARAM);

/** Removes the parameter hardRefresh() added; the rest of the address (including the screen after "#") stays. */
export function cleanReloadParam() {
  try {
    if (!new URLSearchParams(location.search).has(RELOAD_PARAM)) return;
    const rest = otherParams(location.search);
    history.replaceState(history.state, '', location.pathname + (rest.length ? `?${rest.join('&')}` : '') + location.hash);
  } catch (_) {
    /* the address stays as it is */
  }
}

/**
 * Looks for a newer release and waits (up to `timeout` ms) until it is downloaded.
 * Resolves { status }: 'ready' (downloaded and waiting), 'latest' (this is the newest), 'offline',
 * 'unsupported', 'none' (no service worker on this device), 'slow' (still downloading) or 'error'.
 */
export async function checkForUpdate({ timeout = 20000 } = {}) {
  if (!('serviceWorker' in navigator)) return { status: 'unsupported' };
  if (navigator.onLine === false) return { status: 'offline' };
  const reg = await getRegistration();
  if (!reg) return { status: 'none' };
  if (reg.waiting) return { status: 'ready' };
  try {
    await reg.update();
  } catch (_) {
    return { status: navigator.onLine === false ? 'offline' : 'error' };
  }
  if (reg.waiting) return { status: 'ready' };
  const worker = reg.installing;
  if (!worker) return { status: 'latest' };
  return new Promise((resolve) => {
    const done = (status) => {
      clearTimeout(timer);
      resolve({ status });
    };
    const timer = setTimeout(() => resolve({ status: 'slow' }), timeout);
    const settle = () => {
      if (worker.state === 'installed') done('ready');
      else if (worker.state === 'redundant') done('error');
    };
    worker.addEventListener('statechange', settle);
    settle();
  });
}

/** Activates the downloaded release. The page reloads itself when the new worker takes over (see main.js). */
export async function applyUpdate() {
  const reg = await getRegistration();
  if (!reg?.waiting) return false;
  reg.waiting.postMessage({ type: 'SKIP_WAITING' });
  // Safety net: if the takeover did not reload the page, reload by hand (the new files are already stored).
  setTimeout(() => location.reload(), 5000);
  return true;
}

/** Deletes every stored copy of the app files and the service worker, then loads the app again from the network. */
export async function hardRefresh() {
  try {
    for (const key of await caches.keys()) await caches.delete(key);
  } catch (_) {
    /* nothing was stored */
  }
  try {
    for (const reg of (await navigator.serviceWorker?.getRegistrations?.()) || []) await reg.unregister();
  } catch (_) {
    /* no service worker */
  }
  const query = [...otherParams(location.search), `${RELOAD_PARAM}=${Date.now()}`].join('&');
  location.replace(`${location.pathname}?${query}${location.hash}`);
}

// ---------- screens ----------
const NOW_MESSAGES = {
  latest: ['أنت تستخدم أحدث نسخة من التطبيق.', 'ok'],
  offline: ['لا يوجد اتصال بالإنترنت. اتصل ثم حاول مرة أخرى.', 'bad'],
  unsupported: ['هذا المتصفح لا يدعم التحديث التلقائي. استخدم زر «مسح الكاش وتحديث التطبيق».', 'bad'],
  none: ['لا توجد نسخة مخزّنة على هذا الجهاز، فالتطبيق يفتح دائماً بأحدث نسخة.', 'ok'],
  slow: ['تنزيل التحديث أبطأ من المعتاد. حاول مرة أخرى بعد قليل.', 'bad'],
  error: ['تعذّر البحث عن تحديث. تأكد من الاتصال بالإنترنت وحاول مرة أخرى.', 'bad'],
};

/** The two buttons (update, clear cache) and the explanation; used by the "More" and the system screens. */
export const updateButtons = (st) => html`
  <button type="button" class="btn ${st.updateReady ? 'primary' : 'soft'} block" data-act="update-now" ${state.busy === 'check' ? 'disabled' : ''}>${icon('refresh', 18)} ${state.busy === 'check' ? 'جارٍ البحث عن تحديث…' : st.updateReady ? 'تحديث الآن' : 'البحث عن تحديث'}</button>
  <button type="button" class="btn ghost block" data-act="clear-cache" ${state.busy ? 'disabled' : ''}>${icon('trash', 18)} مسح الكاش وتحديث التطبيق</button>
  <p class="hint">المسح يحذف ملفات التطبيق المخزّنة على هذا الجهاز فقط ثم يحمّل أحدث نسخة من الإنترنت. لا يحذف أي بيانات: المخدومون والحضور والماليات وما لم يُرسل بعد كلها محفوظة.</p>`;

/** The card shown on the "More" screen for every role. */
export const updateCard = (st) => html`<section class="card pad stack update-card${st.updateReady ? ' has-update' : ''}" id="updateCard">
  <div class="cluster" style="flex-wrap:nowrap;gap:12px">
    <span class="update-ic" aria-hidden="true">${icon('refresh', 22)}</span>
    <div class="grow"><b>تحديث التطبيق</b><div class="muted small">الإصدار الحالي: <bdi dir="ltr">${BUILD.id}</bdi></div></div>
    ${st.updateReady ? html`<span class="badge warn">يتوفر تحديث</span>` : ''}
  </div>
  ${updateButtons(st)}
</section>`;

/** Actions for the buttons above; spread them into a view's `actions`. */
export const maintenanceActions = {
  async 'update-now'(ctx) {
    if (state.busy) return;
    if (ctx.st.updateReady && (await applyUpdate())) {
      toast('جارٍ تحديث التطبيق…', { kind: 'ok' });
      return;
    }
    state.busy = 'check';
    ctx.rerender();
    let result;
    try {
      result = await checkForUpdate();
    } finally {
      state.busy = '';
      ctx.rerender();
    }
    if (result.status === 'ready') {
      toast('تم تنزيل نسخة جديدة. جارٍ تحديث التطبيق…', { kind: 'ok' });
      if (!(await applyUpdate())) location.reload();
      return;
    }
    const [message, kind] = NOW_MESSAGES[result.status] || NOW_MESSAGES.error;
    toast(message, { kind, ms: 5000 });
  },

  async 'clear-cache'(ctx) {
    if (state.busy) return;
    if (navigator.onLine === false) {
      toast('اتصل بالإنترنت أولاً. بعد المسح يحتاج التطبيق إلى الإنترنت ليحمّل نفسه من جديد.', { kind: 'bad', ms: 6000 });
      return;
    }
    const ok = await confirmDialog({
      title: 'مسح الكاش وتحديث التطبيق؟',
      message: 'ستُحذف ملفات التطبيق المخزّنة على هذا الجهاز ويُحمَّل أحدث إصدار من الإنترنت. لا يتأثر أي بيان مسجّل ولا ما لم يُرسل بعد.',
      confirmLabel: 'مسح وتحديث',
    });
    if (!ok) return;
    state.busy = 'clear';
    ctx.rerender();
    toast('جارٍ مسح الكاش وتحديث التطبيق…');
    await hardRefresh();
  },
};
