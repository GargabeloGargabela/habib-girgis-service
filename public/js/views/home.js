// Home: today's meeting, what needs attention, birthdays.
import { html } from '../lib/util.js';
import { icon, spinner } from '../ui/kit.js';
import { meetingSummary } from '../lib/absence.js';
import { birthdaysWithin, relativeDayAr, diffDays } from '../lib/dates.js';
import { meetingLabel, firstName, personRow, sectionTitle, reasonBadges, emptyList, roleLabel } from './common.js';
import { openQuickAdd } from './sheets.js';
import { formatMonthAr, monthOf, monthStatement } from '../lib/finance.js';
import { money } from './finance-common.js';

/** A small balance card for administrators (finance is invisible to everybody else). */
function financeCard({ st, store, can }) {
  if (!can.finance || st.financeError || !(st.loaded.ledger && st.loaded.plans && st.loaded.config)) return '';
  if (!st.financeConfig) return html`<a class="card pad between fin-card" href="#/finance"><span><b>جهّز الماليات</b><div class="muted small">المبلغ الشهري وشهر البداية والرصيد الافتتاحي</div></span><span class="muted" style="display:inline-flex">${icon('chevron', 20)}</span></a>`;
  const fin = store.finance();
  const month = monthOf(st.today);
  const c = monthStatement({ month, servants: fin.servants, plans: fin.plans, config: fin.config, payments: fin.payments }).counts;
  const expected = c.unpaid + c.partial + c.paid + c.over;
  return html`<a class="card pad between fin-card" href="#/finance"><span><div class="muted small">رصيد الخدمة</div><b class="big">${money(fin.totals.balance, { tone: true, cur: true })}</b></span><span class="small" style="text-align:end"><div class="muted">شهرية ${formatMonthAr(month, { year: false })}</div><b>دفع ${c.paid + c.over} من ${expected}</b></span></a>`;
}

export default {
  title: ({ st, config }) => st.service?.name || config.serviceName,

  render({ st, store, can }) {
    if (!st.loaded.members || !st.loaded.meetings) return spinner();
    const people = st.members;
    const meeting = store.actions.currentMeeting();
    const queue = store.queues();
    const frequent = queue.filter((r) => r.reasons.includes('frequent')).length;
    const activeMembers = people.filter((m) => m.kind === 'member' && ['active', 'irregular'].includes(m.status)).length;
    const birthdays = birthdaysWithin(people.filter((m) => m.status !== 'moved'), st.today, 7);

    const hello = html`<div class="between"><div><h2>أهلاً ${firstName(st.me.name)}</h2><span class="muted small">${st.me.email}</span></div><span class="badge brand">${roleLabel(st.me)}</span></div>`;

    if (!people.length) {
      return html`<div class="stack">${hello}
        <div class="card pad stack">
          ${icon('users', 36)}<h2>ابدأ بإضافة المخدومين</h2>
          <p class="muted">أضف المخدومين واحداً واحداً، أو استورد قائمتك دفعة واحدة من ملف Excel (CSV).</p>
          <div class="cluster"><a class="btn primary" href="#/members/new">${icon('plus', 18)} إضافة مخدوم</a>${can.admin ? html`<a class="btn soft" href="#/members/import">${icon('upload', 18)} استيراد من ملف</a>` : ''}</div>
        </div></div>`;
    }

    let meetingCard;
    if (meeting) {
      const sum = meetingSummary(meeting, people, st.attIndex);
      const pct = sum.expected ? Math.min(100, Math.round((sum.present / sum.expected) * 100)) : 0;
      const isToday = meeting.date === st.today;
      meetingCard = html`<section class="card accent pad stack">
        <div class="between"><div><div class="muted small">${isToday ? 'لقاء اليوم' : 'آخر لقاء'}</div><h2>${meetingLabel(meeting, st.today)}</h2></div>${meeting.status === 'closed' ? html`<span class="badge ok">منتهي</span>` : ''}</div>
        <div class="between"><span><b style="font-size:2rem;line-height:1">${sum.present}</b> <span class="muted">حاضر من ${sum.expected} متوقع</span></span><span class="muted small">${sum.servants} خادم</span></div>
        <div class="progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
        <div class="cluster"><a class="btn primary" href="#/attendance?scan=1">${icon('scan', 20)} مسح QR</a><a class="btn soft" href="#/attendance">تسجيل يدوي</a></div>
      </section>`;
    } else {
      meetingCard = html`<section class="card pad stack">
        <h2>لا يوجد لقاء اليوم</h2>
        ${can.manageMeetings
          ? html`<p class="muted">افتح لقاء اليوم ليبدأ تسجيل الحضور.</p><div class="cluster"><button type="button" class="btn primary" data-act="open-today">${icon('calendar', 18)} فتح لقاء اليوم</button><a class="btn ghost" href="#/meetings">جدولة لقاءات</a></div>`
          : html`<p class="muted">اطلب من الإدارة فتح لقاء اليوم.</p>`}
      </section>`;
    }

    return html`<div class="stack">
      ${hello}
      ${meetingCard}
      ${financeCard({ st, store, can })}
      <div class="tiles">
        <a class="tile ${frequent ? 'hot' : ''}" href="#/followups?tab=frequent"><b>${frequent}</b><span>غياب متكرر</span></a>
        <a class="tile" href="#/followups"><b>${queue.length}</b><span>يحتاجون افتقاداً</span></a>
        <a class="tile" href="#/members"><b>${activeMembers}</b><span>مخدوم نشط</span></a>
      </div>

      <div>
        ${sectionTitle('يحتاجون افتقاداً', queue.length > 3 ? html`<a href="#/followups">عرض الكل (${queue.length})</a>` : '')}
        ${queue.length
          ? html`<div class="list card">${queue.slice(0, 3).map((r) =>
              personRow(r.member, { sub: r.member.fu?.lastDate ? `آخر متابعة ${relativeDayAr(-diffDays(st.today, r.member.fu.lastDate))}` : 'لم تتم متابعته بعد', trail: reasonBadges(r.reasons.slice(0, 1)) }),
            )}</div>`
          : html`<div class="card">${emptyList('لا توجد حالات تحتاج افتقاداً الآن، بارك الله في خدمتكم.')}</div>`}
      </div>

      <div>
        ${sectionTitle('أعياد ميلاد هذا الأسبوع')}
        ${birthdays.length
          ? html`<div class="list card">${birthdays.slice(0, 6).map((b) =>
              personRow(b.person, { sub: b.turning ? `يكمل ${b.turning} سنة` : '', trail: html`<span class="badge accent">${icon('cake', 14)} ${relativeDayAr(b.days)}</span>` }),
            )}</div>`
          : html`<div class="card">${emptyList('لا توجد أعياد ميلاد خلال الأسبوع القادم.')}</div>`}
      </div>

      <button type="button" class="btn ghost block" data-act="quick-add">${icon('userPlus', 20)} إضافة شخص جديد</button>
    </div>`;
  },

  actions: {
    'open-today': ({ store, toast, st }) => {
      const res = store.actions.createMeeting({ date: st.today });
      toast(res.ok ? (res.existed ? 'لقاء اليوم موجود بالفعل' : 'تم فتح لقاء اليوم') : res.error, { kind: res.ok ? 'ok' : 'bad' });
    },
    'quick-add': (ctx) => openQuickAdd(ctx, { meetingId: ctx.store.actions.currentMeeting()?.date === ctx.st.today ? ctx.store.actions.currentMeeting().id : null }),
  },
};
