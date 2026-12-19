// Bottom sheets of the finance screens (administrators only): record a payment / donation / expense, look at, edit or
// delete an operation, one servant's account, one servant's own arrangement, and the settings forms.
import { html, downloadBlob } from '../lib/util.js';
import { icon, avatar } from '../ui/kit.js';
import { csvBlob } from '../lib/csv.js';
import { formatDateAr, formatTimeAr, isoFromMs, isValidISO } from '../lib/dates.js';
import { dailyRows, duesMonths, duesRows, exportName, ledgerRows, monthlyRows } from '../lib/finance-export.js';
import { EXPENSE_CATEGORIES, DONOR_TYPES, PAY_STATUS, STATUS } from '../lib/labels.js';
import {
  addMonths,
  allocatePayment,
  defaultAmountFor,
  describeEntry,
  describePlan,
  dueFor,
  entryKind,
  entryLabel,
  formatMonthAr,
  fromCents,
  isMonthKey,
  monthOf,
  monthRange,
  parseAmount,
  servantAccount,
  signOf,
  suggestMonth,
  toCents,
} from '../lib/finance.js';
import { field, showErrors, staffName, clearOnEdit } from './common.js';
import { PAY_TONE, money, monthChoices, monthOptions, picks, servantOptions } from './finance-common.js';

const CATEGORY_ICONS = { gifts: 'gift', drinks: 'cup', food: 'food', bookings: 'ticket', other: 'tag' };
const amountInput = (value = '') => html`<input class="input" name="amount" inputmode="decimal" dir="ltr" autocomplete="off" placeholder="0" value="${value}">`;
const noteInput = (value = '') => html`<input class="input" name="note" autocomplete="off" maxlength="500" value="${value}">`;
const dateInput = (value) => html`<input class="input" type="date" name="date" value="${value}">`;
const plainEntry = (e) => Object.fromEntries(Object.entries(e).filter(([k, v]) => k !== 'id' && k !== 'balance' && !k.startsWith('_') && v !== undefined));

/** Shows what went wrong in a form: per-field messages when the store gave them, otherwise a toast. */
function failed(ctx, form, res) {
  if (res?.errors && Object.keys(res.errors).length) return showErrors(form, res.errors);
  ctx.toast(res?.error || 'تعذّر الحفظ', { kind: 'bad' });
}

const notReady = (ctx, fin) => {
  if (fin.configured) return false;
  ctx.toast('اضبط إعدادات الماليات أولاً (المبلغ الشهري وشهر البداية).', { kind: 'bad', ms: 5000 });
  return true;
};

const staffStamp = (st, email, ms) => `${staffName(st, email) || 'غير معروف'}${ms ? ` · ${formatDateAr(isoFromMs(ms))} ${formatTimeAr(ms)}` : ''}`;

