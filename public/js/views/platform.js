// The platform owner's home: every service with its state, and the buttons that matter in an emergency
// (open it, add its people, rename it and change its logo, pause it). Only the platform owner ever sees this screen.
import { html } from '../lib/util.js';
import { icon, avatar, spinner, emptyState } from '../ui/kit.js';
import { formatDateAr, formatTimeAr, isoFromMs } from '../lib/dates.js';
import { field, showErrors, clearOnEdit } from './common.js';
import { logoField, bindLogoField } from './logo-field.js';

const DEFAULT_PAUSE_NOTE = 'الخدمة تحت الإصلاح مؤقتاً، وسنعلمكم فور عودتها.';

const since = (ms) => (ms ? `منذ ${formatDateAr(isoFromMs(ms), { year: false })} الساعة ${formatTimeAr(ms)}` : '');

const serviceCard = (x) => html`<section class="card pad stack svc${x.paused ? ' paused' : ''}" data-service="${x.id}">
  <div class="between" style="gap:10px">
    <div class="cluster" style="flex-wrap:nowrap;gap:12px;min-width:0">
      ${avatar(x.name, 44)}
      <div style="min-width:0"><b>${x.name}</b><div class="muted small"><bdi dir="ltr">${x.id}</bdi></div></div>
    </div>
    ${x.paused ? html`<span class="badge warn">متوقفة مؤقتاً</span>` : html`<span class="badge ok">تعمل</span>`}
  </div>
  ${x.paused
    ? html`<div class="banner warn">${icon('clock')}<div class="grow"><b>موقوفة ${since(x.pausedAt)}</b>${x.pauseNote ? html`<div class="small">${x.pauseNote}</div>` : ''}<div class="small muted">أمينها وخدامها يرون شاشة «تحت الإصلاح»، وأنت وحدك تدخلها.</div></div></div>`
    : ''}
  <div class="cluster">
    <button type="button" class="btn primary sm" data-act="open" data-id="${x.id}">${icon('folder', 18)} فتح</button>
    <button type="button" class="btn soft sm" data-act="team" data-id="${x.id}">${icon('userPlus', 18)} الفريق</button>
    <button type="button" class="btn soft sm" data-act="edit" data-id="${x.id}">${icon('edit', 18)} الاسم والشعار</button>
    ${x.paused
      ? html`<button type="button" class="btn ok sm" data-act="resume" data-id="${x.id}">${icon('refresh', 18)} إعادة التشغيل</button>`
      : html`<button type="button" class="btn danger sm" data-act="pause" data-id="${x.id}">${icon('clock', 18)} إيقاف مؤقت</button>`}
  </div>
</section>`;

/** Opens a service (optionally straight on one of its screens). */
function enter(ctx, id, path = 'home') {
  const res = ctx.store.actions.openService(id);
  if (!res.ok) return ctx.toast(res.error || 'تعذّر فتح الخدمة', { kind: 'bad' });
  ctx.nav(path, { replace: true });
}

const serviceOf = (ctx, el) => ctx.st.services.find((x) => x.id === el.dataset.id);

function openCreate(ctx) {
  const { store } = ctx;
  const sheet = ctx.openSheet({
    title: 'خدمة جديدة',
    body: html`<form id="sf" class="stack" novalidate>
      ${field('اسم الخدمة', html`<input class="input" name="name" autocomplete="off" placeholder="مثال: خدمة الصف الخامس الابتدائي - بنات">`)}
      ${field('معرّف الخدمة (بالإنجليزية)', html`<input class="input" name="id" dir="ltr" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="primary-5-girls">`, { hint: 'حروف إنجليزية صغيرة وأرقام وشرطة (-) فقط. يُستخدم داخل قاعدة البيانات ولا يمكن تغييره بعد الإنشاء.' })}
      ${field('السطر الأول على كارت الحضور', html`<input class="input" name="cardTitle" autocomplete="off" placeholder="مثال: الصف الخامس الابتدائي">`)}
      ${field('السطر الثاني على الكارت', html`<input class="input" name="cardSubtitle" autocomplete="off" placeholder="مثال: بنات">`, { hint: 'لو تركت السطر الأول فارغاً يُكتب اسم الخدمة مكانه.' })}
      ${logoField(null)}
      <div class="card pad stack" style="box-shadow:none;background:var(--surface-2)">
        <b>أمين الخدمة (اختياري)</b>
        ${field('بريد الأمين (حساب Google)', html`<input class="input" name="adminEmail" type="email" dir="ltr" inputmode="email" autocomplete="off" placeholder="name@gmail.com">`, { hint: 'يدخل به الأمين ويضيف خدامه بنفسه. يمكنك إضافته لاحقاً أيضاً من داخل الخدمة.' })}
        ${field('اسم الأمين', html`<input class="input" name="adminName" autocomplete="off">`)}
      </div>
    </form>`,
    foot: html`<button type="button" class="btn ghost" data-close>إلغاء</button><button type="submit" form="sf" class="btn primary">إنشاء الخدمة</button>`,
  });
  const form = sheet.$('#sf');
  clearOnEdit(form);
  const logo = bindLogoField(form);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const res = store.actions.createService({
      id: String(fd.get('id') || '').trim(),
      name: fd.get('name'),
      cardTitle: fd.get('cardTitle') || '',
      cardSubtitle: fd.get('cardSubtitle') || '',
      adminEmail: fd.get('adminEmail') || '',
      adminName: fd.get('adminName') || '',
    });
    if (!res.ok) return showErrors(form, res.errors || { name: res.error });
    if (logo.change) store.actions.saveLogo(res.id, logo.change); // a second write: the service itself is already saved by now
    sheet.close();
    ctx.toast('تم إنشاء الخدمة', { kind: 'ok', ms: 9000, action: { label: 'فتحها', run: () => enter(ctx, res.id) } });
  });
}

