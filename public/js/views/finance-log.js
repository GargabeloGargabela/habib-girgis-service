// The change log: every addition, edit and deletion in the finance section, with who did it and when
// (administrators only). A deleted operation can be brought back from here.
import { html } from '../lib/util.js';
import { icon, spinner } from '../ui/kit.js';
import { formatDateAr, formatTimeAr, isoFromMs } from '../lib/dates.js';
import { LOG_ACTIONS, LOG_KINDS } from '../lib/labels.js';
import { chipRow, emptyList } from './common.js';
import { finAfter, financeGate, finNav } from './finance-common.js';

const PAGE = 100;
const FILTERS = [
  { id: 'all', label: 'الكل' },
  { id: 'create', label: 'إضافة' },
  { id: 'update', label: 'تعديل' },
  { id: 'delete', label: 'حذف' },
];
const ICONS = { create: ['plus', 'in'], update: ['edit', 'neutral'], delete: ['trash', 'out'] };
const RESTORABLE = ['payment', 'donation', 'expense'];

let state = { status: 'idle', docs: [], limit: PAGE, filter: 'all', error: null };
let loadId = 0;

async function load(ctx) {
  const mine = ++loadId;
  state.status = 'loading';
  state.error = null;
  ctx.rerender();
  try {
    const docs = await ctx.store.actions.loadLog({ limit: state.limit });
    if (mine !== loadId) return;
    state.docs = docs;
    state.status = 'ready';
  } catch (e) {
    if (mine !== loadId) return;
    state.status = 'error';
    state.error = e;
  }
  ctx.rerender();
}

export default {
  title: 'سجل التعديلات',
  parent: 'finance',
  admin: true,
  after: finAfter,

  enter(ctx) {
    state = { status: 'idle', docs: [], limit: PAGE, filter: 'all', error: null };
    if (ctx.st.can.finance) load(ctx);
  },

  render(ctx) {
    const gate = financeGate(ctx);
    if (gate) return html`<div class="stack">${gate}</div>`;
    const { st } = ctx;
    const nav = finNav('finance/log');
    if (state.status === 'idle' || state.status === 'loading') return html`<div class="stack">${nav}${spinner()}</div>`;
    if (state.status === 'error') {
      return html`<div class="stack">${nav}
        <div class="banner bad">${icon('alert')}<div class="grow">تعذّر تحميل السجل. ${st.online ? '' : 'لا يوجد اتصال بالإنترنت.'}</div></div>
        <button type="button" class="btn soft block" data-act="reload-log">${icon('refresh', 18)} إعادة المحاولة</button></div>`;
    }
    const docs = state.docs.filter((l) => state.filter === 'all' || l.action === state.filter);
    const exists = new Set(st.ledger.map((e) => e.id));
    return html`<div class="stack">
      ${nav}
      <p class="hint">كل إضافة أو تعديل أو حذف في الماليات يُسجَّل هنا باسم من قام به، ولا يمكن تعديل هذا السجل أو حذفه. العملية المحذوفة بالخطأ يمكن استرجاعها.</p>
      ${chipRow(FILTERS, state.filter, 'log-filter')}
      ${docs.length
        ? html`<div class="list card">${docs.map((l) => {
            const [ic, tone] = ICONS[l.action] || ['note', 'neutral'];
            const back = l.action === 'delete' && RESTORABLE.includes(l.kind) && l.before && !exists.has(l.entryId);
            return html`<div class="item log">
              <span class="ico ${tone}" aria-hidden="true">${icon(ic, 20)}</span>
              <div class="item-main"><div class="item-title wrap">${l.summary}</div><div class="item-sub wrap">${LOG_ACTIONS[l.action] || ''} · ${LOG_KINDS[l.kind] || ''} · ${l.byName || l.by} · ${formatDateAr(isoFromMs(l.at))} ${formatTimeAr(l.at)}</div></div>
              ${back ? html`<button type="button" class="btn sm soft" data-act="restore" data-id="${l.id}">استرجاع</button>` : ''}
            </div>`;
          })}</div>`
        : html`<div class="card">${emptyList(state.docs.length ? 'لا يوجد شيء في هذا التصنيف.' : 'لا توجد تعديلات مسجّلة بعد.')}</div>`}
      ${state.docs.length >= state.limit ? html`<button type="button" class="btn ghost block" data-act="more-log">عرض المزيد</button>` : ''}
    </div>`;
  },

  actions: {
    'log-filter'(ctx, el) {
      state.filter = el.dataset.v;
      ctx.rerender();
    },
    'reload-log': (ctx) => load(ctx),
    'more-log'(ctx) {
      state.limit += PAGE;
      load(ctx);
    },
    restore(ctx, el) {
      const log = state.docs.find((l) => l.id === el.dataset.id);
      const res = ctx.store.actions.restoreEntry(log);
      ctx.toast(res.ok ? 'تم استرجاع العملية' : res.error, { kind: res.ok ? 'ok' : 'bad' });
      if (res.ok) setTimeout(() => load(ctx), 300); // the log entry for the restore appears a moment later
    },
  },
};