// ===================================================================== a servant's monthly payment
export function openPaymentSheet(ctx, { memberId = '', month = '', entry = null } = {}) {
  const { st, store } = ctx;
  const fin = store.finance();
  if (notReady(ctx, fin)) return;
  if (!fin.servants.length) return ctx.toast('لا يوجد خدام بعد. أضف خادماً من «المزيد ← الفريق والصلاحيات».', { kind: 'bad', ms: 6000 });
  const editing = !!entry;
  const cfg = fin.config;

  // what each servant has already paid for each month (the entry being edited does not count against itself)
  const paidC = new Map();
  for (const p of fin.payments) if (!entry || p.id !== entry.id) paidC.set(`${p.memberId}|${p.month}`, (paidC.get(`${p.memberId}|${p.month}`) || 0) + toCents(p.amount));
  const paidOf = (id, m) => fromCents(paidC.get(`${id}|${m}`) || 0);
  const dueOf = (id, m) => {
    const member = st.byId.get(id);
    return member ? dueFor({ member, plan: fin.plans.get(id) || null, config: cfg }, m) : { liable: false, exempt: false, amount: 0 };
  };
  const suggest = (id) => {
    const member = st.byId.get(id);
    return member ? suggestMonth({ member, plan: fin.plans.get(id) || null, config: cfg, payments: fin.payments, today: st.today }) : monthOf(st.today);
  };
  const remainingOf = (id, m) => fromCents(Math.max(0, toCents(dueOf(id, m).amount) - toCents(paidOf(id, m))));
  const defaultAmount = (id, m) => {
    const rem = remainingOf(id, m);
    return rem > 0 ? rem : dueOf(id, m).amount || '';
  };

  const startId = entry?.memberId || memberId;
  const startMonth = entry?.month || month || (startId ? suggest(startId) : monthOf(st.today));
  let months = monthChoices(fin, st.today, [startMonth]);
  const orphan = editing && !fin.servants.some((m) => m.id === entry.memberId); // the servant's profile no longer exists

  const infoHtml = (id, m) => {
    if (!id) return html`<div class="banner">${icon('info')}<div class="grow">اختر الخادم ليظهر المطلوب منه عن هذا الشهر.</div></div>`;
    const due = dueOf(id, m);
    if (!due.liable) return html`<div class="banner warn">${icon('info')}<div class="grow">هذا الشهر خارج فترة اشتراك هذا الخادم (قبل بدايتها أو بعد نهايتها). ما يُدفع يُسجَّل كدفعة إضافية.</div></div>`;
    if (due.exempt) return html`<div class="banner warn">${icon('info')}<div class="grow">معفى من الاشتراك في هذا الشهر. ما يُدفع يُسجَّل كدفعة إضافية.</div></div>`;
    const rem = remainingOf(id, m);
    return html`<div class="sum-grid three"><div class="sum"><span>المطلوب</span><b>${money(due.amount)}</b></div><div class="sum"><span>دفع من قبل</span><b>${money(paidOf(id, m))}</b></div><div class="sum ${rem > 0 ? 'warn' : 'ok'}"><span>المتبقي</span><b>${money(rem)}</b></div></div>${rem > 0 ? '' : html`<p class="hint">هذا الشهر مسدّد بالكامل، وأي زيادة تُحسب على الشهور التالية.</p>`}`;
  };

  const previewHtml = (id, parts) => {
    if (!parts.length) return '';
    return html`<div class="banner"><div class="grow"><b>سيُسجَّل ${parts.length > 1 ? `على ${parts.length} شهور` : 'على شهر واحد'}:</b>
      <ul class="plain">${parts.map((p) => {
        const due = toCents(dueOf(id, p.month).amount);
        const after = toCents(paidOf(id, p.month)) + toCents(p.amount);
        const tag = due === 0 ? html`<span class="badge brand">دفعة إضافية</span>` : after >= due ? html`<span class="badge ok">يكتمل</span>` : html`<span class="badge warn">جزء، يتبقى ${money(fromCents(due - after))}</span>`;
        return html`<li><span>${formatMonthAr(p.month)}</span> <b>${money(p.amount, { cur: true })}</b> ${tag}</li>`;
      })}</ul></div></div>`;
  };

  const sheet = ctx.openSheet({
    title: editing ? 'تعديل شهرية' : 'تسجيل شهرية',
    body: html`<form id="pf" class="stack" novalidate>
      ${field('الخادم', html`<select class="select" name="member">${editing ? '' : html`<option value="">— اختر الخادم —</option>`}${orphan ? html`<option value="${entry.memberId}" selected>${entry.memberName || 'خادم محذوف'}</option>` : ''}${servantOptions(fin.servants, startId)}</select>`)}
      ${field('عن شهر', html`<select class="select" name="month">${monthOptions(months, startMonth)}</select>`)}
      <div id="pInfo"></div>
      ${field('المبلغ المدفوع (ج.م)', amountInput(entry?.amount ?? ''), { hint: editing ? '' : 'أقل من المطلوب = دفع جزئي. أكثر من المطلوب = الباقي يُحسب على الشهور التالية (دفع مقدّم).' })}
      <div id="pPreview"></div>
      ${field('تاريخ الدفع', dateInput(entry?.date || st.today))}
      ${field('ملاحظة (اختياري)', noteInput(entry?.note || ''))}
      ${editing ? '' : html`<label class="check"><input type="checkbox" name="nospread"> لا توزّع الزيادة على الشهور التالية (سجّلها كلها على هذا الشهر)</label>`}
    </form>`,
    foot: html`<button type="button" class="btn ghost" data-close>إلغاء</button><button type="submit" form="pf" class="btn primary">${editing ? 'حفظ التعديل' : 'تسجيل'}</button>`,
  });
  const form = sheet.$('#pf');
  clearOnEdit(form);
  const el = form.elements;
  let touched = editing; // an amount somebody typed (or an existing one) is never replaced by a suggestion

  const num = () => parseAmount(el.amount.value);
  const spreadOn = () => !editing && !el.nospread.checked;
  const currentParts = () => {
    const id = el.member.value;
    const m = el.month.value;
    const a = num();
    if (editing || !id || !isMonthKey(m) || !(a > 0)) return [];
    return spreadOn() ? allocatePayment({ amount: a, startMonth: m, dueOf: (x) => dueOf(id, x).amount, paidOf: (x) => paidOf(id, x) }) : [{ month: m, amount: a }];
  };
  const refresh = ({ resetAmount = false } = {}) => {
    const id = el.member.value;
    const m = el.month.value;
    sheet.$('#pInfo').innerHTML = String(infoHtml(id, m));
    if (resetAmount && !touched) el.amount.value = id ? defaultAmount(id, m) : '';
    if (!editing) sheet.$('#pPreview').innerHTML = String(previewHtml(id, currentParts()));
  };
  const setMonth = (m) => {
    if (!months.includes(m)) {
      months = monthChoices(fin, st.today, [m, ...months]);
      el.month.innerHTML = String(monthOptions(months, m));
    }
    el.month.value = m;
  };

  el.member.addEventListener('change', () => {
    if (!editing) {
      setMonth(suggest(el.member.value));
      touched = false;
    }
    refresh({ resetAmount: true });
  });
  el.month.addEventListener('change', () => refresh({ resetAmount: true }));
  el.amount.addEventListener('input', () => {
    touched = true;
    refresh();
  });
  el.nospread?.addEventListener('change', () => refresh());
  refresh({ resetAmount: true });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = { memberId: el.member.value, month: el.month.value, amount: el.amount.value, date: el.date.value, note: el.note.value };
    if (editing) {
      const res = store.actions.updateEntry(entry.id, input);
      if (!res.ok) return failed(ctx, form, res);
      sheet.close();
      return ctx.toast(res.unchanged ? 'لا توجد تغييرات' : 'تم تعديل الشهرية', { kind: 'ok' });
    }
    const parts = currentParts();
    if (parts.length > 12) {
      const yes = await ctx.confirmDialog({ title: 'دفعة كبيرة', message: `هذا المبلغ سيُوزَّع على ${parts.length} شهراً. هل المبلغ صحيح؟`, confirmLabel: 'نعم، سجّل' });
      if (!yes) return;
    }
    const res = store.actions.addPayment(input, { spread: spreadOn() });
    if (!res.ok) return failed(ctx, form, res);
    sheet.close();
    const total = res.parts.reduce((t, p) => t + toCents(p.amount), 0);
    ctx.toast(`تم تسجيل ${fromCents(total)} ج.م${res.parts.length > 1 ? ` على ${res.parts.length} شهور` : ''}`, { kind: 'ok' });
  });
}

