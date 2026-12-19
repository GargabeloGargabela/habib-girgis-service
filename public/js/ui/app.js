// App shell: hash router, top bar, bottom tabs, event delegation and re-rendering.
// A view is { title(ctx), parent, admin, static, enter, render(ctx), after, actions, inputs, changes, forms, leave }.
// Markup carries data-act / data-in / data-ch / data-form attributes; handlers live in the view.
import { html, raw } from '../lib/util.js';
import { icon, toast, openSheet, confirmDialog } from './kit.js';
import { routes, platformRoutes } from '../views/routes.js';
import { gateViews } from '../views/gate.js';
import { emptyState } from './kit.js';
import { applyUpdate } from './maintenance.js';
import { effectiveConfig, DEFAULT_LOGO } from '../lib/identity.js';

const TABS = [
  { id: 'home', label: 'الرئيسية', icon: 'home' },
  { id: 'attendance', label: 'الحضور', icon: 'scan' },
  { id: 'members', label: 'المخدومون', icon: 'users' },
  { id: 'followups', label: 'الافتقاد', icon: 'heart' },
  { id: 'finance', label: 'الماليات', icon: 'wallet', finance: true }, // administrators only
  { id: 'more', label: 'المزيد', icon: 'dots' },
];

// The owner's home (no service open) has its own two tabs.
const PLATFORM_TABS = [
  { id: 'services', label: 'الخدمات', icon: 'folder' },
  { id: 'account', label: 'المزيد', icon: 'dots' },
];

