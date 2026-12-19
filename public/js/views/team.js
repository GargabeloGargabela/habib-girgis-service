// Team: who can sign in. The service head and the two assistants are admins; every other servant
// can take attendance, register newcomers and log follow-ups.
// Adding a team member here is the whole onboarding: the account is allowed in, a servant profile is created for
// them (so they appear in attendance and in the monthly dues), and the app link is ready to send.
import { html, copyText } from '../lib/util.js';
import { icon, avatar, spinner } from '../ui/kit.js';
import { ROLE } from '../lib/labels.js';
import { field, showErrors, clearOnEdit, emptyList } from './common.js';

const roleOptions = (current) => Object.entries(ROLE).map(([k, v]) => html`<option value="${k}" ${k === current ? 'selected' : ''}>${v}</option>`);

/** The address people open to use the app (no query string, so a demo flag never leaks into the shared link). */
export const appLink = () => location.origin + location.pathname.replace(/index\.html$/, '');

/** Shares the app link with sign-in instructions: the phone's share sheet when there is one, otherwise the clipboard. */
export async function shareApp(ctx, email = '') {
  const text = `${ctx.config.serviceName}\nافتح الرابط وسجّل الدخول بحساب Google${email ? ` (${email})` : ''}:\n${appLink()}`;
  if (navigator.share) {
    try {
      await navigator.share({ title: ctx.config.serviceName, text });
      return;
    } catch (e) {
      if (e?.name === 'AbortError') return; // the person closed the share sheet
    }
  }
  ctx.toast((await copyText(text)) ? 'تم نسخ الرسالة مع الرابط، الصقها في واتساب' : 'تعذّر النسخ', { kind: 'ok' });
}

const PROFILE_DONE = {
  created: 'تم إنشاء ملف الخادم',
  linked: 'تم ربط الحساب بملف الخادم الموجود بنفس الاسم',
  exists: 'ملف الخادم موجود بالفعل',
};

/** The servant profile that belongs to a team member's e-mail, if any. */
const profileOf = (st, email) => st.members.find((m) => m.kind === 'servant' && m.email === email) || null;