function openEdit(ctx, svc) {
  if (!svc) return;
  const sheet = ctx.openSheet({
    title: 'اسم الخدمة وشعارها وكارت الحضور',
    body: html`<form id="sf" class="stack" novalidate>
      ${field('اسم الخدمة', html`<input class="input" name="name" autocomplete="off" value="${svc.name || ''}">`)}
      ${field('السطر الأول على كارت الحضور', html`<input class="input" name="cardTitle" autocomplete="off" value="${svc.cardTitle || ''}">`)}
      ${field('السطر الثاني على الكارت', html`<input class="input" name="cardSubtitle" autocomplete="off" value="${svc.cardSubtitle || ''}">`)}
      ${logoField(null)}
    </form>`,
    foot: html`<button type="button" class="btn ghost" data-close>إلغاء</button><button type="submit" form="sf" class="btn primary">حفظ</button>`,
  });
  const form = sheet.$('#sf');
  clearOnEdit(form);
  const logo = bindLogoField(form);
  ctx.store.actions.loadLogo(svc.id).then((url) => logo.setStored(url)); // the stored logo is read from the database a moment after the sheet opens
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const res = ctx.store.actions.saveServiceIdentity(svc.id, { name: fd.get('name'), cardTitle: fd.get('cardTitle'), cardSubtitle: fd.get('cardSubtitle') });
    if (!res.ok) return showErrors(form, res.errors || { name: res.error });
    const change = logo.change;
    if (change !== undefined) {
      const saved = ctx.store.actions.saveLogo(svc.id, change);
      if (!saved.ok) return ctx.toast(saved.error || 'تعذّر حفظ الشعار', { kind: 'bad' });
    }
    sheet.close();
    ctx.toast('تم الحفظ', { kind: 'ok' });
  });
}

function openPause(ctx, svc) {
  if (!svc) return;
  const sheet = ctx.openSheet({
    title: `إيقاف «${svc.name}» مؤقتاً`,
    body: html`<form id="pf" class="stack" novalidate>
      <div class="banner warn">${icon('alert')}<div class="grow">عند الإيقاف يرى الأمين والخدام شاشة «تحت الإصلاح» ولا يستطيعون رؤية أي بيانات أو تعديلها. أنت وحدك تدخل الخدمة وتعمل فيها. بياناتهم تبقى كما هي، وتعود لهم فور إعادة التشغيل.</div></div>
      ${field('رسالة تظهر لهم (اختيارية)', html`<textarea class="textarea" name="note" rows="3" maxlength="500" placeholder="${DEFAULT_PAUSE_NOTE}"></textarea>`)}
    </form>`,
    foot: html`<button type="button" class="btn ghost" data-close>إلغاء</button><button type="submit" form="pf" class="btn danger">إيقاف الخدمة الآن</button>`,
  });
  sheet.$('#pf').addEventListener('submit', (e) => {
    e.preventDefault();
    const res = ctx.store.actions.setServicePaused(svc.id, true, new FormData(e.target).get('note') || '');
    if (!res.ok) return ctx.toast(res.error, { kind: 'bad' });
    sheet.close();
    ctx.toast('تم إيقاف الخدمة مؤقتاً', { kind: 'ok' });
  });
}

export default {
  title: 'خدمات المنصة',

  render({ st }) {
    if (!st.loaded.services) {
      return st.servicesError
        ? html`<div class="banner bad">${icon('alert')}<div class="grow">تعذّر تحميل قائمة الخدمات (${st.servicesError}). تأكد أن بريدك مسجّل كمالك للمنصة كما في دليل التشغيل.</div></div>`
        : spinner();
    }
    const list = st.services.slice().sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));
    const paused = list.filter((x) => x.paused).length;
    return html`<div class="stack">
      <button type="button" class="btn primary block" data-act="new">${icon('plus', 20)} خدمة جديدة</button>
      <p class="hint">${list.length} خدمة${paused ? `، منها ${paused} متوقفة مؤقتاً` : ''}. بوصفك مالك المنصة تستطيع فتح أي خدمة وتعديل بياناتها، وإضافة إيميلات الأمناء والخدام، وإيقاف الخدمة مؤقتاً عند الحاجة. أخبر الأمناء بذلك.</p>
      ${list.length ? list.map(serviceCard) : emptyState('folder', 'لا توجد خدمات بعد', 'أنشئ أول خدمة بالزر أعلاه.')}
    </div>`;
  },

  actions: {
    new: (ctx) => openCreate(ctx),
    open: (ctx, el) => enter(ctx, el.dataset.id),
    team: (ctx, el) => enter(ctx, el.dataset.id, 'team'),
    edit: (ctx, el) => openEdit(ctx, serviceOf(ctx, el)),
    pause: (ctx, el) => openPause(ctx, serviceOf(ctx, el)),
    async resume(ctx, el) {
      const svc = serviceOf(ctx, el);
      if (!svc) return;
      const ok = await ctx.confirmDialog({ title: `إعادة تشغيل «${svc.name}»؟`, message: 'ستعود الخدمة لعملها، ويدخلها أمينها وخدامها كالمعتاد وبياناتهم كما تركوها.', confirmLabel: 'إعادة التشغيل' });
      if (!ok) return;
      const res = ctx.store.actions.setServicePaused(svc.id, false);
      ctx.toast(res.ok ? 'عادت الخدمة للعمل' : res.error, { kind: res.ok ? 'ok' : 'bad' });
    },
  },
};
