// Import people from a CSV file (administration only). Nothing is written until the preview is confirmed.
import { html, downloadBlob } from '../lib/util.js';
import { icon } from '../ui/kit.js';
import { parseCSV, csvBlob } from '../lib/csv.js';
import { parseImportRows, templateRows } from '../lib/import.js';
import { hasErrors } from '../lib/member-schema.js';
import { sectionTitle } from './common.js';

const imp = { fileName: '', result: null, error: '', withDups: false };
const reset = () => Object.assign(imp, { fileName: '', result: null, error: '', withDups: false });

/** UTF-8 first; Excel on Windows sometimes saves Arabic CSV as windows-1256, so fall back to that. */
async function readText(file) {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch (_) {
    return new TextDecoder('windows-1256').decode(buf);
  }
}

const reasons = (errors) => Object.values(errors).join('، ');

function introHtml() {
  return html`<section class="card pad stack">
      <b>١. جهّز الملف</b>
      <p class="muted small">في Excel احفظ الجدول بصيغة «CSV UTF-8». الصف الأول أسماء الأعمدة. العمود الوحيد الإجباري هو «الاسم»، والباقي اختياري: الموبايل، المنطقة، الكلية / المؤهل، الوظيفة، تاريخ الميلاد، سنة التخرج، أب الاعتراف، احتياجاته ومشاكله، ملاحظات، النوع (مخدوم أو خادم)، الحالة.</p>
      <button type="button" class="btn soft" data-act="template">${icon('download', 18)} تنزيل نموذج جاهز</button>
    </section>
    <section class="card pad stack">
      <b>٢. اختر الملف</b>
      <label class="btn primary">${icon('upload', 18)} اختيار ملف CSV<input type="file" accept=".csv,.txt,text/csv,text/plain" data-ch="file" hidden></label>
      ${imp.error ? html`<div class="banner bad">${icon('alert')}<div class="grow">${imp.error}</div></div>` : ''}
    </section>`;
}

function previewHtml() {
  const { items, ignored } = imp.result;
  const bad = items.filter((i) => hasErrors(i.errors));
  const dups = items.filter((i) => !hasErrors(i.errors) && i.dup);
  const ready = items.filter((i) => !hasErrors(i.errors) && !i.dup);
  const withWarnings = items.filter((i) => !hasErrors(i.errors) && i.warnings.length);
  const n = ready.length + (imp.withDups ? dups.length : 0);

  return html`
    <section class="card pad stack">
      <div class="between"><b>${imp.fileName}</b><button type="button" class="btn sm ghost" data-act="reset">ملف آخر</button></div>
      <div class="tiles">
        <div class="tile"><b>${ready.length}</b><span>جاهز للاستيراد</span></div>
        <div class="tile ${dups.length ? 'hot' : ''}"><b>${dups.length}</b><span>مكرر</span></div>
        <div class="tile ${bad.length ? 'hot' : ''}"><b>${bad.length}</b><span>به خطأ</span></div>
      </div>
      ${ignored.length ? html`<p class="hint">أعمدة لم أتعرّف عليها وسيتم تجاهلها: ${ignored.join('، ')}</p>` : ''}
    </section>

    ${bad.length
      ? html`<div>${sectionTitle('صفوف بها أخطاء (لن تُستورد)')}<div class="list card">${bad.slice(0, 10).map((i) => html`<div class="item"><div class="item-main"><div class="item-title">السطر ${i.line}${i.input.name ? ' · ' + i.input.name : ''}</div><div class="item-sub">${reasons(i.errors)}</div></div></div>`)}</div>${bad.length > 10 ? html`<p class="hint">وغيرها ${bad.length - 10} صفوف.</p>` : ''}</div>`
      : ''}

    ${dups.length
      ? html`<div>${sectionTitle('أشخاص مسجّلون من قبل أو مكررون')}<div class="list card">${dups.slice(0, 10).map((i) => html`<div class="item"><div class="item-main"><div class="item-title">${i.input.name}</div><div class="item-sub">السطر ${i.line} · ${i.dup}</div></div></div>`)}</div>
          ${dups.length > 10 ? html`<p class="hint">وغيرهم ${dups.length - 10}.</p>` : ''}
          <label class="check"><input type="checkbox" data-ch="dups" ${imp.withDups ? 'checked' : ''}> استيراد المكررين أيضاً (غير مفضّل)</label></div>`
      : ''}

    ${withWarnings.length
      ? html`<div class="banner warn">${icon('info')}<div class="grow">${withWarnings.length} صفوف بها بيانات غير مفهومة سيُترك الحقل فيها فارغاً، مثل: ${withWarnings[0].warnings[0]} (السطر ${withWarnings[0].line}).</div></div>`
      : ''}

    ${ready.length
      ? html`<div>${sectionTitle('عيّنة مما سيُستورد')}<div class="list card">${ready.slice(0, 5).map((i) => html`<div class="item"><div class="item-main"><div class="item-title">${i.input.name}</div><div class="item-sub">${[i.input.phone, i.input.area].filter(Boolean).join(' · ')}</div></div></div>`)}</div></div>`
      : ''}

    <button type="button" class="btn primary lg block" data-act="confirm" ${n ? '' : 'disabled'}>${icon('check', 20)} استيراد ${n} شخص</button>
    <p class="hint">يحصل كل شخص على كود QR خاص به تلقائياً، ويمكنك طباعة البطاقات بعد الاستيراد.</p>`;
}

export default {
  parent: 'members',
  admin: true,
  title: 'استيراد من ملف',

  enter: reset,

  render() {
    return html`<div class="stack">${imp.result ? previewHtml() : introHtml()}</div>`;
  },

  changes: {
    async file(ctx, el) {
      const f = el.files?.[0];
      el.value = '';
      if (!f) return;
      reset();
      if (f.size > 3_000_000) imp.error = 'الملف كبير جداً (أكثر من 3 ميجابايت).';
      else {
        try {
          const res = parseImportRows(parseCSV(await readText(f)), { members: ctx.st.members, today: ctx.st.today });
          if (res.ok) Object.assign(imp, { result: res, fileName: f.name });
          else imp.error = res.error;
        } catch (_) {
          imp.error = 'تعذّرت قراءة الملف. تأكد أنه بصيغة CSV.';
        }
      }
      ctx.rerender();
    },
    dups(ctx, el) {
      imp.withDups = el.checked;
      ctx.rerender();
    },
  },

  actions: {
    template: (ctx) => {
      downloadBlob('members-template.csv', csvBlob(templateRows()));
      ctx.toast('تم تنزيل النموذج', { kind: 'ok' });
    },
    reset(ctx) {
      reset();
      ctx.rerender();
    },
    confirm(ctx) {
      if (!imp.result) return;
      const rows = imp.result.items.filter((i) => !hasErrors(i.errors) && (!i.dup || imp.withDups)).map((i) => i.input);
      if (!rows.length) return;
      const res = ctx.store.actions.importMembers(rows);
      reset();
      ctx.toast(`تم استيراد ${res.created} شخص${res.skipped.length ? ` (تعذّر ${res.skipped.length})` : ''}`, { kind: 'ok' });
      ctx.nav('members');
    },
  },
};