function openEditor(ctx, existing = null) {
  const { st, store } = ctx;
  const isMe = existing?.id === st.me.email;
  const profile = existing ? profileOf(st, existing.id) : null;
  const sheet = ctx.openSheet({
    title: existing ? 'تعديل عضو الفريق' : 'إضافة خادم للفريق',
    body: html`<form id="sf" class="stack" novalidate>
      ${field('البريد الإلكتروني (حساب Google)', html`<input class="input" name="email" type="email" dir="ltr" inputmode="email" autocomplete="off" value="${existing?.id || ''}" ${existing ? 'readonly' : ''} placeholder="name@gmail.com">`, { hint: existing ? '' : 'يجب أن يدخل الخادم بحساب Google بنفس هذا البريد بالضبط.' })}
      ${field('الاسم', html`<input class="input" name="name" autocomplete="off" value="${existing?.name || ''}">`)}
      ${existing ? '' : field('رقم الموبايل (اختياري)', html`<input class="input" name="phone" dir="ltr" inputmode="tel" autocomplete="off" placeholder="01012345678">`, { hint: 'يظهر على كارت الحضور الخاص به.' })}
      ${field('الصلاحية', html`<select class="select" name="role" ${isMe ? 'disabled' : ''}>${roleOptions(existing?.role || 'servant')}</select>`, { hint: 'الإدارة: تعدّل كل شيء وتدير الفريق والإعدادات والماليات. الخادم: حضور وافتقاد وإضافة مخدومين.' })}
      ${existing && !isMe ? html`<label class="check"><input type="checkbox" name="active" ${existing.active === false ? '' : 'checked'}> الحساب مفعّل (يمكنه الدخول)</label>` : ''}
      ${existing
        ? ''
        : html`<label class="check"><input type="checkbox" name="createServant" checked> إنشاء ملف خادم له (يظهر في الحضور وفي الشهريات)</label>`}
    </form>
    ${existing
      ? html`<div class="card pad stack" style="box-shadow:none;background:var(--surface-2)">
          <b>ملف الخادم</b>
          ${profile
            ? html`<p class="muted small">له ملف خادم، فيظهر في الحضور وفي الشهريات.</p><button type="button" class="btn soft" data-open-profile>${icon('idcard', 18)} فتح ملف الخادم</button>`
            : html`<p class="muted small">لا يوجد ملف خادم لهذا الحساب، فلن يظهر في كشف الحضور ولا في الشهريات.</p><button type="button" class="btn soft" data-make-profile>${icon('userPlus', 18)} إنشاء ملف خادم</button>`}
        </div>`
      : ''}`,
    foot: html`${existing && !isMe ? html`<button type="button" class="btn danger" data-del>${icon('trash', 18)} إزالة</button>` : ''}<button type="button" class="btn ghost" data-close>إلغاء</button><button type="submit" form="sf" class="btn primary">حفظ</button>`,
  });
  const form = sheet.$('#sf');
  clearOnEdit(form);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const email = String(fd.get('email') || '').trim().toLowerCase();
    const res = store.actions.saveStaff({
      email,
      name: fd.get('name'),
      role: isMe ? 'admin' : fd.get('role'),
      active: existing && !isMe ? fd.get('active') === 'on' : true,
      createServant: !existing && fd.get('createServant') === 'on',
      phone: fd.get('phone') || '',
    });
    if (!res.ok) {
      const errors = res.errors ? { name: res.errors.name, phone: res.errors.phone } : { email: res.error };
      return showErrors(form, Object.fromEntries(Object.entries(errors).filter(([, v]) => v)));
    }
    sheet.close();
    if (existing) return ctx.toast('تم الحفظ', { kind: 'ok' });
    const profileNote = { created: ' وأُنشئ ملف الخادم.', linked: ' وربطناه بملفه الموجود.', exists: ' (له ملف خادم بالفعل).', none: '.' }[res.profile] || '.';
    ctx.toast(`تمت إضافة الخادم${profileNote} أرسل له الرابط ليدخل.`, { kind: 'ok', ms: 9000, action: { label: 'إرسال الرابط', run: () => shareApp(ctx, email) } });
  });
  sheet.$('[data-open-profile]')?.addEventListener('click', () => {
    sheet.close();
    ctx.nav(`member/${encodeURIComponent(profile.id)}`);
  });
  sheet.$('[data-make-profile]')?.addEventListener('click', () => {
    const res = store.actions.createServantProfile(existing.id);
    if (!res.ok) return ctx.toast(res.error, { kind: 'bad', ms: 5000 });
    sheet.close();
    ctx.toast(PROFILE_DONE[res.profile] || 'تم', { kind: 'ok' });
  });
  sheet.$('[data-del]')?.addEventListener('click', async () => {
    const ok = await ctx.confirmDialog({
      title: `إزالة ${existing.name || existing.id}؟`,
      message: 'لن يستطيع الدخول للتطبيق بعد الآن. سجلّاته القديمة (حضور ومتابعات وملف الخادم) تبقى كما هي. للإيقاف المؤقت استخدم «الحساب مفعّل» بدل الإزالة.',
      confirmLabel: 'إزالة',
      danger: true,
    });
    if (!ok) return;
    const res = store.actions.removeStaff(existing.id);
    if (!res.ok) return ctx.toast(res.error, { kind: 'bad' });
    sheet.close();
    ctx.toast('تمت الإزالة');
  });
}