// ===================================================================== a donation
export function openDonationSheet(ctx, { entry = null } = {}) {
  const { st, store } = ctx;
  const fin = store.finance();
  if (notReady(ctx, fin)) return;
  const editing = !!entry;
  const type0 = entry?.donorType || (fin.servants.length ? 'servant' : 'priest');
  const orphan = editing && entry.donorType === 'servant' && !fin.servants.some((m) => m.id === entry.memberId);
  const nameValue = entry && entry.donorType !== 'servant' ? entry.donorName || '' : '';
  const sheet = ctx.openSheet({
    title: editing ? 'تعديل تبرع' : 'إضافة تبرع',
    body: html`<form id="df" class="stack" novalidate>
      ${field('المتبرع', picks('donorType', DONOR_TYPES, type0))}
      <div id="dServant">${field('الخادم', html`<select class="select" name="member"><option value="">— اختر الخادم —</option>${orphan ? html`<option value="${entry.memberId}" selected>${entry.memberName || 'خادم محذوف'}</option>` : ''}${servantOptions(fin.servants, entry?.memberId || '')}</select>`)}</div>
      <div id="dName">${field('اسم المتبرع (اختياري)', html`<input class="input" name="donorName" autocomplete="off" maxlength="120" value="${nameValue}">`)}</div>
      ${field('المبلغ (ج.م)', amountInput(entry?.amount ?? ''))}
      ${field('تاريخ استلام التبرع', dateInput(entry?.date || st.today))}
      ${field('ملاحظة (اختياري)', noteInput(entry?.note || ''))}
    </form>`,
    foot: html`<button type="button" class="btn ghost" data-close>إلغاء</button><button type="submit" form="df" class="btn primary">${editing ? 'حفظ التعديل' : 'إضافة'}</button>`,
  });
  const form = sheet.$('#df');
  clearOnEdit(form);
  const el = form.elements;
  const kind = () => form.querySelector('[name="donorType"]:checked')?.value || 'other';
  const sync = () => {
    const k = kind();
    sheet.$('#dServant').hidden = k !== 'servant';
    sheet.$('#dName').hidden = k === 'servant';
    el.donorName.placeholder = k === 'priest' ? 'أبونا (أو اكتب الاسم)' : 'مثال: فاعل خير';
  };
  form.addEventListener('change', (e) => e.target.name === 'donorType' && sync());
  sync();
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = { donorType: kind(), memberId: el.member.value, donorName: el.donorName.value, amount: el.amount.value, date: el.date.value, note: el.note.value };
    const res = editing ? store.actions.updateEntry(entry.id, input) : store.actions.addDonation(input);
    if (!res.ok) return failed(ctx, form, res);
    sheet.close();
    ctx.toast(editing ? (res.unchanged ? 'لا توجد تغييرات' : 'تم تعديل التبرع') : 'تمت إضافة التبرع', { kind: 'ok' });
  });
}