export function createApp({ root, config }) {
  let store = null;
  let st = null;
  let route = null;
  let routeId = 0;
  let gate = null; // { name, err } while a full-screen state is shown
  let navigated = false;
  let queued = false;
  const globalActions = {};

  const nav = (path, { replace = false } = {}) => {
    const target = '#/' + String(path).replace(/^#?\/?/, '');
    if (replace) location.replace(target);
    else location.hash = target;
  };

  // Screens drawn inside the app shell: a service is open, or it is the owner's home.
  const inShell = () => !!st && (st.phase === 'ready' || st.phase === 'platform');

  function parseRoute() {
    const table = st?.phase === 'platform' ? platformRoutes : routes;
    const start = table[0];
    const hash = location.hash.replace(/^#\/?/, '') || start.tab;
    const [path, qs] = hash.split('?');
    const params = Object.fromEntries(new URLSearchParams(qs || ''));
    for (const r of table) {
      const m = path.match(r.re);
      if (m) return { view: r.view, args: m.slice(1).map(decodeURIComponent), params, tab: r.tab, path };
    }
    return { view: start.view, args: [], params: {}, tab: start.tab, path: start.tab, redirect: true };
  }

  // The settings every screen reads: the app's static settings with the open service's own name, card lines and logo on top.
  let effective = null;
  const identity = () => {
    if (!effective || effective.service !== st?.service || effective.logo !== st?.logo) {
      effective = { service: st?.service, logo: st?.logo, value: effectiveConfig(config, st?.service, st?.logo) };
    }
    return effective.value;
  };

  const ctx = () => ({
    store,
    st,
    config: identity(),
    args: route?.args || [],
    params: route?.params || {},
    can: st?.can,
    nav,
    back,
    toast,
    openSheet,
    confirmDialog,
    rerender,
    gate: (name, err) => showGate(name, err),
  });

  function back() {
    const p = route?.view.parent;
    if (navigated) history.back();
    else nav(typeof p === 'function' ? p(ctx()) : p || 'home', { replace: true });
  }

  // ---------- rendering ----------
  function patch(el, markup) {
    const a = document.activeElement;
    const id = a && el.contains(a) && a.id ? a.id : null;
    const sel = id && typeof a.selectionStart === 'number' ? [a.selectionStart, a.selectionEnd] : null;
    const y = window.scrollY;
    el.innerHTML = markup;
    if (id) {
      const n = el.querySelector('#' + CSS.escape(id));
      if (n) {
        n.focus({ preventScroll: true });
        if (sel && n.setSelectionRange) {
          try {
            n.setSelectionRange(sel[0], sel[1]);
          } catch (_) {
            /* not a text field */
          }
        }
      }
    }
    if (window.scrollY !== y) window.scrollTo(0, y);
  }

  function rerender() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      render();
    });
  }

  function showGate(name, err) {
    gate = { name, err };
    render();
  }

  function render() {
    const phase = st?.phase;
    if (gate && !(inShell() && gate.name !== 'setup' && gate.name !== 'sdk-error')) {
      renderGate(gate.name, gate.err);
      return;
    }
    if (!inShell()) {
      renderGate(phase || 'boot', st?.error);
      return;
    }
    gate = null;
    renderShell();
  }

  function renderGate(name, err) {
    const g = gateViews[name] || gateViews.boot;
    root.dataset.mode = 'gate';
    patch(root, String(g.render({ ...ctx(), err })));
  }

  let shellBuilt = false;
  function buildShell() {
    root.dataset.mode = 'shell';
    root.innerHTML = String(html`<div class="shell">
      <header class="topbar"><button type="button" class="icon-btn" id="backBtn" data-act="back" aria-label="رجوع" hidden>${icon('back')}</button><img class="brand-logo" id="brandLogo" src="${DEFAULT_LOGO}" alt="" width="34" height="34"><h1 id="title"></h1><span id="chip"></span></header>
      <div class="owner-bar" id="ownerBar" hidden></div>
      <main class="page" id="view" tabindex="-1"></main>
      <nav class="bottom-nav" aria-label="التنقل"><div class="inner" id="tabs"></div></nav>
    </div>`);
    shellBuilt = true;
  }

  let lastRouteKey = '';
  function renderShell() {
    if (root.dataset.mode !== 'shell' || !shellBuilt) buildShell();
    const r = (route = parseRoute());
    if (r.redirect && location.hash.replace(/^#\/?/, '') !== r.path) {
      nav(r.path, { replace: true }); // an address that means nothing here (for example the owner's page after opening a service)
    }
    const view = r.view;
    const c = ctx();
    const key = location.hash;
    const entering = key !== lastRouteKey;
    if (entering) {
      lastRouteKey = key;
      routeId++;
      view.enter?.(c);
      window.scrollTo(0, 0);
    }

    // top bar
    const title = typeof view.title === 'function' ? view.title(c) : view.title || '';
    root.querySelector('#title').textContent = title;
    const hasBack = !!view.parent;
    root.querySelector('#backBtn').hidden = !hasBack;
    const brand = root.querySelector('#brandLogo');
    brand.hidden = hasBack; // the logo sits where the back button is not needed
    const logoSrc = c.config.logo || DEFAULT_LOGO; // the open service's own logo, otherwise the app's
    if (brand.dataset.src !== logoSrc) {
      brand.dataset.src = logoSrc;
      brand.src = logoSrc;
    }
    root.querySelector('#chip').innerHTML = String(syncChip());
    const name = st.phase === 'platform' ? c.config.platformName || c.config.serviceName : c.config.serviceName;
    document.title = title ? `${title} · ${name}` : name;

    // the owner works inside a service: a bar says so and leads back to the list of services
    const bar = root.querySelector('#ownerBar');
    bar.hidden = !(st.phase === 'ready' && st.owner);
    if (!bar.hidden) bar.innerHTML = String(ownerBar(st));

    // tabs
    const platform = st.phase === 'platform';
    const queueCount = platform ? 0 : store.queues().length;
    root.querySelector('#tabs').innerHTML = (platform ? PLATFORM_TABS : TABS.filter((t) => !t.finance || st.can.finance)).map(
      (t) => `<a class="nav-item ${t.id === r.tab ? 'active' : ''}" href="#/${t.id}" ${t.id === r.tab ? 'aria-current="page"' : ''}>${icon(t.icon, 24)}<span>${t.label}</span>${t.id === 'followups' && queueCount ? `<span class="nav-badge">${queueCount > 99 ? '99+' : queueCount}</span>` : ''}</a>`,
    ).join('');

    // content (static views are only drawn when entering or when they ask for it)
    const main = root.querySelector('#view');
    if (view.admin && !st.can.admin) {
      patch(main, String(emptyState('shield', 'هذه الصفحة للإدارة فقط')));
      return;
    }
    if (view.static && !entering && !view._force) return;
    view._force = false;
    patch(main, String(view.render(c)) + updateBanner());
    view.after?.(c, main);
  }

  const ownerBar = (state) => html`<span class="grow">${icon('shield', 18)}<span class="truncate">مالك المنصة${state.service?.paused ? html` · <b>متوقفة الآن</b>` : ''}</span></span><button type="button" class="btn sm soft" data-act="leave-service">${icon('back', 16)} العودة للخدمات</button>`;

  function syncChip() {
    if (st.mode === 'demo') return html`<span class="sync warn">${icon('info', 16)} نسخة تجريبية</span>`;
    if (!st.online) return html`<span class="sync warn">${icon('wifiOff', 16)} بدون إنترنت</span>`;
    if (st.pending > 0) return html`<span class="sync warn">${icon('refresh', 16)} ${st.pending} بانتظار الإرسال</span>`;
    return '';
  }

  function updateBanner() {
    if (!st.updateReady) return '';
    return String(html`<div class="banner" style="margin-top:14px">${icon('refresh')}<div class="grow">يتوفر تحديث جديد للتطبيق.</div><button type="button" class="btn sm primary" data-act="apply-update">تحديث الآن</button></div>`);
  }

  // ---------- events ----------
  const handlers = () => ({ ...(route?.view || {}), ...(gate || !inShell() ? gateViews[gate?.name || st?.phase || 'boot'] || {} : {}) });
  const pick = (kind, name) => {
    const active = gate || !inShell() ? gateViews[gate?.name || st?.phase || 'boot'] : route?.view;
    return active?.[kind]?.[name] || (kind === 'actions' ? globalActions[name] : null);
  };

  root.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || !root.contains(el)) return;
    const fn = pick('actions', el.dataset.act);
    if (!fn) return;
    e.preventDefault();
    fn(ctx(), el, e);
  });
  root.addEventListener('input', (e) => {
    const el = e.target.closest('[data-in]');
    const fn = el && pick('inputs', el.dataset.in);
    if (fn) fn(ctx(), el, e);
  });
  root.addEventListener('change', (e) => {
    const el = e.target.closest('[data-ch]');
    const fn = el && pick('changes', el.dataset.ch);
    if (fn) fn(ctx(), el, e);
  });
  root.addEventListener('submit', (e) => {
    const form = e.target.closest('form[data-form]');
    const fn = form && pick('forms', form.dataset.form);
    if (fn) {
      e.preventDefault();
      fn(ctx(), form, e);
    }
  });
  void handlers;

  Object.assign(globalActions, {
    back: () => back(),
    retry: () => (store ? store.retry() : location.reload()),
    reload: () => location.reload(),
    'sign-in': async () => {
      try {
        await store.signIn();
      } catch (e) {
        const msg =
          {
            'auth/unauthorized-domain': 'هذا الرابط غير مضاف إلى النطاقات المسموحة في Firebase (Authentication ← Settings ← Authorized domains).',
            'auth/network-request-failed': 'تعذّر الاتصال بالإنترنت. حاول مرة أخرى.',
            'auth/operation-not-allowed': 'تسجيل الدخول بـ Google غير مفعّل في Firebase (Authentication ← Sign-in method).',
            'auth/internal-error': 'حدث خطأ داخلي في تسجيل الدخول. أعد المحاولة.',
          }[e.code] || `تعذّر تسجيل الدخول (${e.code || e.message}).`;
        toast(msg, { kind: 'bad', ms: 7000 });
      }
    },
    'sign-out': async () => {
      await store.signOut();
      if (store.backend.mode === 'firebase') location.reload();
    },
    // Out of the open service: the owner to the list of all services, a person who belongs to several to his own list.
    'leave-service': async () => {
      if (st.pending > 0) {
        const ok = await confirmDialog({
          title: 'توجد بيانات لم تُرسل بعد',
          message: `هناك ${st.pending} عملية محفوظة على هذا الجهاز ولم تصل للخادم بعد (لا يوجد اتصال). ستُرسل تلقائياً عند عودة الاتصال بشرط ألا تغلق التطبيق أو تمسح بياناته قبل ذلك. هل تخرج من الخدمة الآن؟`,
          confirmLabel: 'خروج',
        });
        if (!ok) return;
      }
      store.actions.leaveService();
      nav(st.owner ? 'services' : 'home', { replace: true });
    },
    'apply-update': async () => {
      if (!(await applyUpdate())) location.reload();
    },
    'copy-email': async (c, el) => {
      const { copyText } = await import('../lib/util.js');
      toast((await copyText(el.dataset.value)) ? 'تم النسخ' : 'تعذّر النسخ', { kind: 'ok' });
    },
  });

  window.addEventListener('hashchange', () => {
    navigated = true;
    if (inShell()) render();
  });

  return {
    attach(s) {
      store = s;
      st = s.state;
      store.subscribe(() => rerender());
      render();
    },
    gate: showGate,
    rerender,
    nav,
  };
}

export { raw };
