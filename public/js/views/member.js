// A person's profile: contact, needs, attendance, follow-up history. All servants see all of it.
import { html, raw } from '../lib/util.js';
import { icon, spinner, emptyState, avatar, statusBadge, kindBadge, phoneHtml } from '../ui/kit.js';
import { formatPhone, telLink, waLink } from '../lib/phone.js';
import { formatDateAr, ageFrom, diffDays, relativeDayAr } from '../lib/dates.js';
import { countedMeetings, attKey, joinedISO, describeStreak } from '../lib/absence.js';
import { STATUS, FU_TYPES, FU_OUTCOMES } from '../lib/labels.js';
import { cardSvg, saveCard, shareCard } from '../ui/qr.js';
import { staffName, sectionTitle, emptyList } from './common.js';
import { openFollowUpSheet } from './sheets.js';
import { startTransfer } from './transfer.js';
import { whyNotMovable } from '../lib/transfer.js';

let hist = { id: null, loading: false, data: null, error: null };

function load(ctx) {
  const id = ctx.args[0];
  hist = { id, loading: true, data: null, error: null };
  ctx.store.actions.loadHistory(id).then(
    (data) => {
      if (hist.id !== id) return;
      hist = { id, loading: false, data, error: null };
      ctx.rerender();
    },
    (error) => {
      if (hist.id !== id) return;
      hist = { id, loading: false, data: null, error };
      ctx.rerender();
    },
  );
}

const personOf = ({ st, args }) => st.byId.get(args[0]);

function dotsFor(st, p) {
  const joined = joinedISO(p);
  const list = countedMeetings(st.meetings, st.today)
    .filter((m) => (p.kind === 'servant' || m.audience !== 'servants') && (!joined || m.date >= joined))
    .slice(0, 8);
  if (!list.length) return '';
  return html`<div class="dots" aria-label="آخر اللقاءات">${list.map((m) => {
    const rec = st.attIndex.get(attKey(m.id, p.id));
    const cls = rec?.state === 'present' ? 'p' : rec?.state === 'excused' ? 'e' : 'a';
    const label = rec?.state === 'present' ? 'حاضر' : rec?.state === 'excused' ? 'معتذر' : 'غائب';
    return html`<i class="${cls}" title="${formatDateAr(m.date)} · ${label}"></i>`;
  })}</div>`;
}

function historyHtml(ctx) {
  if (hist.loading) return spinner();
  if (hist.error) {
    return html`<div class="card pad stack"><p class="muted">تعذّر تحميل السجل${ctx.st.online ? '' : ' (لا يوجد اتصال بالإنترنت)'}.</p><button type="button" class="btn soft" data-act="reload-history">إعادة المحاولة</button></div>`;
  }
  const fus = hist.data?.followups || [];
  if (!fus.length) return html`<div class="card">${emptyList('لا توجد متابعات مسجّلة بعد.')}</div>`;
  return html`<div class="card pad"><ul class="timeline">${fus.map(
    (f) => html`<li>
      <div class="between"><b>${FU_TYPES[f.type] || f.type} · ${FU_OUTCOMES[f.outcome] || f.outcome}</b><span class="muted small">${formatDateAr(f.date)}</span></div>
      ${f.summary ? html`<p style="margin:4px 0;white-space:pre-wrap">${f.summary}</p>` : ''}
      <div class="muted small">بواسطة ${f.byName || f.by || ''}${f.nextAt ? html` · المتابعة القادمة ${formatDateAr(f.nextAt)}` : ''}</div>
    </li>`,
  )}</ul></div>`;
}