// ===================================================================== an expense
export function openExpenseSheet(ctx, { entry = null } = {}) {
  const { st, store } = ctx;
  const fin = store.finance();
  if (notReady(ctx, fin)) return;
  const editing = !!entry;
  const sheet = ctx.openSheet({
    title: editing ? 'تعديل مصروف' : 'إضافة مصروف',
    body: html`<form id="ef" class="stack" novalidate>
      ${field('نوع المصروف', picks('category', EXPENSE_CATEGORIES, entry?.category || '', CATEGORY_ICONS))}
      ${field('البيان (اختياري)', html`<input class="input" name="title" autocomplete="off" maxlength="200" placeholder="مثال: هدايا عيد الميلاد" value="${entry && entry.title !== EXPENSE_CATEGORIES[entry.category] ? entry.title || '' : ''}">`)}
      ${field('المبلغ (ج.م)', amountInput(entry?.amount ?? ''))}
      ${field('تاريخ الصرف', dateInput(entry?.date || st.today))}
      ${field('ملاحظة (اختياري)', noteInput(entry?.note || ''))}
    </form>`,
    foot: html`<button type="button" class="btn ghost" data-close>إلغاء</button><button type="submit" form="ef" class="btn primary">${editing ? 'حفظ التعديل' : 'إضافة'}</button>`,
  });
  const form = sheet.$('#ef');
  clearOnEdit(form);
  const el = form.elements;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = { category: form.querySelector('[name="category"]:checked')?.value || '', title: el.title.value, amount: el.amount.value, date: el.date.value, note: el.note.value };
    const res = editing ? store.actions.updateEntry(entry.id, input) : store.actions.addExpense(input);
    if (!res.ok) return failed(ctx, form, res);
    sheet.close();
    ctx.toast(editing ? (res.unchanged ? 'لا توجد تغييرات' : 'تم تعديل المصروف') : 'تمت إضافة المصروف', { kind: 'ok' });
  });
}

// ===================================================================== one operation: details, edit, delete
export function openEditSheet(ctx, entry) {
  if (entry.type === 'payment') openPaymentSheet(ctx, { entry });
  else if (entry.type === 'donation') openDonationSheet(ctx, { entry });
  else openExpenseSheet(ctx, { entry });
}

export function openEntrySheet(ctx, id) {
  const { st, store } = ctx;
  const e = st.ledger.find((x) => x.id === id);
  if (!e) return ctx.toast('العملية غير موجودة (ربما حُذفت).', { kind: 'bad' });
  const inn = signOf(e) > 0;
  const rows = [
    ['النوع', entryKind(e)],
    [e.type === 'payment' ? 'الخادم' : e.type === 'donation' ? 'المتبرع' : 'البيان', entryLabel(e)],
    ['التاريخ', formatDateAr(e.date, { weekday: true })],
    ['المبلغ', money(inn ? e.amount : -e.amount, { cur: true, tone: true })],
    ...(e.note ? [['ملاحظات', e.note]] : []),
    ['سجّلها', staffStamp(st, e.createdBy, e.createdAt)],
    ...(e.updatedBy ? [['آخر تعديل', staffStamp(st, e.updatedBy, e.updatedAt)]] : []),
  ];
  const sheet = ctx.openSheet({
    title: inn ? (e.type === 'payment' ? 'شهرية' : 'تبرع') : 'مصروف',
    body: html`<dl class="kv">${rows.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>${e._pending ? html`<p class="hint">${icon('clock', 14)} لم تُرسل بعد للخادم (ستُرسل عند عودة الإنترنت).</p>` : ''}`,
    foot: html`<button type="button" class="btn danger" data-del>${icon('trash', 18)} حذف</button><button type="button" class="btn primary" data-edit>${icon('edit', 18)} تعديل</button>`,
  });
  sheet.$('[data-edit]').addEventListener('click', () => {
    sheet.close();
    openEditSheet(ctx, e);
  });
  sheet.$('[data-del]').addEventListener('click', async () => {
    const yes = await ctx.confirmDialog({
      title: 'حذف هذه العملية؟',
      message: `${describeEntry(e)}. ستبقى مسجّلة في «سجل التعديلات» ويمكن استرجاعها منه.`,
      confirmLabel: 'حذف',
      danger: true,
    });
    if (!yes) return;
    const res = store.actions.deleteEntry(id);
    if (!res.ok) return ctx.toast(res.error, { kind: 'bad' });
    sheet.close();
    const copy = plainEntry(e);
    ctx.toast('تم حذف العملية', { ms: 8000, action: { label: 'تراجع', run: () => {
      const back = store.actions.restoreEntry({ action: 'delete', kind: e.type, entryId: id, before: copy });
      ctx.toast(back.ok ? 'تم استرجاع العملية' : back.error, { kind: back.ok ? 'ok' : 'bad' });
    } } });
  });
}

