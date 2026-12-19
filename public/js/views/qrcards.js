// Printable attendance cards (administration only), nine to an A4 page. Print from a computer, or "Save as PDF" on a phone.
import { html, raw } from '../lib/util.js';
import { icon, spinner } from '../ui/kit.js';
import { cardSvg } from '../ui/qr.js';
import { byName, chipRow } from './common.js';

const ui = { f: 'members' };

const live = (m) => ['active', 'irregular'].includes(m.status || 'active');
const FILTERS = [
  { id: 'members', label: 'المخدومون', test: (m) => m.kind === 'member' && live(m) },
  { id: 'servants', label: 'الخدام', test: (m) => m.kind === 'servant' && m.status !== 'moved' },
  { id: 'all', label: 'الكل', test: (m) => m.status !== 'moved' },
];

export default {
  parent: 'more',
  admin: true,
  title: 'بطاقات QR',

  render({ st, config }) {
    if (!st.loaded.members) return spinner();
    const f = FILTERS.find((x) => x.id === ui.f) || FILTERS[0];
    const people = st.members.filter((m) => m.qr && f.test(m)).sort(byName);
    return html`<div class="stack">
      <div class="stack no-print">
        ${chipRow(FILTERS.map((x) => ({ id: x.id, label: `${x.label} (${st.members.filter((m) => m.qr && x.test(m)).length})` })), f.id, 'filter')}
        <button type="button" class="btn primary block" data-act="print" ${people.length ? '' : 'disabled'}>${icon('printer', 20)} طباعة ${people.length} بطاقة / حفظ PDF</button>
        <p class="hint">تُطبع تسعة كروت في كل صفحة A4: اطبع ثم قصّ الكروت، أو شارك كارت كل شخص من ملفه ليصله على واتساب. اختر «طباعة الخلفيات» (Background graphics) إن ظهرت الكروت بيضاء. الكود لا يحتوي أي بيانات شخصية، فهو لا يفتح شيئاً بدون التطبيق.</p>
      </div>
      <div class="print-grid">${people.map((m) => html`<div class="qr-card">${raw(cardSvg(m, config))}</div>`)}</div>
    </div>`;
  },

  actions: {
    filter(ctx, el) {
      ui.f = el.dataset.v;
      ctx.rerender();
    },
    print: () => window.print(),
  },
};
