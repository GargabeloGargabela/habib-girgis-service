// Full-screen states shown instead of the app: splash, sign-in, access denied, errors, first-time setup.
import { html } from '../lib/util.js';
import { icon, spinner } from '../ui/kit.js';
import { DEFAULT_LOGO } from '../lib/identity.js';

// Leads to the rescue page, which clears the stored app files (needed when an old copy of the app is stuck).
const repairLink = html`<a class="btn ghost sm" href="reset.html">${icon('refresh', 16)} مشكلة مستمرة؟ تحديث التطبيق ومسح الكاش</a>`;

// The heading of every full-screen state. Where no single service is open (sign-in, choosing a service) it shows the name of the
// platform and the app's own logo; the "under repair" screen belongs to one service and shows that service's name and logo.
const page = (config, body, { ofService = false } = {}) => html`<div class="full">
  <img class="logo" src="${ofService ? config.logo || DEFAULT_LOGO : DEFAULT_LOGO}" alt="" width="96" height="96">
  <div><h1>${ofService ? config.serviceName : config.platformName || config.serviceName}</h1><p class="muted small">نظام الحضور والافتقاد</p></div>
  ${body}
</div>`;

const DENIED = {
  'not-listed': {
    title: 'هذا الحساب غير مضاف',
    text: 'لم تتم إضافة بريدك إلى قائمة الخدام. أرسل البريد التالي لأمين الخدمة ليضيفك، ثم أعد المحاولة.',
  },
  disabled: { title: 'تم إيقاف هذا الحساب', text: 'أوقفت الإدارة وصول هذا الحساب. تواصل مع أمين الخدمة.' },
  revoked: { title: 'تم سحب الصلاحية', text: 'لم يعد لهذا الحساب صلاحية الوصول إلى بيانات الخدمة.' },
};