// ===================================================================== a servant's account
export function openServantSheet(ctx, memberId) {
  const { st, store } = ctx;
  const fin = store.finance();
  const member = st.byId.get(memberId);
  if (!member || !fin.configured) return;
  const plan = fin.plans.get(memberId) || null;
  const acc = servantAccount({ member, plan, config: fin.config, payments: fin.payments, today: st.today });
  const rows = [...acc.rows].reverse().filter((r) => r.liable || r.paid > 0); // newest month first
  const t = acc.totals;
  const sheet = ctx.openSheet({
    title: 'حساب خادم',
    body: html`<div class="stack">
      <div class="cluster" style="flex-wrap:nowrap">${avatar(member.name, 46)}<div class="grow"><div class="item-title wrap">${member.name}</div><div class="item-sub">${STATUS[member.status || 'active']}${acc.start ? ` · يدفع من ${formatMonthAr(acc.start)}` : ''}</div></div></div>
      <div class="sum-grid">
        <div class="sum"><span>المطلوب حتى الآن</span><b>${money(t.due)}</b></div>
        <div class="sum"><span>المدفوع</span><b>${money(t.paid)}</b></div>
        <div class="sum ${t.owed > 0 ? 'bad' : ''}"><span>المتأخر عليه</span><b>${money(t.owed)}</b></div>
        <div class="sum ${t.advance > 0 ? 'ok' : ''}"><span>مدفوع مقدماً</span><b>${money(t.advance)}</b></div>
      </div>
      ${plan ? html`<div class="banner">${icon('info')}<div class="grow"><b>ترتيبات خاصة:</b> ${describePlan(plan)}${plan.note ? html`<div class="muted small">${plan.note}</div>` : ''}</div></div>` : ''}
      ${rows.length
        ? html`<div class="list card">${rows.map(
            (r) => html`<button type="button" class="item" data-month="${r.month}">
              <div class="item-main"><div class="item-title">${formatMonthAr(r.month)}${r.future ? html` <span class="badge brand">قادم</span>` : ''}</div><div class="item-sub">المطلوب ${money(r.due)} · المدفوع ${money(r.paid)}${r.remaining > 0 ? html` · المتبقي ${money(r.remaining)}` : ''}</div></div>
              <div class="item-trail"><span class="badge ${PAY_TONE[r.status]}">${PAY_STATUS[r.status] || ''}</span></div>
            </button>`,
          )}</div>`
        : html`<p class="muted center">لا توجد شهور مطلوبة منه بعد.</p>`}
      <p class="hint">اضغط على أي شهر لتسجيل دفعة له.</p>
    </div>`,
    foot: html`<button type="button" class="btn soft" style="padding:0 8px;white-space:nowrap" data-plan>ترتيبات</button><button type="button" class="btn ghost" style="padding:0 8px;white-space:nowrap" data-ledger>العمليات</button><button type="button" class="btn primary" style="padding:0 8px;white-space:nowrap" data-pay>دفعة جديدة</button>`,
  });
  sheet.el.addEventListener('click', (e) => {
    const m = e.target.closest('[data-month]');
    if (m) {
      sheet.close();
      openPaymentSheet(ctx, { memberId, month: m.dataset.month });
    }
  });
  sheet.$('[data-pay]').addEventListener('click', () => (sheet.close(), openPaymentSheet(ctx, { memberId })));
  sheet.$('[data-plan]').addEventListener('click', () => (sheet.close(), openPlanSheet(ctx, memberId)));
  sheet.$('[data-ledger]').addEventListener('click', () => (sheet.close(), ctx.nav(`finance/ledger?q=${encodeURIComponent(member.name)}`)));
}

