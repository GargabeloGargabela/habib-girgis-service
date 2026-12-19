// Shared UI pieces: icons, avatars, badges, toast, bottom sheets, confirm dialog.
import { html, raw, esc, initials, hueOf } from '../lib/util.js';
import { STATUS, KIND } from '../lib/labels.js';

const P = {
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5H10v-5.5h4v5.5h4.5V10"/>',
  scan: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M7.5 12h9"/>',
  users: '<circle cx="9" cy="8.5" r="3.4"/><path d="M2.8 20c0-3.5 2.8-5.8 6.2-5.8s6.2 2.3 6.2 5.8"/><circle cx="17.2" cy="9.5" r="2.5"/><path d="M17.5 14.4c2.3.2 4 1.8 4 4.4"/>',
  heart: '<path d="M12 20.5C7 17.2 3 13.8 3 9.5 3 6.9 5 5 7.4 5c1.8 0 3.3.9 4.6 2.7C13.3 5.9 14.8 5 16.6 5 19 5 21 6.9 21 9.5c0 4.3-4 7.7-9 11z"/>',
  dots: '<circle cx="5.5" cy="12" r="1.7" fill="currentColor"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/><circle cx="18.5" cy="12" r="1.7" fill="currentColor"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  cake: '<path d="M4 20h16M5 20v-6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v6M12 12V8.5"/><path d="M12 8.5c-1.3-1-1.3-2.4 0-3.8 1.300 1.400 1.300 2.800 0 3.800z"/>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  logout: '<path d="M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3M16 8l4 4-4 4M20 12H9"/>',
  download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14"/>',
  upload: '<path d="M12 16V5M7.5 9.5 12 5l4.500 4.500M5 20h14"/>',
  printer: '<path d="M7 9V4h10v5M7 17H5a1.500 1.500 0 0 1-1.500-1.500v-5A1.500 1.500 0 0 1 5 9h14a1.500 1.500 0 0 1 1.500 1.500v5A1.500 1.500 0 0 1 19 17h-2"/><rect x="7" y="14" width="10" height="6" rx="1"/>',
  phone: '<path d="M5.500 4h3.500l1.800 4.500-2.300 1.500a11 11 0 0 0 5 5l1.500-2.300 4.500 1.800v3.500a2 2 0 0 1-2 2A16 16 0 0 1 3.500 6a2 2 0 0 1 2-2z"/>',
  chat: '<path d="M20 12a8 8 0 0 1-11.800 7L4 20l1.200-4A8 8 0 1 1 20 12z"/>',
  back: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  chevron: '<path d="m14.500 6-6 6 6 6"/>',
  userPlus: '<circle cx="10" cy="8" r="3.500"/><path d="M3.500 20c0-3.500 2.800-6 6.500-6s6.500 2.500 6.500 6M19 8v6M16 11h6"/>',
  edit: '<path d="M4 20l1-4L16.500 4.500a2 2 0 0 1 3 3L8 19l-4 1z"/><path d="m14.500 6.500 3 3"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  share: '<circle cx="6" cy="12" r="2.500"/><circle cx="18" cy="6" r="2.500"/><circle cx="18" cy="18" r="2.500"/><path d="m8.300 10.800 7.400-3.600M8.300 13.200l7.400 3.600"/>',
  flash: '<path d="M13 3 5 13.500h6L10 21l8-10.500h-6L13 3z"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14-4.500L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4.500L20 15M20 20v-5h-5"/>',
  wifiOff: '<path d="M3 3l18 18M8.500 8.500A9 9 0 0 0 3 11M16.500 11.500a9 9 0 0 0-3.800-2.300M5.500 14.500a9 9 0 0 1 3.500-2M12 19.500h.01"/>',
  alert: '<path d="M12 4 2.500 20h19L12 4zM12 10v4.500M12 17.500v.01"/>',
  clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>',
  shield: '<path d="M12 3l7.500 3v5.500c0 4.500-3 8-7.500 9.500-4.500-1.500-7.500-5-7.500-9.500V6L12 3z"/><path d="m9 12 2.200 2.200L15.500 10"/>',
  idcard: '<rect x="3" y="5" width="18" height="14" rx="2.500"/><circle cx="9" cy="11" r="2"/><path d="M5.500 16c.5-1.500 1.800-2.200 3.500-2.200s3 .7 3.500 2.200M15 10h3M15 13h3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.500M12 7.500v.01"/>',
  qr: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2.500v2.500H14zM18 18h2M18 14v2M14 19v1"/>',
  note: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h7"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.500 11a6.500 6.500 0 0 0 13 0M12 17.500V21"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.500M12 18.500V21M3 12h2.500M18.500 12H21M5.600 5.600l1.800 1.800M16.600 16.600l1.800 1.800M5.600 18.400l1.800-1.800M16.600 7.400l1.800-1.800"/>',
  folder: '<path d="M3.500 7a2 2 0 0 1 2-2h4l2 2.500h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7z"/>',
  moon: '<path d="M20 14.500A8 8 0 1 1 9.500 4a6.500 6.500 0 0 0 10.500 10.500z"/>',
  star: '<path d="m12 3.500 2.600 5.300 5.800.8-4.200 4.100 1 5.800L12 16.800 6.800 19.500l1-5.800L3.600 9.600l5.800-.8L12 3.500z"/>',
  // finance
  wallet: '<path d="M4 7.500A2.500 2.500 0 0 1 6.500 5H18v3"/><path d="M4 7.500V17a2.500 2.500 0 0 0 2.500 2.500H20V8H6.500A2.500 2.500 0 0 1 4 7.500z"/><circle cx="16" cy="13.500" r="1.100" fill="currentColor"/>',
  coins: '<ellipse cx="12" cy="7" rx="7" ry="3"/><path d="M5 7v5c0 1.700 3.100 3 7 3s7-1.300 7-3V7M5 12v5c0 1.700 3.100 3 7 3s7-1.300 7-3v-5"/>',
  arrowIn: '<path d="M12 5v12M6.500 12 12 17.500 17.500 12"/>',
  arrowOut: '<path d="M12 19V7M6.500 12 12 6.500 17.500 12"/>',
  gift: '<rect x="3.500" y="9" width="17" height="4" rx="1"/><path d="M5 13v7h14v-7M12 9v11"/><path d="M12 9c-1-3-3-5-5-4s-1 4 5 4zM12 9c1-3 3-5 5-4s1 4-5 4z"/>',
  cup: '<path d="M5 8h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5V8z"/><path d="M16 9.500h1.500a2.500 2.500 0 0 1 0 5H16M8 3.500v2M11.500 3.500v2"/>',
  food: '<path d="M7 3v7a2 2 0 0 0 2 2v9M11 3v7a2 2 0 0 1-2 2M9 3v6M17 21V3c-2.500 1.500-3.500 4-3.500 7.500 0 1.500 1 2.500 3.500 2.500"/>',
  ticket: '<path d="M4 8.500A1.500 1.500 0 0 1 5.500 7h13A1.500 1.500 0 0 1 20 8.500V10a2 2 0 0 0 0 4v1.500a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 15.500V14a2 2 0 0 0 0-4V8.500z"/><path d="M14 7v10" stroke-dasharray="1.800 2.200"/>',
  tag: '<path d="M3.500 4.500v7l9 9 8-8-9-9h-7a1 1 0 0 0-1 1z"/><circle cx="8" cy="9" r="1.300" fill="currentColor"/>',
  history: '<path d="M4 12a8 8 0 1 0 2.500-5.800L4 8.500M4 4v4.500h4.500M12 8v4.500l3 1.500"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
};