export const gateViews = {
  boot: { render: ({ config }) => page(config, spinner()) },

  checking: {
    render: ({ config, st }) =>
      page(
        config,
        html`${spinner()}<p class="muted">جارٍ التحقق من الصلاحيات...</p>
        ${st.checkingSlow
          ? html`<div class="banner warn">${icon('wifiOff')}<div class="grow">التحقق يستغرق وقتاً أطول من المعتاد. تأكد من الاتصال بالإنترنت (مطلوب عند أول دخول على هذا الجهاز).</div></div>
            <div class="cluster"><button type="button" class="btn ghost" data-act="retry">إعادة المحاولة</button><button type="button" class="btn ghost" data-act="sign-out">تسجيل الخروج</button></div>
            ${repairLink}`
          : ''}`,
      ),
  },

  'signed-out': {
    render: ({ config, st }) =>
      page(
        config,
        html`<div class="card pad stack">
          <p>سجّل الدخول بحساب Google الذي أضافه أمين الخدمة.</p>
          ${st?.authError ? html`<div class="banner bad">${icon('alert')}<div class="grow">تعذّر تسجيل الدخول (${st.authError.code || st.authError.message}).</div></div>` : ''}
          ${st && !st.online ? html`<div class="banner warn">${icon('wifiOff')}<div class="grow">أنت غير متصل. تسجيل الدخول يحتاج إنترنت أول مرة فقط.</div></div>` : ''}
          <button type="button" class="google-btn" data-act="sign-in"><b style="font-size:1.2rem">G</b> تسجيل الدخول بحساب Google</button>
          <p class="hint">للخدام المصرّح لهم فقط.</p>
        </div>`,
      ),
  },

  // A person who belongs to several services picks one.
  choose: {
    render: ({ config, st }) =>
      page(
        config,
        html`<div class="card pad stack">
          <h2>اختر الخدمة</h2>
          <p class="muted">حسابك مضاف في أكثر من خدمة.</p>
          <div class="stack tight">
            ${st.choices.length
              ? st.choices.map((c) => html`<button type="button" class="btn soft block" data-act="choose" data-id="${c.id}">${c.name}${c.paused ? ' (تحت الإصلاح)' : ''}</button>`)
              : spinner()}
          </div>
          <button type="button" class="btn ghost" data-act="sign-out">تسجيل الخروج</button>
        </div>`,
      ),
    actions: {
      choose(ctx, el) {
        ctx.store.actions.openService(el.dataset.id);
      },
    },
  },

  // The owner has paused this service: its people see this instead of the data, and the app comes back by itself on a resume.
  paused: {
    render: ({ config, st }) =>
      page(
        config,
        html`<div class="card pad stack">
          <div>${icon('settings', 40)}</div>
          <h2>الخدمة تحت الإصلاح</h2>
          <p>${st.service?.pauseNote || 'الخدمة متوقفة مؤقتاً لإجراء صيانة على البيانات. سنعلمكم فور عودتها.'}</p>
          <p class="muted small">لا حاجة لأي إجراء منك، وستعمل الخدمة تلقائياً بمجرد عودتها. بياناتك محفوظة كما هي.</p>
          <div class="cluster" style="justify-content:center">
            ${st.memberships.length > 1 ? html`<button type="button" class="btn soft" data-act="leave-service">خدمة أخرى</button>` : ''}
            <button type="button" class="btn ghost" data-act="retry">تحديث</button>
            <button type="button" class="btn ghost" data-act="sign-out">تسجيل الخروج</button>
          </div>
        </div>`,
        { ofService: true },
      ),
  },

  denied: {
    render: ({ config, st }) => {
      const d = DENIED[st.deniedReason] || DENIED['not-listed'];
      return page(
        config,
        html`<div class="card pad stack">
          <div>${icon('shield', 40)}</div>
          <h2>${d.title}</h2>
          <p class="muted">${d.text}</p>
          <div class="card pad" style="background:var(--surface-2);box-shadow:none"><bdi dir="ltr" style="font-weight:700;word-break:break-all">${st.user?.email}</bdi></div>
          <div class="cluster" style="justify-content:center">
            <button type="button" class="btn soft" data-act="copy-email" data-value="${st.user?.email}">${icon('copy', 18)} نسخ البريد</button>
            <button type="button" class="btn ghost" data-act="retry">إعادة المحاولة</button>
            <button type="button" class="btn ghost" data-act="sign-out">تبديل الحساب</button>
          </div>
        </div>`,
      );
    },
  },

  error: {
    render: ({ config, err }) =>
      page(
        config,
        html`<div class="card pad stack">
          <div>${icon('alert', 40)}</div><h2>حدث خطأ غير متوقع</h2>
          <p class="muted small" dir="ltr">${err?.code || err?.message || ''}</p>
          <div class="cluster" style="justify-content:center"><button type="button" class="btn primary" data-act="retry">إعادة المحاولة</button><button type="button" class="btn ghost" data-act="reload">إعادة تحميل التطبيق</button></div>
          ${repairLink}
        </div>`,
      ),
  },

  'sdk-error': {
    render: ({ config }) =>
      page(
        config,
        html`<div class="card pad stack">
          <div>${icon('wifiOff', 40)}</div><h2>تعذّر تشغيل التطبيق</h2>
          <p class="muted">لم يتم تحميل مكتبات Firebase. اتصل بالإنترنت مرة واحدة على الأقل ثم أعد المحاولة.</p>
          <button type="button" class="btn primary" data-act="reload">إعادة المحاولة</button>
          ${repairLink}
        </div>`,
      ),
  },

  setup: {
    render: ({ config }) =>
      page(
        config,
        html`<div class="card pad stack">
          <div>${icon('settings', 40)}</div><h2>التطبيق يحتاج إعداداً أولياً</h2>
          <p class="muted">لم تُضبط بيانات Firebase بعد. افتح الملف <bdi dir="ltr">public/js/config.js</bdi> والصق بيانات مشروعك كما في دليل التشغيل.</p>
          <a class="btn primary" href="?demo">جرّب النسخة التجريبية</a>
          <p class="hint">النسخة التجريبية ببيانات وهمية ولا تحفظ شيئاً.</p>
        </div>`,
      ),
  },
};
