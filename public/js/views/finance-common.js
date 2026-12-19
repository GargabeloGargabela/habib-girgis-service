// Pieces shared by the finance screens (administrators only).
import { html } from '../lib/util.js';
import { icon, spinner, emptyState } from '../ui/kit.js';
import { formatDateAr } from '../lib/dates.js';
import { formatMoney, formatMonthAr, monthOf, addMonths, monthRange, maxMonth, isMonthKey, signOf, entryLabel, entryKind } from '../lib/finance.js';
import { STATUS } from '../lib/labels.js';
import { byName } from './common.js';

export const CUR = 'ج.م';

/** An amount inside an LTR run, so digits and the minus sign are never reordered by the Arabic text around them. */
export const money = (n, { cur = false, sign = false, tone = false } = {}) => {
  const v = Number(n) || 0;
  const text = (sign && v > 0 ? '+' : '') + formatMoney(v);
  const cls = tone && v !== 0 ? (v < 0 ? ' neg' : ' pos') : '';
  return html`<bdi dir="ltr" class="money${cls}">${text}</bdi>${cur ? html` <span class="cur">${CUR}</span>` : ''}`;
};

// ---------------------------------------------------------------- navigation between the finance screens
const SECTIONS = [
  { id: 'finance', href: '#/finance', label: 'الملخص' },
  { id: 'finance/dues', href: '#/finance/dues', label: 'الشهريات' },
  { id: 'finance/ledger', href: '#/finance/ledger', label: 'العمليات' },
  { id: 'finance/log', href: '#/finance/log', label: 'سجل التعديلات' },
  { id: 'finance/settings', href: '#/finance/settings', label: 'الإعدادات' },
];
export const finNav = (current) =>
  html`<nav class="chips fin-nav" aria-label="أقسام الماليات">${SECTIONS.map(
    (s) => html`<a class="chip ${s.id === current ? 'on' : ''}" href="${s.href}" aria-current="${s.id === current ? 'page' : 'false'}">${s.label}</a>`,
  )}</nav>`;

// ---------------------------------------------------------------- what to show before the data is usable
const setupPrompt = () =>
  html`<section class="card pad stack">
    ${icon('wallet', 36)}
    <h2>جهّز الماليات أولاً</h2>
    <p class="muted">حدّد المبلغ الشهري لكل خادم (المعتاد 100 جنيه)، والشهر الذي يبدأ منه التحصيل، والرصيد الموجود الآن إن وُجد. بعدها تسجّل الشهريات والتبرعات والمصروفات، ويُجمع كل شيء تلقائياً في رصيد واحد بدون تقفيل شهري.</p>
    <button type="button" class="btn primary" data-act="setup">${icon('settings', 18)} إعداد الماليات</button>
  </section>`;

/**
 * Markup to show instead of a finance screen while it cannot show real data (not allowed, error, still loading,
 * not set up yet); null when the data is ready.
 */
export function financeGate({ st }) {
  if (!st.can.finance) return emptyState('shield', 'الماليات للإدارة فقط');
  if (st.financeError) {
    const denied = st.financeError === 'permission-denied';
    return html`<div class="stack">
      <div class="banner bad">${icon('alert')}<div class="grow"><b>تعذّر تحميل الماليات.</b>
        ${denied
          ? html`<div>قواعد الأمان في Firebase لا تسمح بقراءتها. غالباً لم تُنشر قواعد الماليات الجديدة بعد: افتح Firebase ← Firestore Database ← Rules، والصق محتوى الملف <bdi dir="ltr">firestore.rules</bdi> ثم اضغط Publish. وتأكد أن حسابك مسجّل بصلاحية «إدارة» في «الفريق والصلاحيات».</div>`
          : html`<div>${st.online ? 'حدث خطأ غير متوقع.' : 'لا يوجد اتصال بالإنترنت.'} (<bdi dir="ltr">${st.financeError}</bdi>)</div>`}
      </div></div>
      <button type="button" class="btn soft block" data-act="retry">${icon('refresh', 18)} إعادة المحاولة</button>
    </div>`;
  }
  if (!(st.loaded.ledger && st.loaded.plans && st.loaded.config)) {
    return html`${spinner()}${!st.online ? html`<p class="hint center">لا يوجد اتصال، ولم تُحمَّل الماليات على هذا الجهاز بعد. اتصل بالإنترنت مرة واحدة لتُحفظ هنا.</p>` : ''}`;
  }
  if (!st.financeConfig) return setupPrompt();
  return null;
}

