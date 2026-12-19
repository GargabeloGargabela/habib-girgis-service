// System information: version, sync and offline status. Handy when something doesn't behave.
import { html, copyText } from '../lib/util.js';
import { icon } from '../ui/kit.js';
import { BUILD } from '../build.js';
import { roleLabel } from './common.js';
import { sectionTitle } from './common.js';
import { maintenanceActions, updateButtons } from '../ui/maintenance.js';

const sys = { quota: null, sw: '…' };
const mb = (n) => `${(n / 1048576).toFixed(n > 10485760 ? 0 : 1)} ميجابايت`;
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

async function probe() {
  try {
    const e = await navigator.storage?.estimate?.();
    sys.quota = e ? { usage: e.usage || 0, quota: e.quota || 0 } : null;
  } catch (_) {
    sys.quota = null;
  }
  try {
    if (!('serviceWorker' in navigator)) sys.sw = 'unsupported';
    else {
      const reg = await navigator.serviceWorker.getRegistration();
      sys.sw = !reg ? 'none' : reg.active ? 'active' : reg.installing ? 'installing' : 'waiting';
    }
  } catch (_) {
    sys.sw = 'none';
  }
}

const SW_LABEL = {
  active: 'يعمل (التطبيق يفتح بدون إنترنت)',
  installing: 'قيد التثبيت…',
  waiting: 'تحديث جاهز بانتظار إعادة التشغيل',
  none: 'غير مفعّل بعد (افتح التطبيق مرة أخرى وهو متصل)',
  unsupported: 'غير مدعوم في هذا المتصفح',
  '…': '…',
};

function facts({ st, config }) {
  return [
    ['الإصدار', BUILD.id + (BUILD.time ? ` · ${BUILD.time.slice(0, 10)}` : '')],
    ['الوضع', st.mode === 'demo' ? 'نسخة تجريبية (بيانات وهمية)' : 'متصل بقاعدة بيانات الخدمة'],
    ['الاتصال الآن', st.online ? 'متصل' : 'غير متصل'],
    ['بانتظار الإرسال', st.pending ? `${st.pending} عملية` : 'لا شيء'],
    ['الحفظ للعمل دون إنترنت', st.info?.persistence === 'memory' ? 'غير متاح (ذاكرة مؤقتة فقط)' : st.mode === 'demo' ? 'غير مطلوب في التجربة' : 'مفعّل'],
    ['تشغيل التطبيق دون إنترنت', SW_LABEL[sys.sw] || sys.sw],
    ['مثبّت كتطبيق', standalone() ? 'نعم' : 'لا (يعمل داخل المتصفح)'],
    ['المساحة المستخدمة', sys.quota ? `${mb(sys.quota.usage)} من ${mb(sys.quota.quota)}` : '—'],
    ['البيانات المحمّلة', `${st.members.length} شخص · ${st.meetings.length} لقاء · ${st.attendance.length} سجل حضور`],
    ['الحساب', `${st.me.email} (${roleLabel(st.me) || st.me.role})`],
    ['الخدمة', st.service?.id || config.serviceId],
    ['مكتبة Firebase', st.info?.sdkVersion || '—'],
  ];
}

export default {
  parent: 'more',
  title: 'معلومات النظام',

  enter(ctx) {
    probe().then(() => ctx.rerender());
  },

  render(ctx) {
    const { st } = ctx;
    const rows = facts(ctx);
    return html`<div class="stack">
      <section class="card pad"><dl class="kv">${rows.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl></section>
      <div>
        ${sectionTitle('صيانة')}
        <div class="card pad stack">
          ${updateButtons(st)}
          <button type="button" class="btn ghost block" data-act="copy-info">${icon('copy', 18)} نسخ هذه المعلومات (لإرسالها للدعم)</button>
          <a class="btn ghost block" href="reset.html">${icon('alert', 18)} صفحة الإصلاح (إذا لم يعد التطبيق يفتح)</a>
        </div>
      </div>
    </div>`;
  },

  actions: {
    ...maintenanceActions,

    async 'copy-info'(ctx) {
      const text = facts(ctx)
        .map(([k, v]) => `${k}: ${v}`)
        .join('\n');
      ctx.toast((await copyText(text)) ? 'تم النسخ' : 'تعذّر النسخ', { kind: 'ok' });
    },
  },
};