/** Inline SVG icon (24x24 grid, stroke follows the text colour). */
export const icon = (name, size = 22) =>
  raw(`<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`);

export const avatar = (name, size = 42) =>
  html`<span class="avatar" style="--h:${hueOf(name)};width:${size}px;height:${size}px;font-size:${Math.round(size * 0.4)}px" aria-hidden="true">${initials(name)}</span>`;

const STATUS_TONE = { active: 'ok', irregular: 'warn', lapsed: 'bad', moved: '' };
export const statusBadge = (status) => html`<span class="badge ${STATUS_TONE[status] || ''}">${STATUS[status] || status}</span>`;
export const kindBadge = (kind) => (kind === 'servant' ? html`<span class="badge brand">${KIND.servant}</span>` : '');
export const phoneHtml = (v) => (v ? html`<bdi dir="ltr">${v}</bdi>` : '');
export const spinner = () => raw('<div class="spinner" role="status" aria-label="جارٍ التحميل"></div>');
export const emptyState = (iconName, title, text = '') =>
  html`<div class="empty">${icon(iconName, 44)}<h2>${title}</h2>${text ? html`<p class="small">${text}</p>` : ''}</div>`;

// ---------- toast ----------
export function toast(message, { kind = '', ms = 3400, action = null } = {}) {
  const box = document.getElementById('toasts');
  if (!box) return;
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.setAttribute('role', kind === 'bad' ? 'alert' : 'status');
  el.innerHTML = `<span>${esc(message)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
  if (action) {
    el.querySelector('button').addEventListener('click', () => {
      el.remove();
      action.run();
    });
  }
  box.appendChild(el);
  setTimeout(() => el.remove(), ms);
  while (box.children.length > 3) box.firstChild.remove();
}

// ---------- bottom sheet ----------
const stack = [];

/** Opens a bottom sheet. body/foot are html strings (or html`` results). Returns { el, close, $ }. */
export function openSheet({ title = '', body = '', foot = '', onMount, onClose }) {
  const host = document.getElementById('overlays');
  const opener = document.activeElement;
  const back = document.createElement('div');
  back.className = 'backdrop';
  back.innerHTML = String(
    html`<div class="sheet" role="dialog" aria-modal="true" aria-label="${title}">
      <div class="sheet-head"><h2>${title}</h2><button type="button" class="icon-btn" data-close aria-label="إغلاق">${icon('x')}</button></div>
      <div class="sheet-body">${raw(String(body))}</div>
      ${foot ? html`<div class="sheet-foot">${raw(String(foot))}</div>` : ''}
    </div>`,
  );
  let closed = false;
  const api = {
    el: back,
    $: (sel) => back.querySelector(sel),
    close(result) {
      if (closed) return;
      closed = true;
      const i = stack.indexOf(api);
      if (i >= 0) stack.splice(i, 1);
      back.remove();
      document.body.classList.toggle('noscroll', stack.length > 0);
      try {
        opener?.focus?.({ preventScroll: true });
      } catch (_) {
        /* ignore */
      }
      onClose?.(result);
    },
  };
  back.addEventListener('click', (e) => {
    if (e.target === back || e.target.closest('[data-close]')) api.close();
  });
  host.appendChild(back);
  stack.push(api);
  document.body.classList.add('noscroll');
  onMount?.(api);
  const first = back.querySelector('input:not([type=hidden]), select, textarea');
  (first || back.querySelector('.sheet')).focus?.({ preventScroll: true });
  return api;
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && stack.length) stack[stack.length - 1].close();
});

/** Promise<boolean> confirm dialog. */
export function confirmDialog({ title, message = '', confirmLabel = 'تأكيد', cancelLabel = 'إلغاء', danger = false }) {
  return new Promise((resolve) => {
    let answer = false;
    openSheet({
      title,
      body: html`<p>${message}</p>`,
      foot: html`<button type="button" class="btn ghost" data-close>${cancelLabel}</button><button type="button" class="btn ${danger ? 'danger' : 'primary'}" data-yes>${confirmLabel}</button>`,
      onMount: (s) => s.$('[data-yes]').addEventListener('click', () => ((answer = true), s.close())),
      onClose: () => resolve(answer),
    });
  });
}