export default {
  parent: 'members',
  title: (ctx) => personOf(ctx)?.name || 'الملف',

  enter(ctx) {
    load(ctx);
  },

  render(ctx) {
    const { st, can } = ctx;
    if (!st.loaded.members) return spinner();
    const m = personOf(ctx);
    if (!m) return emptyState('users', 'لم يتم العثور على هذا الشخص', 'ربما حُذف، أو لم تكتمل المزامنة بعد.');

    const streak = ctx.store.streaks().get(m.id);
    const fu = m.fu || {};
    const rows = [
      ['الموبايل', m.phone ? phoneHtml(formatPhone(m.phone)) : ''],
      ['المنطقة', m.area],
      ['الكلية / المؤهل', m.college],
      ['الوظيفة', m.job],
      ['تاريخ الميلاد', m.birthDate ? `${formatDateAr(m.birthDate)} (${ageFrom(m.birthDate, st.today)} سنة)` : ''],
      ['سنة التخرج', m.gradYear],
      ['أب الاعتراف', m.confessor],
      ['الخادم المسؤول', m.assignedTo ? staffName(st, m.assignedTo) + (m.assignedTo === st.me.email ? ' (أنت)' : '') : ''],
      ['الخدمة', m.duty],
      ['حساب الدخول', m.kind === 'servant' && m.email ? phoneHtml(m.email) : ''],
    ].filter(([, v]) => v);

    const attended = hist.data?.attendance.filter((a) => a.state === 'present').length;

    return html`<div class="stack">
      <section class="card pad stack">
        <div class="cluster" style="flex-wrap:nowrap;gap:14px">
          ${avatar(m.name, 64)}
          <div class="grow"><h2 style="margin:0">${m.name}</h2><div class="cluster" style="gap:6px;margin-top:6px">${statusBadge(m.status || 'active')}${kindBadge(m.kind)}</div></div>
        </div>
        <div class="cluster">
          ${m.phone ? html`<a class="btn soft" href="${telLink(m.phone)}">${icon('phone', 18)} اتصال</a><a class="btn soft" href="${waLink(m.phone, '')}" target="_blank" rel="noopener">${icon('chat', 18)} واتساب</a>` : ''}
          <button type="button" class="btn primary" data-act="log">${icon('heart', 18)} تسجيل متابعة</button>
          <button type="button" class="btn ghost" data-act="show-qr">${icon('qr', 18)} كود الحضور</button>
        </div>
      </section>

      ${fu.needsAction ? html`<div class="banner bad">${icon('alert')}<div class="grow"><b>يحتاج تدخلاً.</b> آخر متابعة بتاريخ ${formatDateAr(fu.lastDate)} بواسطة ${fu.lastBy || ''}.</div></div>` : ''}
      ${fu.nextAt ? html`<div class="banner ${fu.nextAt <= st.today ? 'warn' : ''}">${icon('calendar')}<div class="grow">المتابعة القادمة: ${formatDateAr(fu.nextAt)} (${relativeDayAr(diffDays(fu.nextAt, st.today))})</div></div>` : ''}

      <section class="card pad stack">
        <div class="between"><b>الحضور</b>${attended != null ? html`<span class="muted small">${attended} حضور مسجّل</span>` : ''}</div>
        ${dotsFor(st, m)}
        <div class="small muted">${streak?.streak ? describeStreak(streak.streak) + ' · ' : ''}${streak?.lastPresent ? 'آخر حضور ' + formatDateAr(streak.lastPresent) : 'لا يوجد حضور مسجّل بعد'}</div>
      </section>

      ${m.needs ? html`<section class="card pad stack"><b>احتياجاته ومشاكله</b><p style="margin:0;white-space:pre-wrap">${m.needs}</p></section>` : ''}
      ${m.notes ? html`<section class="card pad stack"><b>ملاحظات</b><p style="margin:0;white-space:pre-wrap">${m.notes}</p></section>` : ''}

      ${rows.length ? html`<section class="card pad"><dl class="kv">${rows.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl></section>` : ''}

      <div>${sectionTitle('سجل المتابعة')}${historyHtml(ctx)}</div>

      ${can.editMember
        ? html`<section class="card pad stack">
            <b>إدارة</b>
            <div class="field"><label for="statusSel">الحالة</label>
              <select id="statusSel" class="select" data-ch="status">${Object.entries(STATUS).map(([k, v]) => html`<option value="${k}" ${k === (m.status || 'active') ? 'selected' : ''}>${v}</option>`)}</select></div>
            <div class="cluster">
              <a class="btn soft" href="#/member/${encodeURIComponent(m.id)}/edit">${icon('edit', 18)} تعديل البيانات</a>
              <button type="button" class="btn ghost" data-act="regen-qr">${icon('refresh', 18)} كود جديد</button>
              ${can.owner && !whyNotMovable(m) ? html`<button type="button" class="btn soft" data-act="transfer">${icon('arrowOut', 18)} نقل لخدمة أخرى</button>` : ''}
              ${can.deleteMember ? html`<button type="button" class="btn danger" data-act="delete">${icon('trash', 18)} حذف</button>` : ''}
            </div>
          </section>`
        : ''}
    </div>`;
  },

  changes: {
    status(ctx, el) {
      const m = personOf(ctx);
      if (!m) return;
      ctx.store.actions.setMemberStatus(m.id, el.value);
      ctx.toast(`تم تغيير الحالة إلى «${STATUS[el.value]}»`, { kind: 'ok' });
    },
  },

  actions: {
    transfer(ctx) {
      const m = personOf(ctx);
      if (m) startTransfer(ctx, [m.id]);
    },

    'reload-history': (ctx) => {
      load(ctx);
      ctx.rerender();
    },

    log(ctx) {
      const m = personOf(ctx);
      if (!m) return;
      openFollowUpSheet(ctx, m, {
        onSaved(doc) {
          if (hist.data) hist.data.followups.unshift(doc);
          else load(ctx);
          ctx.rerender();
        },
      });
    },

    'show-qr'(ctx) {
      const m = personOf(ctx);
      if (!m) return;
      const sheet = ctx.openSheet({
        title: 'كارت الحضور',
        body: html`<div class="stack" style="align-items:center;text-align:center">
          <div class="qr-preview">${raw(cardSvg(m, ctx.config))}</div>
          <p class="hint">يمسح الخادم هذا الكود عند الدخول لتسجيل الحضور. أرسل الكارت للشخص ليحفظه في هاتفه أو اطبعه له.</p>
        </div>`,
        foot: html`<button type="button" class="btn ghost" data-close>إغلاق</button><button type="button" class="btn soft" data-save>${icon('download', 18)} حفظ الصورة</button><button type="button" class="btn primary" data-share>${icon('share', 18)} مشاركة</button>`,
      });
      sheet.$('[data-save]').addEventListener('click', async () => {
        try {
          await saveCard(m, ctx.config);
          ctx.toast('تم حفظ الكارت في الجهاز', { kind: 'ok' });
        } catch (_) {
          ctx.toast('تعذّر إنشاء الكارت', { kind: 'bad' });
        }
      });
      sheet.$('[data-share]').addEventListener('click', async () => {
        try {
          const r = await shareCard(m, ctx.config);
          if (r === 'downloaded') ctx.toast('تم حفظ الكارت في الجهاز', { kind: 'ok' });
        } catch (_) {
          ctx.toast('تعذّر إنشاء الكارت', { kind: 'bad' });
        }
      });
    },

    async 'regen-qr'(ctx) {
      const m = personOf(ctx);
      if (!m) return;
      const ok = await ctx.confirmDialog({
        title: 'إنشاء كود جديد؟',
        message: 'سيتوقف الكود القديم عن العمل، وعليك إعطاء المخدوم بطاقته الجديدة. استخدم هذا إذا ضاع الكود أو وصل لشخص غير مقصود.',
        confirmLabel: 'إنشاء كود جديد',
      });
      if (!ok) return;
      ctx.store.actions.regenerateQr(m.id);
      ctx.toast('تم إنشاء كود جديد', { kind: 'ok' });
    },

    async delete(ctx) {
      const m = personOf(ctx);
      if (!m) return;
      const ok = await ctx.confirmDialog({
        title: `حذف ${m.name}؟`,
        message: 'سيُحذف ملفه نهائياً. إن كان قد انقطع أو انتقل لخدمة أخرى فالأفضل تغيير حالته بدل الحذف للحفاظ على السجل.',
        confirmLabel: 'حذف نهائياً',
        danger: true,
      });
      if (!ok) return;
      ctx.store.actions.deleteMember(m.id);
      ctx.toast('تم الحذف');
      ctx.nav('members', { replace: true });
    },
  },
};