export default {
  parent: 'more',
  admin: true,
  title: 'الفريق والصلاحيات',

  render({ st }) {
    if (!st.loaded.staff) return spinner();
    const list = st.staff.slice().sort((a, b) => (a.role === 'admin' ? 0 : 1) - (b.role === 'admin' ? 0 : 1) || String(a.name || a.id).localeCompare(String(b.name || b.id), 'ar'));
    const admins = list.filter((s) => s.role === 'admin' && s.active !== false).length;
    const profiles = st.loaded.members ? new Set(st.members.filter((m) => m.kind === 'servant' && m.email).map((m) => m.email)) : null;
    const missing = profiles ? list.filter((s) => !profiles.has(s.id)).length : 0;
    return html`<div class="stack">
      <button type="button" class="btn primary block" data-act="add">${icon('userPlus', 20)} إضافة خادم</button>
      <p class="hint">${list.length} في الفريق، منهم ${admins} من الإدارة. أضف بريد Gmail لكل خادم ليتمكن من الدخول، وتأكد من وجود ثلاثة من الإدارة (الأمين والمساعدان).</p>

      <section class="card pad stack">
        <b>رابط التطبيق للخدام</b>
        <div class="linkbox" dir="ltr">${appLink()}</div>
        <div class="cluster">
          <button type="button" class="btn soft" data-act="copy-link">${icon('copy', 18)} نسخ الرابط</button>
          <button type="button" class="btn soft" data-act="share-link">${icon('share', 18)} مشاركة</button>
        </div>
        <p class="hint">بعد إضافة الخادم أرسل له هذا الرابط. يفتحه ويسجّل الدخول بحساب Google بنفس البريد الذي أضفته فيدخل مباشرة.</p>
      </section>

      ${missing
        ? html`<section class="card pad stack">
            <div class="banner warn">${icon('alert')}<div class="grow">${missing} من الفريق بدون ملف خادم، فلن يظهروا في كشف الحضور ولا في الشهريات حتى تُنشأ لهم ملفات.</div></div>
            <button type="button" class="btn soft block" data-act="make-all-profiles">${icon('userPlus', 18)} إنشاء ملفات الخدام الناقصة (${missing})</button>
          </section>`
        : ''}

      ${list.length
        ? html`<div class="list card">${list.map(
            (s) => html`<button type="button" class="item" data-act="edit" data-id="${s.id}" style="width:100%;text-align:start;border:0;background:none">
              ${avatar(s.name || s.id)}
              <div class="item-main"><div class="item-title">${s.name || s.id.split('@')[0]}${s.id === st.me.email ? ' (أنت)' : ''}</div><div class="item-sub"><bdi dir="ltr">${s.id}</bdi></div></div>
              <div class="item-trail">${profiles && !profiles.has(s.id) ? html`<span class="badge warn">بدون ملف خادم</span>` : ''}${s.active === false ? html`<span class="badge bad">موقوف</span>` : ''}<span class="badge ${s.role === 'admin' ? 'brand' : ''}">${ROLE[s.role] || ROLE.servant}</span></div>
            </button>`,
          )}</div>`
        : html`<div class="card">${emptyList('لا يوجد أحد بعد.')}</div>`}
    </div>`;
  },

  actions: {
    add: (ctx) => openEditor(ctx),
    edit(ctx, el) {
      const s = ctx.st.staff.find((x) => x.id === el.dataset.id);
      if (s) openEditor(ctx, s);
    },
    async 'copy-link'(ctx) {
      ctx.toast((await copyText(appLink())) ? 'تم نسخ الرابط' : 'تعذّر النسخ', { kind: 'ok' });
    },
    'share-link': (ctx) => shareApp(ctx),
    async 'make-all-profiles'(ctx) {
      const ok = await ctx.confirmDialog({
        title: 'إنشاء ملفات الخدام الناقصة؟',
        message: 'سيُنشأ ملف خادم لكل من في الفريق وليس له ملف (بنفس اسمه في الفريق)، أو يُربط بملف خادم موجود بنفس الاسم. يمكنك تعديل أي ملف بعد ذلك.',
        confirmLabel: 'إنشاء',
      });
      if (!ok) return;
      const res = ctx.store.actions.createMissingServantProfiles();
      if (!res.ok) return ctx.toast(res.error, { kind: 'bad' });
      const parts = [res.created ? `أُنشئ ${res.created} ملف` : '', res.linked ? `رُبط ${res.linked}` : '', res.skipped ? `تُرك ${res.skipped} بلا اسم (اكتب اسمه أولاً)` : ''].filter(Boolean);
      ctx.toast(parts.join('، ') || 'لا يوجد ما يلزم إنشاؤه', { kind: res.skipped ? '' : 'ok', ms: 6000 });
    },
  },
};