// ---------------------------------------------------------------- pickers
/** Months to offer in a picker: from the earliest one in use up to two years ahead. */
export function monthChoices(fin, today, include = []) {
  const cur = monthOf(today);
  const known = [cur, ...include.filter(isMonthKey), ...fin.payments.map((p) => p.month).filter(isMonthKey)];
  if (isMonthKey(fin.config?.startMonth)) known.push(fin.config.startMonth);
  const lo = known.reduce((a, b) => (b < a ? b : a));
  const hi = maxMonth(addMonths(cur, 24), known.reduce((a, b) => (b > a ? b : a)));
  return monthRange(lo, hi, 300);
}
export const monthOptions = (list, selected) => list.map((m) => html`<option value="${m}" ${m === selected ? 'selected' : ''}>${formatMonthAr(m)}</option>`);

/** Servants for a <select>: people who are expected to pay first, then the others (marked). */
export function servantOptions(servants, selected) {
  const rank = (m) => (['active', 'irregular'].includes(m.status || 'active') ? 0 : 1);
  return [...servants]
    .sort((a, b) => rank(a) - rank(b) || byName(a, b))
    .map((m) => html`<option value="${m.id}" ${m.id === selected ? 'selected' : ''}>${m.name}${rank(m) ? ` (${STATUS[m.status] || ''})` : ''}</option>`);
}

/** Radio buttons drawn as chips. items = { value: label }; icons = { value: iconName } (optional). */
export const picks = (name, items, current, icons = {}) =>
  html`<div class="picks" role="radiogroup">${Object.entries(items).map(
    ([k, v]) => html`<label class="pick"><input type="radio" name="${name}" value="${k}" ${k === current ? 'checked' : ''}><span>${icons[k] ? icon(icons[k], 18) : ''}${v}</span></label>`,
  )}</div>`;

// ---------------------------------------------------------------- list rows
export const entryIconName = (e) => (e.type === 'payment' ? 'coins' : e.type === 'donation' ? 'heart' : { gifts: 'gift', drinks: 'cup', food: 'food', bookings: 'ticket' }[e.category] || 'tag');

/** One operation in a list. `balance` (number) shows the running balance after it. */
export function entryRow(e, { balance = null } = {}) {
  const inn = signOf(e) > 0;
  return html`<button type="button" class="item entry" data-act="open-entry" data-id="${e.id}">
    <span class="ico ${inn ? 'in' : 'out'}" aria-hidden="true">${icon(entryIconName(e), 20)}</span>
    <div class="item-main"><div class="item-title">${entryLabel(e)}</div><div class="item-sub">${entryKind(e)}${e.note ? ' · ' + e.note : ''}</div></div>
    <div class="item-trail col"><b>${money(inn ? e.amount : -e.amount, { tone: true, sign: true })}</b>${balance !== null ? html`<span class="muted small">الرصيد ${money(balance)}</span>` : ''}${e._pending ? html`<span class="muted small">${icon('clock', 12)} بانتظار الإرسال</span>` : ''}</div>
  </button>`;
}

/** Heading of one day in the operations list. */
export const dayHead = (day, { totals = true } = {}) =>
  html`<div class="day-head"><b>${formatDateAr(day.date, { weekday: true })}</b>${totals ? html`<span class="small muted">${day.in ? html`<span class="pos">+${money(day.in)}</span> ` : ''}${day.out ? html`<span class="neg">-${money(day.out)}</span> ` : ''}· الرصيد ${money(day.balance)}</span>` : ''}</div>`;

export const PAY_TONE = { paid: 'ok', over: 'ok', partial: 'warn', unpaid: 'bad', exempt: '', extra: 'brand', none: '' };

/** view.after hook of every finance screen: keeps the current section's chip in view inside the scrollable menu. */
export function finAfter(_ctx, main) {
  const on = main.querySelector('.fin-nav .chip.on');
  if (!on) return;
  const y = window.scrollY;
  on.scrollIntoView({ inline: 'center', block: 'nearest' });
  if (window.scrollY !== y) window.scrollTo(0, y);
}
