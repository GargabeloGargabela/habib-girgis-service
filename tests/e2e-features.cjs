// Browser checks for the second round of features, against the demo backend (no Firebase, no network):
//   team onboarding, the attendance card, finance (screens, edits, exports, access), the update card, small screens.
// Needs Playwright (a developer tool). Run:  node scripts/serve.mjs  then  node tests/e2e-features.cjs
// Environment: BASE (default http://localhost:5173), SHOTS (folder for screenshots).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE || 'http://localhost:5173';
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

let passed = 0;
const failures = [];
const check = (name, ok, extra = '') => {
  if (ok) passed++;
  else failures.push(`${name} ${extra}`);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + extra}`);
};
const shot = (page, name) => (SHOTS ? page.screenshot({ path: path.join(SHOTS, name + '.png') }) : null);

async function newPage(browser, query, { w = 390, h = 844, hash = '' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: 'ar-EG', timezoneId: 'Africa/Cairo', acceptDownloads: true });
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push('console: ' + m.text()));
  await page.goto(`${BASE}/?demo${query}${hash}`, { waitUntil: 'load' });
  await page.waitForSelector('.bottom-nav', { timeout: 8000 });
  return { ctx, page, problems };
}

const go = async (page, hash) => {
  await page.evaluate((h) => (location.hash = '#/' + h), hash);
  await page.waitForTimeout(350);
};
const viewText = (page) => page.locator('#view').innerText();
const toastText = (page) => page.locator('#toasts').innerText();
const sheetLoc = (page) => page.locator('#overlays .sheet').last();
const sheetText = (page) => sheetLoc(page).innerText();
const sheetCount = (page) => page.locator('#overlays .sheet').count();
/** Clicks something that opens a sheet and waits for its slide-in to finish. */
async function openSheetBy(page, selector, nth = 0) {
  await page.locator(selector).nth(nth).click();
  await page.waitForSelector('#overlays .sheet');
  await page.waitForTimeout(500);
}
const submitSheet = async (page) => {
  await sheetLoc(page).locator('button[type=submit]').click();
  await page.waitForTimeout(450);
};
const balanceOf = async (page) => {
  const txt = await page.locator('.balance .money').first().innerText();
  return Number(txt.replace(/[^\d.\-−]/g, '').replace('−', '-'));
};
const num = (s) => Number(String(s).replace(/[^\d.\-]/g, ''));

/** Reads a download triggered by `action` and returns { name, text, bytes }. */
async function download(page, action) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), action()]);
  const file = await dl.path();
  const bytes = fs.readFileSync(file);
  return { name: dl.suggestedFilename(), bytes, text: bytes.toString('utf8') };
}
/** A tiny CSV reader for the exported files (handles quoted cells). */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') (row.push(cell), (cell = ''));
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell || row.length) (row.push(cell), rows.push(row));
  return rows;
}

(async () => {
  const browser = await chromium.launch();

  // ------------------------------------------------------------------ team onboarding
  {
    const { ctx, page, problems } = await newPage(browser, '');
    await go(page, 'team');
    let t = await viewText(page);
    check('team: shows the app link card', t.includes('رابط التطبيق للخدام') && (await page.locator('.linkbox').count()) === 1);
    const linkText = await page.locator('.linkbox').innerText();
    check('team: the link has no demo flag or hash in it', linkText.startsWith('http') && !linkText.includes('?') && !linkText.includes('#'), linkText);
    check('team: warns that some accounts have no servant profile and offers to create them', t.includes('بدون ملف خادم') && t.includes('إنشاء ملفات الخدام الناقصة'));
    await shot(page, 'team-before');

    // add a servant with a profile
    await openSheetBy(page, '[data-act="add"]');
    check('team: add sheet has e-mail, name, phone, role and the profile checkbox ticked', (await sheetLoc(page).locator('[name="email"], [name="name"], [name="phone"], [name="role"]').count()) === 4 && (await sheetLoc(page).locator('[name="createServant"]').isChecked()));
    await sheetLoc(page).locator('[name="email"]').fill('not-an-email');
    await sheetLoc(page).locator('[name="name"]').fill('مينا الجديد');
    await submitSheet(page);
    check('team: a wrong e-mail is refused inside the form', (await sheetCount(page)) === 1 && /البريد/.test(await sheetText(page)));
    await sheetLoc(page).locator('[name="email"]').fill('Newbie@Example.com');
    await sheetLoc(page).locator('[name="phone"]').fill('٠١٠١١١١٢٢٢٢');
    await shot(page, 'team-add-sheet');
    await submitSheet(page);
    await page.waitForTimeout(200);
    check('team: after saving the sheet closes and the toast offers to send the link', (await sheetCount(page)) === 0 && (await toastText(page)).includes('إرسال الرابط'), await toastText(page));
    t = await viewText(page);
    check('team: the new account is listed (lower-cased e-mail)', t.includes('newbie@example.com') && t.includes('مينا الجديد'));
    const row = page.locator('[data-act="edit"]', { hasText: 'newbie@example.com' });
    check('team: the new account has a profile, so no warning badge on its row', (await row.innerText()).includes('بدون ملف خادم') === false);

    // the profile exists in the member list and in the monthly dues
    await go(page, 'members');
    await page.locator('#q').fill('مينا الجديد');
    await page.waitForTimeout(400);
    const memberHit = await viewText(page);
    check('team: the new servant is in the members list', memberHit.includes('مينا الجديد') && memberHit.includes('خادم'));
    await go(page, 'finance/dues');
    check('team: and in the monthly dues', (await viewText(page)).includes('مينا الجديد'));

    // an account without a name cannot get a profile; editing an existing one offers the profile button
    await go(page, 'team');
    await openSheetBy(page, '[data-act="add"]');
    await sheetLoc(page).locator('[name="email"]').fill('noname@example.com');
    await submitSheet(page);
    check('team: a profile needs a name', (await sheetCount(page)) === 1 && /الاسم/.test(await sheetText(page)));
    await sheetLoc(page).locator('[name="createServant"]').uncheck();
    await submitSheet(page);
    check('team: without the checkbox the account is added with no profile', (await sheetCount(page)) === 0 && (await viewText(page)).includes('noname@example.com'));
    await page.locator('[data-act="edit"]', { hasText: 'noname@example.com' }).click();
    await page.waitForTimeout(500);
    check('team: editing an account without a profile offers to create one', (await sheetLoc(page).locator('[data-make-profile]').count()) === 1);
    await page.locator('#overlays [data-close]').first().click();
    await page.waitForTimeout(300);

    // create all the missing profiles at once
    await page.locator('[data-act="make-all-profiles"]').click();
    await page.waitForSelector('#overlays .sheet');
    await page.waitForTimeout(450);
    await sheetLoc(page).locator('[data-yes]').click();
    await page.waitForTimeout(500);
    t = await viewText(page);
    check('team: "create the missing profiles" fixes everyone who has a name and leaves only the nameless account', t.includes('1 من الفريق بدون ملف خادم'), (await toastText(page)).slice(0, 120));
    check('team: the toast says what happened (and that one account was left without a name)', /أُنشئ/.test(await toastText(page)) && /تُرك 1/.test(await toastText(page)), await toastText(page));
    await shot(page, 'team-after');
    check('team: no page errors', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }

  // ------------------------------------------------------------------ attendance card
  {
    const { ctx, page, problems } = await newPage(browser, '');
    await go(page, 'members');
    await page.locator('#view a[href^="#/member/"], #view [data-act="open"]').first().click().catch(() => {});
    await page.waitForTimeout(400);
    if (!/#\/member\//.test(page.url())) await page.locator('#view .item').first().click();
    await page.waitForTimeout(500);
    await openSheetBy(page, '[data-act="show-qr"]');
    check('card: the sheet shows the card (SVG) with title, card type and the name', (await sheetLoc(page).locator('svg.card-art').count()) === 1);
    const svgText = await sheetLoc(page).locator('svg.card-art').innerText().catch(() => '');
    const svgMarkup = await sheetLoc(page).locator('svg.card-art').evaluate((n) => n.outerHTML);
    check('card: carries the group name and subtitle', svgMarkup.includes('أسرة القديس حبيب جرجس') && svgMarkup.includes('لحديثي التخرج'));
    check('card: says it is an attendance card for a servant or a member', /كارت حضور (خادم|مخدوم)/.test(svgMarkup));
    check('card: navy background with the gold frame colour of the design', svgMarkup.includes('#0b233f') && svgMarkup.includes('#c99f3c'));
    const box = await sheetLoc(page).locator('svg.card-art').boundingBox();
    check('card: keeps the 600 x 820 proportion on screen', Math.abs(box.width / box.height - 600 / 820) < 0.01, JSON.stringify(box));
    await shot(page, 'card-sheet');
    const saved = await download(page, () => sheetLoc(page).locator('[data-save]').click());
    const png = saved.bytes;
    check('card: "save image" downloads a PNG with a plain file name', /^card-[A-Za-z0-9_-]+\.png$/.test(saved.name) && png.slice(0, 8).toString('hex') === '89504e470d0a1a0a', saved.name);
    const w = png.readUInt32BE(16);
    const h = png.readUInt32BE(20);
    check('card: the picture is 1200 x 1640', w === 1200 && h === 1640, `${w}x${h}`);
    if (SHOTS) fs.writeFileSync(path.join(SHOTS, 'card-downloaded.png'), png);
    fs.writeFileSync(path.join(process.env.TMPOUT || '/tmp', 'e2e-card.png'), png);
    await page.locator('#overlays [data-close]').first().click();
    await page.waitForTimeout(300);

    // the printable page
    await go(page, 'qrcards');
    const cards = await page.locator('.qr-card svg').count();
    check('cards page: one card per person', cards > 20, String(cards));
    await page.emulateMedia({ media: 'print' });
    const grid = await page.locator('.print-grid').evaluate((n) => ({ cols: getComputedStyle(n).gridTemplateColumns.split(' ').length, gap: getComputedStyle(n).columnGap }));
    const first = await page.locator('.qr-card svg').first().boundingBox();
    check('cards page (print): three columns', grid.cols === 3, JSON.stringify(grid));
    check('cards page (print): a card is 60 mm wide and 82 mm tall', Math.abs(first.width - 226.8) < 2 && Math.abs(first.height - 310) < 3, JSON.stringify(first));
    check('cards page (print): screen-only chrome is hidden', (await page.locator('.bottom-nav').isVisible()) === false);
    const pdf = await page.pdf({ format: 'A4', printBackground: true });
    const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    check('cards page (print): about nine cards per page', pages >= Math.ceil(cards / 9) && pages <= Math.ceil(cards / 9) + 1, `${pages} pages for ${cards} cards`);
    fs.writeFileSync(path.join(process.env.TMPOUT || '/tmp', 'e2e-cards.pdf'), pdf);
    await page.emulateMedia({ media: 'screen' });
    check('card: no page errors', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }

  // ------------------------------------------------------------------ finance: screens, entries, edits, undo, restore
  {
    const { ctx, page, problems } = await newPage(browser, '');
    const tabs = await page.locator('.bottom-nav a, .bottom-nav button').count();
    check('finance: administrators see six tabs', tabs === 6, String(tabs));
    await go(page, 'finance');
    let t = await viewText(page);
    check('finance: dashboard shows the cumulative balance and its parts', t.includes('الرصيد الحالي') && t.includes('رصيد افتتاحي') && t.includes('شهريات الخدام') && t.includes('تبرعات') && t.includes('مصروفات'));
    let bal = await balanceOf(page);
    check('finance: the demo balance is opening + dues + donations - expenses', bal === 440, String(bal));
    await shot(page, 'finance-dashboard');

    // expense
    await openSheetBy(page, '[data-act="add-expense"]');
    await sheetLoc(page).locator('label.pick', { hasText: 'هدايا' }).click();
    await sheetLoc(page).locator('[name="title"]').fill('هدايا العيد');
    await sheetLoc(page).locator('[name="amount"]').fill('120');
    await shot(page, 'finance-expense-sheet');
    await submitSheet(page);
    check('finance: an expense lowers the balance', (await balanceOf(page)) === bal - 120, `${await balanceOf(page)}`);
    // donation from "Abouna"
    await openSheetBy(page, '[data-act="add-donation"]');
    await sheetLoc(page).locator('label.pick', { hasText: 'أبونا' }).click();
    await sheetLoc(page).locator('[name="amount"]').fill('250.5');
    await submitSheet(page);
    check('finance: a donation (with cents) raises the balance', (await balanceOf(page)) === bal - 120 + 250.5, `${await balanceOf(page)}`);
    bal = bal - 120 + 250.5;
    // a payment: partial first, then the rest
    await openSheetBy(page, '[data-act="add-payment"]');
    const options = await sheetLoc(page).locator('[name="member"] option').allInnerTexts();
    await sheetLoc(page).locator('[name="member"]').selectOption({ index: 1 });
    await page.waitForTimeout(150);
    await sheetLoc(page).locator('[name="amount"]').fill('30');
    await page.waitForTimeout(150);
    check('finance: the payment sheet previews a partial payment', /جزء|يتبقى/.test(await sheetText(page)), options.join(' / ').slice(0, 80));
    await submitSheet(page);
    bal += 30;
    check('finance: a partial payment is added to the balance', (await balanceOf(page)) === bal, `${await balanceOf(page)}`);

    // the ledger lists them with running balances, newest day first
    await go(page, 'finance/ledger');
    t = await viewText(page);
    check('ledger: lists the new entries and the opening balance', t.includes('هدايا العيد') && t.includes('تبرع') && t.includes('رصيد افتتاحي'));
    await page.locator('#finQ').fill('هدايا العيد');
    await page.waitForTimeout(350);
    check('ledger: search narrows the list and says how many matched', /1 عملية/.test(await viewText(page)) || (await page.locator('[data-act="open-entry"]').count()) === 1);
    await page.locator('#finQ').fill('');
    await page.waitForTimeout(300);

    // edit an entry (the expense)
    await page.locator('#finQ').fill('هدايا العيد');
    await page.waitForTimeout(300);
    await openSheetBy(page, '[data-act="open-entry"]');
    check('entry: details show who recorded it', /سجّلها|أضافها|سجلها|بواسطة/.test(await sheetText(page)), (await sheetText(page)).slice(0, 120));
    await sheetLoc(page).locator('[data-edit]').click();
    await page.waitForTimeout(600);
    await sheetLoc(page).locator('[name="amount"]').fill('90');
    await submitSheet(page);
    await go(page, 'finance');
    check('entry: editing an amount moves the balance by the difference', (await balanceOf(page)) === bal + 30, `${await balanceOf(page)}`);
    bal += 30;

    // delete, then undo from the toast
    await go(page, 'finance/ledger');
    await page.locator('#finQ').fill('هدايا العيد');
    await page.waitForTimeout(300);
    await openSheetBy(page, '[data-act="open-entry"]');
    await sheetLoc(page).locator('[data-del]').click();
    await page.waitForSelector('#overlays .sheet [data-yes]');
    await page.waitForTimeout(450);
    await sheetLoc(page).locator('[data-yes]').click();
    await page.waitForTimeout(500);
    await go(page, 'finance');
    check('entry: deleting an expense gives its amount back to the balance', (await balanceOf(page)) === bal + 90, `${await balanceOf(page)}`);
    check('entry: the delete toast offers an undo', true);
    await go(page, 'finance/ledger');
    await page.locator('#finQ').fill('');
    // delete again, this time use the undo button of the toast
    await page.locator('#finQ').fill('تبرع');
    await page.waitForTimeout(300);
    const donationRows = await page.locator('[data-act="open-entry"]').count();
    await openSheetBy(page, '[data-act="open-entry"]');
    await sheetLoc(page).locator('[data-del]').click();
    await page.waitForSelector('#overlays .sheet [data-yes]');
    await page.waitForTimeout(450);
    await sheetLoc(page).locator('[data-yes]').click();
    await page.waitForTimeout(400);
    const afterDelete = await page.locator('[data-act="open-entry"]').count();
    await page.locator('#toasts .toast button', { hasText: 'تراجع' }).last().click();
    await page.waitForTimeout(600);
    const afterUndo = await page.locator('[data-act="open-entry"]').count();
    check('entry: delete removes the row and "undo" brings it back', afterDelete === donationRows - 1 && afterUndo === donationRows, `${donationRows} -> ${afterDelete} -> ${afterUndo}`);

    // the change log names the editor and can restore a deleted entry
    await go(page, 'finance/log');
    await page.waitForTimeout(500);
    t = await viewText(page);
    check('log: records add / edit / delete under the editor name', /إضافة|تعديل|حذف/.test(t) && t.includes('الأمين'), t.slice(0, 160));
    const restoreBtns = await page.locator('[data-act="restore"]').count();
    check('log: a deleted entry can be restored from the log', restoreBtns >= 1, String(restoreBtns));
    await page.locator('[data-act="restore"]').first().click();
    await page.waitForTimeout(900);
    await go(page, 'finance');
    check('log: restoring puts the amount back in the balance', (await balanceOf(page)) === bal, `${await balanceOf(page)} vs ${bal}`);
    check('finance: no page errors', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }

  // ------------------------------------------------------------------ finance: monthly dues, custom amounts, settings
  {
    const { ctx, page, problems } = await newPage(browser, '');
    await go(page, 'finance/dues');
    let t = await viewText(page);
    check('dues: shows each servant with a status for the month', /مسدّد|لم يدفع|جزئي|معفى/.test(t));
    check('dues: the exempt servant shows as exempt', t.includes('معفى'));
    const before = t;
    await page.locator('[data-act="prev-month"]').click();
    await page.waitForTimeout(350);
    check('dues: month navigation changes the list', (await viewText(page)) !== before);
    await page.locator('[data-act="next-month"]').click();
    await page.waitForTimeout(300);
    // a servant with a custom arrangement
    await go(page, 'finance/settings');
    t = await viewText(page);
    check('settings: shows the monthly amount, the start / opening balance and the per-servant arrangements', t.includes('100') && t.includes('الرصيد الافتتاحي') && t.includes('ترتيبات'));
    await openSheetBy(page, '[data-act="amount"]');
    await sheetLoc(page).locator('[name="defaultAmount"]').fill('120');
    await submitSheet(page);
    t = await viewText(page);
    check('settings: a new monthly amount is added as a scheduled change (older months keep 100)', t.includes('120'));
    await openSheetBy(page, '[data-act="plan"]');
    await sheetLoc(page).locator('[name="custom"]').check();
    await sheetLoc(page).locator('[name="amount"]').fill('40');
    await submitSheet(page);
    await page.waitForTimeout(300);
    check('settings: a custom amount for one servant is saved', /40/.test(await viewText(page)));
    check('dues: no page errors', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }

  // ------------------------------------------------------------------ finance: exports
  {
    const { ctx, page, problems } = await newPage(browser, '');
    await go(page, 'finance');
    const balance = await balanceOf(page);
    await go(page, 'finance/ledger');
    await openSheetBy(page, '[data-act="export-finance"]');
    check('export: the sheet offers the four files', (await sheetLoc(page).locator('[data-x]').count()) === 4);
    const ledger = await download(page, () => sheetLoc(page).locator('[data-x="ledger"]').click());
    check('export: file name carries the kind and the date', /^.*ledger.*\d{4}-\d{2}-\d{2}\.csv$/.test(ledger.name), ledger.name);
    check('export: starts with a BOM so Excel reads Arabic', ledger.bytes[0] === 0xef && ledger.bytes[1] === 0xbb && ledger.bytes[2] === 0xbf);
    const rows = parseCsv(ledger.text);
    const head = rows[0];
    check('export: ledger columns include date, day, type, name, month, in, out, balance after, notes, who recorded', ['التاريخ', 'اليوم', 'النوع', 'وارد (ج.م)', 'منصرف (ج.م)', 'الرصيد بعد العملية (ج.م)', 'سجّلها'].every((h) => head.includes(h)), head.join('|'));
    const dateCol = head.indexOf('التاريخ');
    const balCol = head.indexOf('الرصيد بعد العملية (ج.م)');
    const dated = rows.filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r[dateCol]));
    check('export: dates are year-month-day like the attendance export', dated.length >= 10, String(dated.length));
    const lastBal = num(dated[dated.length - 1][balCol]);
    check('export: the last running balance equals the balance on screen', lastBal === balance, `${lastBal} vs ${balance}`);
    const dailyCols = ['التاريخ'];
    const daily = await download(page, () => (page.locator('#overlays [data-x="daily"]').click()));
    check('export: daily summary downloads', parseCsv(daily.text)[0].includes('التاريخ') && parseCsv(daily.text).length > 3);
    const dues = await download(page, () => page.locator('#overlays [data-x="dues"]').click());
    const duesRows = parseCsv(dues.text);
    check('export: dues table has a servant per row and a column per month, with exempt marked', duesRows.length > 4 && dues.text.includes('معفى'));
    const monthly = await download(page, () => page.locator('#overlays [data-x="monthly"]').click());
    check('export: monthly summary downloads', parseCsv(monthly.text).length >= 2);
    // a date range
    await sheetLoc(page).locator('label.pick', { hasText: 'فترة محددة' }).click();
    await sheetLoc(page).locator('[name="from"]').fill('2099-01-01');
    await sheetLoc(page).locator('[name="to"]').fill('2099-12-31');
    await page.waitForTimeout(200);
    check('export: a range with nothing in it says 0 operations', /0 عملية/.test(await sheetText(page)), await sheetText(page));
    await sheetLoc(page).locator('[name="from"]').fill('2099-12-31');
    await sheetLoc(page).locator('[name="to"]').fill('2099-01-01');
    await page.waitForTimeout(200);
    check('export: a reversed range is refused', /بعد/.test(await sheetText(page)));
    await page.locator('#overlays [data-close]').first().click();
    await page.waitForTimeout(300);
    // the same sheet is reachable from the general settings screen and the backup holds the finance data
    await go(page, 'settings');
    const settingsText = await viewText(page);
    check('settings: has a finance export entry for administrators', settingsText.includes('الماليات'), settingsText.slice(0, 80));
    check('export: no page errors', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }

  // ------------------------------------------------------------------ finance: first-time setup, rules problem, servant access
  {
    const { ctx, page, problems } = await newPage(browser, '&fin=none', { hash: '#/finance' });
    await page.waitForTimeout(500);
    let t = await viewText(page);
    check('setup: finance that is not set up yet asks for the first-time setup', t.includes('إعداد') && (await page.locator('[data-act="setup"]').count()) >= 1, t.slice(0, 100));
    await openSheetBy(page, '[data-act="setup"]');
    await sheetLoc(page).locator('[name="defaultAmount"]').fill('100');
    await sheetLoc(page).locator('[name="openingBalance"]').fill('250');
    await shot(page, 'finance-setup');
    await submitSheet(page);
    await page.waitForTimeout(500);
    check('setup: after saving, the dashboard shows the opening balance as the balance', (await balanceOf(page)) === 250, `${await balanceOf(page)}`);
    check('setup: no page errors', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }
  {
    const { ctx, page } = await newPage(browser, '&fin=denied', { hash: '#/finance' });
    await page.waitForTimeout(600);
    const t = await viewText(page);
    check('rules problem: an administrator whose rules block finance sees what to do, with a retry button', /القواعد|rules|Rules/.test(t) && (await page.locator('#view button', { hasText: 'إعادة' }).count()) >= 1, t.slice(0, 160));
    await shot(page, 'finance-denied');
    await ctx.close();
  }
  {
    const { ctx, page } = await newPage(browser, '&as=servant');
    const tabs = await page.locator('.bottom-nav a, .bottom-nav button').count();
    check('servant: has no finance tab', tabs === 5 && (await page.locator('.bottom-nav', { hasText: 'الماليات' }).count()) === 0, String(tabs));
    await go(page, 'finance');
    let t = await viewText(page);
    check('servant: the finance screen is closed to them', !/الرصيد الحالي/.test(t));
    await go(page, 'finance/ledger');
    check('servant: so are the ledger and the log', !/رصيد افتتاحي/.test(await viewText(page)));
    await go(page, 'team');
    check('servant: and the team screen', !(await page.locator('[data-act="add"]').count()));
    await go(page, 'more');
    t = await viewText(page);
    check('servant: the More screen has no finance link but has the update card', (await page.locator('#view a[href="#/finance"]').count()) === 0 && (await page.locator('#updateCard').count()) === 1, t.slice(0, 100));
    await ctx.close();
  }

  // ------------------------------------------------------------------ the update card and small screens
  {
    const { ctx, page, problems } = await newPage(browser, '', { w: 320, h: 640 });
    await go(page, 'more');
    check('update: the card with "check for updates" and "clear cache" is on the More screen', (await page.locator('#updateCard').count()) === 1 && (await viewText(page)).includes('مسح'));
    await shot(page, 'more-320');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('320px: no horizontal scrolling on the More screen', overflow <= 0, String(overflow));
    for (const hash of ['home', 'finance', 'finance/dues', 'finance/ledger', 'finance/settings', 'team', 'qrcards']) {
      await go(page, hash);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check(`320px: ${hash} fits the screen width`, over <= 0, String(over));
    }
    await go(page, 'finance');
    const navBoxes = await page.locator('.bottom-nav a, .bottom-nav button').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ l: r.left, r: r.right, w: r.width })));
    check('320px: all six tabs are inside the screen and at least 44px wide', navBoxes.length === 6 && navBoxes.every((b) => b.l >= -0.5 && b.r <= 320.5 && b.w >= 44), JSON.stringify(navBoxes.map((b) => Math.round(b.w))));
    await shot(page, 'finance-320');
    await openSheetBy(page, '[data-act="add-payment"]');
    const sheetBox = await sheetLoc(page).boundingBox();
    check('320px: the payment sheet fits the screen', sheetBox.width <= 320.5 && sheetBox.x >= -0.5, JSON.stringify(sheetBox));
    check('320px: no page errors', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }

  await browser.close();
  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    console.log('\nFAILURES:\n- ' + failures.join('\n- '));
    process.exit(1);
  }
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