// ===================================================================== a servant's own arrangement
export function openPlanSheet(ctx, memberId) {
  const { st, store } = ctx;
  const fin = store.finance();
  const member = st.byId.get(memberId);
  if (!member || notReady(ctx, fin)) return;
  const plan = fin.plans.get(memberId) || null;
  const cur = monthOf(st.today);
  const general = defaultAmountFor(fin.config, cur);
  let exemptMonths = [...(plan?.exemptMonths || [])];
  const months = monthChoices(fin, st.today, [plan?.amountFrom, plan?.startMonth, plan?.endMonth, ...exemptMonths]);
  const withEmpty = (label, selected) => html`<option value="">${label}</option>${monthOptions(months, selected)}`;
  const sheet = ctx.openSheet({
    title: `ترتيبات ${member.name}`,
    body: html`<form id="plf" class="stack" novalidate>
      <p class="hint">المبلغ العام الآن ${money(general, { cur: true })} لكل خادم. هنا تحدد استثناءً لهذا الخادم وحده، وبقية الخدام لا تتأثر.</p>
      <label class="check"><input type="checkbox" name="custom" ${plan?.amount != null ? 'checked' : ''}> مبلغ شهري خاص به</label>
      <div id="plCustom" class="stack" ${plan?.amount != null ? '' : 'hidden'}>
        ${field('المبلغ الشهري الخاص (ج.م)', html`<input class="input" name="amount" inputmode="decimal" dir="ltr" autocomplete="off" value="${plan?.amount ?? general}">`, { hint: 'اكتب 0 لإعفائه من المبلغ بدون إعفاء كامل.' })}
        ${field('يسري من شهر (اختياري)', html`<select class="select" name="amountFrom">${withEmpty('من أول شهر', plan?.amountFrom || '')}</select>`, { hint: 'قبل هذا الشهر يُحسب عليه المبلغ العام.' })}
      </div>
      <label class="check"><input type="checkbox" name="exempt" ${plan?.exempt ? 'checked' : ''}> معفى من الاشتراك بالكامل</label>
      <div class="field"><label>شهور معفى فيها</label>
        <div class="cluster" style="flex-wrap:nowrap"><select class="select" id="exMonth">${monthOptions(months, cur)}</select><button type="button" class="btn soft" id="exAdd">إضافة</button></div>
        <div class="cluster" id="exChips"></div>
      </div>
      ${field('يبدأ الاشتراك من شهر', html`<select class="select" name="startMonth">${withEmpty(`حسب بداية التحصيل (${formatMonthAr(fin.config.startMonth)})`, plan?.startMonth || '')}</select>`)}
      ${field('آخر شهر عليه اشتراك (اختياري)', html`<select class="select" name="endMonth">${withEmpty('بلا نهاية', plan?.endMonth || '')}</select>`, { hint: 'مفيد إن انتقل الخادم لخدمة أخرى وتريد أن يتوقف المطلوب منه.' })}
      ${field('ملاحظة (اختياري)', html`<input class="input" name="note" autocomplete="off" maxlength="300" value="${plan?.note || ''}">`)}
    </form>`,
    foot: html`${plan ? html`<button type="button" class="btn danger" data-clear>إلغاء الترتيبات</button>` : ''}<button type="button" class="btn ghost" data-close>إلغاء</button><button type="submit" form="plf" class="btn primary">حفظ</button>`,
  });
  const form = sheet.$('#plf');
  clearOnEdit(form);
  const el = form.elements;
  const drawChips = () => {
    sheet.$('#exChips').innerHTML = String(exemptMonths.length ? exemptMonths.map((m) => html`<button type="button" class="chip" data-rm="${m}" title="إزالة">${icon('x', 14)} ${formatMonthAr(m)}</button>`) : html`<span class="hint">لا توجد شهور مستثناة.</span>`);
  };
  drawChips();
  el.custom.addEventListener('change', () => (sheet.$('#plCustom').hidden = !el.custom.checked));
  sheet.$('#exAdd').addEventListener('click', () => {
    const m = sheet.$('#exMonth').value;
    if (isMonthKey(m) && !exemptMonths.includes(m)) exemptMonths = [...exemptMonths, m].sort();
    drawChips();
  });
  sheet.$('#exChips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rm]');
    if (b) {
      exemptMonths = exemptMonths.filter((m) => m !== b.dataset.rm);
      drawChips();
    }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const res = store.actions.saveDuesPlan(memberId, {
      custom: el.custom.checked,
      amount: el.amount.value,
      amountFrom: el.amountFrom.value,
      exempt: el.exempt.checked,
      exemptMonths,
      startMonth: el.startMonth.value,
      endMonth: el.endMonth.value,
      note: el.note.value,
    });
    if (!res.ok) return failed(ctx, form, res);
    sheet.close();
    ctx.toast(res.removed ? 'تم إلغاء الترتيبات الخاصة، وعاد للمبلغ العام' : res.unchanged ? 'لا توجد تغييرات' : 'تم حفظ الترتيبات', { kind: 'ok' });
  });
  sheet.$('[data-clear]')?.addEventListener('click', async () => {
    const yes = await ctx.confirmDialog({ title: 'إلغاء الترتيبات الخاصة؟', message: `سيعود ${member.name} للمبلغ العام وبدون إعفاءات. المدفوعات المسجّلة لا تتغير.`, confirmLabel: 'إلغاء الترتيبات', danger: true });
    if (!yes) return;
    const res = store.actions.saveDuesPlan(memberId, {});
    if (!res.ok) return failed(ctx, form, res);
    sheet.close();
    ctx.toast('تم إلغاء الترتيبات الخاصة', { kind: 'ok' });
  });
}

// ===================================================================== settings forms
/** First-time setup. */
export function openSetupSheet(ctx) {
  const { st, store } = ctx;
  const cur = monthOf(st.today);
  const months = monthRange(addMonths(cur, -36), addMonths(cur, 12));
  const sheet = ctx.openSheet({
    title: 'إعداد الماليات',
    body: html`<form id="cf" class="stack" novalidate>
      ${field('المبلغ الشهري لكل خادم (ج.م)', html`<input class="input" name="defaultAmount" inputmode="decimal" dir="ltr" autocomplete="off" value="100">`, { hint: 'يمكنك لاحقاً تحديد مبلغ مختلف لخادم معيّن أو إعفاؤه.' })}
      ${field('أول شهر يبدأ منه التحصيل', html`<select class="select" name="startMonth">${monthOptions(months, cur)}</select>`, { hint: 'اختر شهراً أقدم إن أردت تسجيل شهريات دُفعت من قبل.' })}
      ${field('الرصيد الافتتاحي (ج.م)', html`<input class="input" name="openingBalance" inputmode="decimal" dir="ltr" autocomplete="off" value="0">`, { hint: 'المبلغ الموجود فعلاً مع الخدمة قبل تسجيل أي عملية هنا. اتركه 0 إن بدأت من الصفر.' })}
    </form>`,
    foot: html`<button type="button" class="btn ghost" data-close>إلغاء</button><button type="submit" form="cf" class="btn primary">بدء الماليات</button>`,
  });
  const form = sheet.$('#cf');
  clearOnEdit(form);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(form));
    const res = store.actions.saveFinanceConfig({ amount: fd.defaultAmount, startMonth: fd.startMonth, openingBalance: fd.openingBalance });
    if (!res.ok) return failed(ctx, form, res);
    sheet.close();
    ctx.toast('تم إعداد الماليات', { kind: 'ok' });
  });
}

