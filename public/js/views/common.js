// Small view helpers shared by every screen.
import { html } from '../lib/util.js';
import { avatar, icon } from '../ui/kit.js';
import { formatPhone } from '../lib/phone.js';
import { formatDateAr } from '../lib/dates.js';
import { MEETING_TYPES, REASONS, ROLE } from '../lib/labels.js';

const collator = new Intl.Collator('ar');
export const byName = (a, b) => collator.compare(a.name, b.name);

export const meetingTitle = (m) => m.title || MEETING_TYPES[m.type] || 'لقاء';
export const meetingLabel = (m, today) =>
  `${meetingTitle(m)} · ${formatDateAr(m.date, { weekday: true, year: false })}${m.date === today ? ' (اليوم)' : ''}`;

export const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || '';
export const personSub = (m) => [m.area, m.phone ? formatPhone(m.phone) : ''].filter(Boolean).join(' · ');
/** Name of a team member from their e-mail (falls back to the part before @). */
export const staffName = (st, email) => (email ? st.staff.find((s) => s.id === email)?.name || email.split('@')[0] : '');

export const profileHref = (id) => `#/member/${encodeURIComponent(id)}`;

/** A row in a people list. `trail` is html. */
export const personRow = (m, { sub, trail = '', href } = {}) => html`<a class="item" href="${href ?? profileHref(m.id)}">
  ${avatar(m.name)}
  <div class="item-main"><div class="item-title">${m.name}</div><div class="item-sub">${sub ?? personSub(m)}</div></div>
  <div class="item-trail">${trail}</div>
</a>`;

export const REASON_TONE = { needsAction: 'bad', frequent: 'bad', due: 'warn', missedLast: 'warn' };
export const reasonBadges = (reasons) => reasons.map((r) => html`<span class="badge ${REASON_TONE[r]}">${REASONS[r]}</span>`);

export const sectionTitle = (text, trail = '') => html`<div class="section-title"><span>${text}</span>${trail}</div>`;
export const emptyList = (text) => html`<div class="empty small">${text}</div>`;

export const chipRow = (items, current, act) =>
  html`<div class="chips" role="tablist">${items.map(
    (i) => html`<button type="button" class="chip ${i.id === current ? 'on' : ''}" data-act="${act}" data-v="${i.id}">${i.label}</button>`,
  )}</div>`;

/** A labelled form field with a slot for a validation message (filled by showErrors). */
export const field = (label, control, { hint = '' } = {}) =>
  html`<div class="field"><label>${label}</label>${control}${hint ? html`<span class="hint">${hint}</span>` : ''}<span class="err" hidden></span></div>`;

/** Marks fields invalid. `errors` is { inputName: message }; inputs are found by their name attribute. */
export function showErrors(form, errors) {
  form.querySelectorAll('.field').forEach((f) => {
    f.classList.remove('invalid');
    const e = f.querySelector('.err');
    if (e) {
      e.hidden = true;
      e.textContent = '';
    }
  });
  let first = null;
  for (const [name, msg] of Object.entries(errors)) {
    const input = form.querySelector(`[name="${name}"]`);
    const f = input?.closest('.field');
    if (!f) continue;
    f.classList.add('invalid');
    const e = f.querySelector('.err');
    if (e) {
      e.textContent = msg;
      e.hidden = false;
    }
    first ||= input;
  }
  first?.focus();
}

/** Clears a field's error as soon as the person edits that field (call once per form). */
export function clearOnEdit(form) {
  const reset = (e) => {
    const f = e.target.closest?.('.field');
    if (!f?.classList.contains('invalid')) return;
    f.classList.remove('invalid');
    const msg = f.querySelector('.err');
    if (msg) {
      msg.hidden = true;
      msg.textContent = '';
    }
  };
  form.addEventListener('input', reset);
  form.addEventListener('change', reset);
}

/** Resolves once a just-created member shows up in the store (or after `ms`). */
export function waitForMember(store, id, ms = 3000) {
  return new Promise((resolve) => {
    if (store.state.byId.has(id)) return resolve(true);
    const timer = setTimeout(() => (off(), resolve(false)), ms);
    const off = store.subscribe(() => {
      if (store.state.byId.has(id)) {
        clearTimeout(timer);
        off();
        resolve(true);
      }
    });
  });
}

/** The role shown next to a person's name: the platform owner is not just "administration". */
export const roleLabel = (me) => (me?.owner ? 'مالك المنصة' : ROLE[me?.role] || '');

/** The demo-only "try another account" buttons (empty in the real app). */
export const demoSwitcher = (st, store, me) =>
  st.mode === 'demo'
    ? html`<section class="card pad stack">
        <b>تجربة الصلاحيات</b>
        <p class="muted small">بدّل الحساب التجريبي لترى الفرق بين مالك المنصة والأمين والخادم.</p>
        <div class="cluster">${Object.entries(store.backend.demoUsers || {}).map(([k, u]) => html`<button type="button" class="btn sm ${u.email === me?.email ? 'primary' : 'soft'}" data-act="demo-user" data-v="${k}">${u.name}</button>`)}</div>
      </section>`
    : '';

/** Actions shared by the screens that show the account (spread into a view's `actions`). */
export const accountActions = {
  'demo-user'(ctx, el) {
    ctx.store.backend.demoSwitchUser(el.dataset.v);
    ctx.toast('تم تبديل الحساب التجريبي');
  },

  async logout(ctx) {
    const { st } = ctx;
    if (st.pending > 0) {
      const ok = await ctx.confirmDialog({
        title: 'توجد بيانات لم تُرسل بعد',
        message: `هناك ${st.pending} عملية محفوظة على هذا الجهاز ولم تصل للخادم بعد. إن سجّلت الخروج الآن فقد تضيع. اتصل بالإنترنت وانتظر حتى تختفي علامة «بانتظار الإرسال».`,
        confirmLabel: 'خروج رغم ذلك',
        danger: true,
      });
      if (!ok) return;
    }
    await ctx.store.signOut();
    if (ctx.store.backend.mode === 'firebase') location.reload();
  },
};

/** One row of a menu card: an icon tile, a title with a line under it, and an arrow. */
export const menuLink = (href, ic, title, sub = '') => html`<a class="item" href="${href}">
  <span class="avatar" style="--h:210;width:42px;height:42px;border-radius:12px" aria-hidden="true">${icon(ic, 22)}</span>
  <div class="item-main"><div class="item-title">${title}</div>${sub ? html`<div class="item-sub">${sub}</div>` : ''}</div>
  <div class="item-trail"><span class="muted" style="display:inline-flex">${icon('chevron', 20)}</span></div>
</a>`;
