// The directory of everyone in the service (members and servants). Every servant sees everyone.
import { html } from '../lib/util.js';
import { icon, spinner, statusBadge, kindBadge } from '../ui/kit.js';
import { searchTokens, matchesTokens } from '../lib/arabic.js';
import { byName, personRow, personSub, emptyList } from './common.js';

const ui = { q: '', f: 'active', limit: 100 };

const FILTERS = [
  { id: 'active', label: 'النشطون', test: (m) => ['active', 'irregular'].includes(m.status || 'active') },
  { id: 'servants', label: 'الخدام', test: (m) => m.kind === 'servant' && m.status !== 'moved' },
  { id: 'lapsed', label: 'المنقطعون', test: (m) => m.status === 'lapsed' },
  { id: 'moved', label: 'انتقلوا', test: (m) => m.status === 'moved' },
  { id: 'all', label: 'الكل', test: () => true },
];

function listHtml({ st }) {
  const tokens = searchTokens(ui.q);
  const f = FILTERS.find((x) => x.id === ui.f) || FILTERS[0];
  const rows = (tokens.length ? st.members.filter((m) => matchesTokens(st.search.get(m.id) || '', tokens)) : st.members.filter(f.test)).slice().sort(byName);
  const shown = rows.slice(0, ui.limit);
  if (!shown.length) return html`<div class="card">${emptyList(tokens.length ? 'لا توجد نتائج مطابقة.' : 'لا يوجد أشخاص في هذه القائمة.')}</div>`;
  return html`<p class="hint">${tokens.length ? 'نتائج البحث في الجميع: ' : ''}${rows.length} شخص</p>
    <div class="list card">${shown.map((m) =>
      personRow(m, {
        sub: personSub(m),
        trail: html`${m.fu?.needsAction ? html`<span class="badge bad">يحتاج تدخل</span>` : ''}${m.status && m.status !== 'active' ? statusBadge(m.status) : ''}${kindBadge(m.kind)}`,
      }),
    )}</div>
    ${rows.length > shown.length ? html`<button type="button" class="btn soft block" data-act="more">عرض المزيد (${rows.length - shown.length})</button>` : ''}`;
}

export default {
  title: 'المخدومون',

  enter() {
    ui.q = '';
    ui.limit = 100;
  },

  render(ctx) {
    const { st } = ctx;
    if (!st.loaded.members) return spinner();
    return html`<div class="stack">
      <div class="search">${icon('search', 20)}<input id="q" class="input" data-in="search" type="search" inputmode="search" autocomplete="off" placeholder="ابحث بالاسم أو الموبايل أو المنطقة" value="${ui.q}"></div>
      <div class="chips">${FILTERS.map((f) => html`<button type="button" class="chip ${ui.f === f.id ? 'on' : ''}" data-act="filter" data-v="${f.id}">${f.label} (${st.members.filter(f.test).length})</button>`)}</div>
      <div id="list" class="stack">${listHtml(ctx)}</div>
    </div>
    <a class="fab" href="#/members/new" aria-label="إضافة شخص جديد">${icon('plus', 28)}</a>`;
  },

  inputs: {
    search(ctx, el) {
      ui.q = el.value;
      ui.limit = 100;
      const box = document.getElementById('list');
      if (box) box.innerHTML = String(listHtml(ctx));
    },
  },

  actions: {
    filter(ctx, el) {
      ui.f = el.dataset.v;
      ui.limit = 100;
      ctx.rerender();
    },
    more(ctx) {
      ui.limit += 100;
      ctx.rerender();
    },
  },
};