/** Changes the monthly amount from a month onward; earlier months keep the amount they had. */
export function openAmountSheet(ctx) {
  const { st, store } = ctx;
  const fin = store.finance();
  if (notReady(ctx, fin)) return;
  const cur = monthOf(st.today);
  const months = monthChoices(fin, st.today, [cur]);
  const sheet = ctx.openSheet({
    title: 'تغيير المبلغ الشهري',
    body: html`<form id="af" class="stack" novalidate>
      ${field('المبلغ الشهري الجديد لكل خادم (ج.م)', html`<input class="input" name="defaultAmount" inputmode="decimal" dir="ltr" autocomplete="off" value="${defaultAmountFor(fin.config, cur)}">`)}
      ${field('ابتداءً من شهر', html`<select class="select" name="fromMonth">${monthOptions(months, cur)}</select>`, { hint: 'الشهور التي قبله تحتفظ بالمبلغ الذي كانت عليه، فلا يتغير شيء في الحسابات القديمة. الخدام أصحاب المبلغ الخاص لا يتأثرون.' })}
    </form>`,
    foot: html`<button type="button" class="btn ghost" data-close>إلغاء</button><button type="submit" form="af" class="btn primary">حفظ</button>`,
  });
  const form = sheet.$('#af');
  clearOnEdit(form);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(form));
    const res = store.actions.saveFinanceConfig({ amount: fd.defaultAmount, fromMonth: fd.fromMonth, startMonth: fin.config.startMonth, openingBalance: fin.config.openingBalance });
    if (!res.ok) return failed(ctx, form, res);
    sheet.close();
    ctx.toast(res.unchanged ? 'المبلغ كما هو، لم يتغير شيء' : 'تم تغيير المبلغ الشهري', { kind: 'ok' });
  });
}

/** Where collection starts, and the balance the service had before the first operation recorded here. */
export function openStartSheet(ctx) {
  const { st, store } = ctx;
  const fin = store.finance();
  if (notReady(ctx, fin)) return;
  const cfg = fin.config;
  const months = monthChoices(fin, st.today, [cfg.startMonth, addMonths(monthOf(st.today), -36)]);
  const sheet = ctx.openSheet({
    title: 'بداية التحصيل والرصيد الافتتاحي',
    body: html`<form id="sf2" class="stack" novalidate>
      ${field('أول شهر يبدأ منه التحصيل', html`<select class="select" name="startMonth">${monthOptions(months, cfg.startMonth)}</select>`, { hint: 'قبل هذا الشهر لا يُطلب من أحد شيء.' })}
      ${field('الرصيد الافتتاحي (ج.م)', html`<input class="input" name="openingBalance" inputmode="decimal" dir="ltr" autocomplete="off" value="${cfg.openingBalance}">`, { hint: 'المبلغ الذي كان مع الخدمة قبل أول عملية مسجّلة هنا. يدخل في الرصيد الحالي.' })}
    </form>`,
    foot: html`<button type="button" class="btn ghost" data-close>إلغاء</button><button type="submit" form="sf2" class="btn primary">حفظ</button>`,
  });
  const form = sheet.$('#sf2');
  clearOnEdit(form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(form));
    if (fd.startMonth !== cfg.startMonth) {
      const yes = await ctx.confirmDialog({
        title: 'تغيير شهر البداية؟',
        message: `سيتغير المطلوب من الخدام عن الشهور بين ${formatMonthAr(cfg.startMonth)} و${formatMonthAr(fd.startMonth)}: ${fd.startMonth < cfg.startMonth ? 'ستظهر عليهم شهور جديدة غير مسدّدة' : 'ستسقط عنهم الشهور الأقدم'}. المدفوعات المسجّلة لا تتغير.`,
        confirmLabel: 'تأكيد التغيير',
      });
      if (!yes) return;
    }
    const res = store.actions.saveFinanceConfig({ amount: defaultAmountFor(cfg, monthOf(st.today)), startMonth: fd.startMonth, openingBalance: fd.openingBalance });
    if (!res.ok) return failed(ctx, form, res);
    sheet.close();
    ctx.toast(res.unchanged ? 'لم يتغير شيء' : 'تم الحفظ', { kind: 'ok' });
  });
}

// ===================================================================== export to Excel (CSV)
const lastDayOf = (month) => {
  const [y, m] = month.split('-').map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
};

const EXPORTS = [
  { id: 'ledger', icon: 'list', title: 'كشف العمليات بالأيام', sub: 'كل عملية بتاريخها ووارد/منصرف والرصيد بعدها' },
  { id: 'daily', icon: 'calendar', title: 'ملخص يومي', sub: 'كل يوم: الوارد والمنصرف والرصيد في آخره' },
  { id: 'dues', icon: 'coins', title: 'جدول الشهريات', sub: 'كل خادم في كل شهر: المدفوع والمتأخر والمعفى' },
  { id: 'monthly', icon: 'history', title: 'ملخص شهري', sub: 'وارد كل شهر ومصروفاته بالتصنيف والرصيد' },
];

/** The date range an export covers, from the form: { from, to } ('' = open-ended) or { error }. */
export function readExportRange(values, today) {
  if (values.range === 'month') return { from: `${monthOf(today)}-01`, to: lastDayOf(monthOf(today)) };
  if (values.range !== 'custom') return { from: '', to: '' };
  const from = String(values.from || '').trim();
  const to = String(values.to || '').trim();
  if ((from && !isValidISO(from)) || (to && !isValidISO(to))) return { error: 'اختر تاريخاً صحيحاً' };
  if (from && to && from > to) return { error: 'تاريخ البداية بعد تاريخ النهاية' };
  return { from, to };
}

