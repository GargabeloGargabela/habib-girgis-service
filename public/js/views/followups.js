// The follow-up (pastoral visit) queue: who needs a call and why, with one-tap call / WhatsApp / log.
import { html } from '../lib/util.js';
import { icon, spinner, avatar } from '../ui/kit.js';
import { describeStreak } from '../lib/absence.js';
import { formatDateAr, relativeDayAr, diffDays } from '../lib/dates.js';
import { telLink, waLink } from '../lib/phone.js';
import { profileHref, reasonBadges, chipRow, emptyList, staffName } from './common.js';
import { openFollowUpSheet } from './sheets.js';

const ui = { tab: 'all' };

const TABS = [
  { id: 'all', label: 'الكل', test: () => true },
  { id: 'frequent', label: 'غياب متكرر', test: (r) => r.reasons.includes('frequent') },
  { id: 'due', label: 'متابعة مستحقة', test: (r) => r.reasons.includes('due') },
  { id: 'needsAction', label: 'تحتاج تدخل', test: (r) => r.reasons.includes('needsAction') },
  { id: 'mine', label: 'مسؤوليتي', test: (r, me) => r.member.assignedTo === me },
];

function subOf(r, st) {
  const m = r.member;
  const fu = m.fu || {};
  const parts = [];
  if (r.streak > 0) parts.push(describeStreak(r.streak));
  parts.push(r.lastPresent ? `آخر حضور ${formatDateAr(r.lastPresent, { year: false })}` : 'لا حضور في آخر اللقاءات');
  parts.push(fu.lastDate ? `آخر متابعة ${relativeDayAr(diffDays(fu.lastDate, st.today))}${fu.lastBy ? ' (' + fu.lastBy + ')' : ''}` : 'لم تتم متابعته بعد');
  if (fu.nextAt) parts.push(`المتابعة القادمة ${relativeDayAr(diffDays(fu.nextAt, st.today))}`);
  if (m.assignedTo) parts.push(`المسؤول: ${m.assignedTo === st.me.email ? 'أنت' : staffName(st, m.assignedTo)}`);
  return parts.join(' · ');
}

function rowHtml(r, st) {
  const m = r.member;
  return html`<div class="item" style="align-items:flex-start">
    <a href="${profileHref(m.id)}" aria-label="ملف ${m.name}">${avatar(m.name)}</a>
    <div class="item-main">
      <a class="item-title" href="${profileHref(m.id)}" style="color:inherit">${m.name}</a>
      <div class="item-sub wrap">${subOf(r, st)}</div>
      <div class="cluster" style="gap:6px;margin-top:6px">${reasonBadges(r.reasons)}</div>
      ${m.needs ? html`<div class="item-sub wrap" style="margin-top:6px;white-space:pre-wrap">${m.needs.length > 140 ? m.needs.slice(0, 140) + '…' : m.needs}</div>` : ''}
    </div>
    <div class="item-trail" style="flex-direction:column;align-items:stretch;gap:6px">
      ${m.phone ? html`<div class="cluster" style="gap:6px;flex-wrap:nowrap"><a class="btn sm soft" href="${telLink(m.phone)}" aria-label="اتصال بـ ${m.name}">${icon('phone', 18)}</a><a class="btn sm soft" href="${waLink(m.phone, '')}" target="_blank" rel="noopener" aria-label="واتساب ${m.name}">${icon('chat', 18)}</a></div>` : ''}
      <button type="button" class="btn sm primary" data-act="log" data-id="${m.id}">سجّل متابعة</button>
    </div>
  </div>`;
}

export default {
  title: 'الافتقاد',

  enter({ params }) {
    ui.tab = TABS.some((t) => t.id === params.tab) ? params.tab : 'all';
  },

  render({ st, store }) {
    if (!st.loaded.members || !st.loaded.meetings) return spinner();
    const queue = store.queues();
    const me = st.me.email;
    const counts = Object.fromEntries(TABS.map((t) => [t.id, queue.filter((r) => t.test(r, me)).length]));
    const tab = TABS.find((t) => t.id === ui.tab) || TABS[0];
    const rows = queue.filter((r) => tab.test(r, me));
    return html`<div class="stack">
      ${chipRow(TABS.map((t) => ({ id: t.id, label: `${t.label} (${counts[t.id]})` })), tab.id, 'tab')}
      ${rows.length
        ? html`<div class="list card">${rows.map((r) => rowHtml(r, st))}</div>`
        : html`<div class="card">${emptyList(ui.tab === 'mine' ? 'لا توجد حالات مسندة إليك تحتاج افتقاداً.' : 'لا توجد حالات في هذه القائمة الآن. بارك الله في خدمتكم.')}</div>`}
      <p class="hint">تظهر هنا حالات الغياب المتكرر (بعد ${st.settings.absenceThreshold} غيابات متتالية)، ومن غاب عن آخر لقاء ولم يُتصل به، ومن حان موعد متابعته، ومن سُجّل أنه يحتاج تدخلاً.</p>
    </div>`;
  },

  actions: {
    tab(ctx, el) {
      ui.tab = el.dataset.v;
      ctx.rerender();
    },
    log(ctx, el) {
      const m = ctx.st.byId.get(el.dataset.id);
      if (m) openFollowUpSheet(ctx, m, {});
    },
  },
};