/** Every finance export, as spreadsheets that open in Excel. `month` (optional) preselects that month. */
export function openExportSheet(ctx, { month = '' } = {}) {
  const { st, store } = ctx;
  const fin = store.finance();
  if (!(st.loaded.ledger && st.loaded.plans && st.loaded.config)) {
    ctx.toast('الماليات لم تُحمَّل بعد. انتظر لحظة وحاول مرة أخرى.', { kind: 'bad' });
    return;
  }
  if (notReady(ctx, fin)) return;
  const custom = isMonthKey(month);
  const sheet = ctx.openSheet({
    title: 'تصدير الماليات (Excel)',
    body: html`<div class="stack">
      <form id="xf" class="stack" novalidate>
        ${field('الفترة', picks('range', { all: 'كل الفترة', month: 'هذا الشهر', custom: 'فترة محددة' }, custom ? 'custom' : 'all'))}
        <div class="grid-2" id="xCustom" ${custom ? '' : 'hidden'}>
          ${field('من تاريخ', html`<input class="input" type="date" name="from" value="${custom ? `${month}-01` : ''}">`)}
          ${field('إلى تاريخ', html`<input class="input" type="date" name="to" value="${custom ? lastDayOf(month) : ''}">`)}
        </div>
        <p class="muted small" id="xInfo" aria-live="polite"></p>
      </form>
      <div class="list card">${EXPORTS.map(
        (x) => html`<button type="button" class="item" data-x="${x.id}">
          <span class="avatar" style="--h:210;width:40px;height:40px;border-radius:12px" aria-hidden="true">${icon(x.icon, 20)}</span>
          <div class="item-main"><div class="item-title">${x.title}</div><div class="item-sub wrap">${x.sub}</div></div>
          <div class="item-trail"><span class="muted" style="display:inline-flex">${icon('download', 20)}</span></div>
        </button>`,
      )}</div>
      <p class="hint">الأرقام أرقام حقيقية يمكن جمعها في Excel، والتواريخ بصيغة سنة-شهر-يوم كملف الحضور. الرصيد في كل ملف هو نفس رصيد الشاشة (يتراكم بدون تقفيل).</p>
    </div>`,
    foot: html`<button type="button" class="btn ghost" data-close>إغلاق</button>`,
  });
  const form = sheet.$('#xf');
  const rangeNow = () => readExportRange(Object.fromEntries(new FormData(form)), st.today);
  const refresh = () => {
    const custom = new FormData(form).get('range') === 'custom';
    sheet.$('#xCustom').hidden = !custom;
    const r = rangeNow();
    const info = sheet.$('#xInfo');
    if (r.error) {
      info.textContent = r.error;
      return;
    }
    const n = store.finance().entries.filter((e) => (!r.from || e.date >= r.from) && (!r.to || e.date <= r.to)).length;
    info.textContent = `${n} عملية في هذه الفترة${r.from || r.to ? ` (${r.from || 'البداية'} إلى ${r.to || 'اليوم'})` : ''}.`;
  };
  form.addEventListener('input', refresh);
  form.addEventListener('change', refresh);
  form.addEventListener('submit', (e) => e.preventDefault());
  refresh();

  sheet.el.addEventListener('click', (e) => {
    const btn = e.target.closest?.('[data-x]');
    if (!btn) return;
    const range = rangeNow();
    if (range.error) {
      ctx.toast(range.error, { kind: 'bad' });
      return;
    }
    const fresh = store.finance();
    const kind = btn.dataset.x;
    const name = (email) => staffName(st, email);
    const rows =
      kind === 'ledger'
        ? ledgerRows(fresh, { ...range, staffName: name })
        : kind === 'daily'
          ? dailyRows(fresh, range)
          : kind === 'dues'
            ? duesRows(fresh, { months: duesMonths(fresh, { ...range, today: st.today }), today: st.today })
            : monthlyRows(fresh, range);
    downloadBlob(exportName(kind, st.today), csvBlob(rows));
    ctx.toast(`تم تنزيل ${EXPORTS.find((x) => x.id === kind)?.title || 'الملف'}`, { kind: 'ok' });
  });
}

// ===================================================================== actions every finance screen shares
export const finActions = {
  setup: (ctx) => openSetupSheet(ctx),
  'add-payment': (ctx, el) => openPaymentSheet(ctx, { memberId: el.dataset.member || '', month: el.dataset.month || '' }),
  'add-donation': (ctx) => openDonationSheet(ctx),
  'add-expense': (ctx) => openExpenseSheet(ctx),
  'open-entry': (ctx, el) => openEntrySheet(ctx, el.dataset.id),
  'open-servant': (ctx, el) => openServantSheet(ctx, el.dataset.id),
  'export-finance': (ctx, el) => openExportSheet(ctx, { month: el.dataset.month || '' }),
};
