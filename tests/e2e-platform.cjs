// Browser checks for the platform, against the demo backend (no Firebase, no network):
//   the identity of a service (name, card lines, logo), the logo picker, the neutral platform name on the full-screen pages,
//   moving people to another service, the owner's check that completes the login index, the pause button and the
//   "under repair" screen, choosing between two services, creating a service, and what other people can see.
// Needs Playwright (a developer tool). Run:  node scripts/serve.mjs 5531  then  BASE=http://localhost:5531 node tests/e2e-platform.cjs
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

async function newPage(browser, query, { w = 390, h = 844 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: 'ar-EG', timezoneId: 'Africa/Cairo', acceptDownloads: true });
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push('console: ' + m.text()));
  await page.goto(`${BASE}/?demo${query}`, { waitUntil: 'load' });
  await page.waitForSelector('.bottom-nav', { timeout: 8000 });
  return { ctx, page, problems };
}

const go = async (page, hash) => {
  await page.evaluate((h) => (location.hash = '#/' + h), hash);
  await page.waitForTimeout(350);
};
const sheetLoc = (page) => page.locator('#overlays .sheet').last();
async function openSheetBy(page, selector, nth = 0) {
  await page.locator(selector).nth(nth).click();
  await page.waitForSelector('#overlays .sheet');
  await page.waitForTimeout(500);
}
const submitSheet = async (page) => {
  await sheetLoc(page).locator('button[type=submit]').click();
  await page.waitForTimeout(450);
};
const fieldError = (scope, name) => scope.locator(`.field:has([name="${name}"]) .err`);

/** A full-screen state (sign-in, "not added", "under repair") has no tabs, so the usual wait for the tabs would never end. */
async function newGate(browser, query, { w = 390, h = 844 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: 'ar-EG', timezoneId: 'Africa/Cairo' });
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push('console: ' + m.text()));
  await page.goto(`${BASE}/?demo${query}`, { waitUntil: 'load' });
  await page.waitForSelector('.full h2', { timeout: 8000 });
  return { ctx, page, problems };
}

/** Signs in as another demo account without reloading (what a second person on another device would be). */
const switchTo = async (page, who) => {
  await page.evaluate((k) => window.__app.backend.demoSwitchUser(k), who);
  await page.waitForTimeout(600);
};

// ---------- pictures made inside the browser (no files to keep in the repository) ----------
/** A big, noisy picture that cannot be stored as it is: the shrinking has to fall back to smaller sizes and other formats. */
const noisyPicture = (page) =>
  page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 3000;
    c.height = 2000;
    const g = c.getContext('2d');
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 6000; i++) {
      g.fillStyle = `rgb(${(rnd() * 255) | 0},${(rnd() * 255) | 0},${(rnd() * 255) | 0})`;
      g.fillRect(rnd() * 3000, rnd() * 2000, 10 + rnd() * 90, 10 + rnd() * 90);
    }
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  });

/** A simple wide logo: a gold disc on a transparent background (the usual kind of logo). */
const discPicture = (page) =>
  page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 800;
    c.height = 600;
    const g = c.getContext('2d');
    g.fillStyle = '#d4a017';
    g.beginPath();
    g.arc(400, 300, 280, 0, Math.PI * 2);
    g.fill();
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  });

const fileOf = (b64, name = 'logo.png', mimeType = 'image/png') => ({ name, mimeType, buffer: Buffer.from(b64, 'base64') });

/** Facts about a data address: its type, length, size in pixels and the alpha of the corner and of the centre. */
const inspect = (page, url) =>
  page.evaluate(async (u) => {
    const img = new Image();
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = () => rej(new Error('cannot decode'));
      img.src = u;
    });
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const alpha = (x, y) => g.getImageData(x, y, 1, 1).data[3];
    return {
      type: /^data:([^;]+);/.exec(u)?.[1],
      chars: u.length,
      w: img.naturalWidth,
      h: img.naturalHeight,
      corner: alpha(0, 0),
      centre: alpha(c.width >> 1, c.height >> 1),
    };
  }, url);

const previewSrc = (page) => sheetLoc(page).locator('[data-logo-preview]').getAttribute('src');
async function waitForPreviewChange(page, before) {
  await page.waitForFunction(
    ([sel, old]) => {
      const sheets = document.querySelectorAll('#overlays .sheet');
      const img = sheets[sheets.length - 1]?.querySelector(sel);
      return img && img.getAttribute('src') !== old;
    },
    ['[data-logo-preview]', before],
    { timeout: 20000 },
  );
}

(async () => {
  const browser = await chromium.launch();
  const MAX_LOGO_CHARS = 150000;

  // =====================================================================================================================
  // 1. The owner changes the name, the card lines and the logo of a service he has not opened
  // =====================================================================================================================
  {
    const { ctx, page, problems } = await newPage(browser, '&as=owner');
    const card = page.locator('.svc[data-service="primary-4-girls"]');
    await card.waitFor();
    await openSheetBy(page, '.svc[data-service="primary-4-girls"] [data-act="edit"]');
    const sheet = sheetLoc(page);
    check('edit sheet: it has the logo picker, the name and both card lines', (await sheet.locator('[data-logo-file]').count()) === 1 && (await sheet.locator('[name=name]').count()) === 1 && (await sheet.locator('[name=cardTitle]').count()) === 1 && (await sheet.locator('[name=cardSubtitle]').count()) === 1);
    check('edit sheet: the current name and card lines are filled in', (await sheet.locator('[name=cardTitle]').inputValue()) === 'الصف الرابع الابتدائي' && (await sheet.locator('[name=cardSubtitle]').inputValue()) === 'بنات');
    const first = await previewSrc(page);
    check('edit sheet: a service without a logo shows the app\'s own logo and no reset button', /icons\/icon-192\.png$/.test(first) && (await sheet.locator('[data-logo-reset]').isHidden()));
    await shot(page, 'platform-edit-sheet');

    // a file that is not a picture is refused with a message, nothing changes
    await sheet.locator('[data-logo-file]').setInputFiles(fileOf(Buffer.from('hello').toString('base64'), 'note.txt', 'text/plain'));
    await page.waitForTimeout(300);
    check('a text file is refused with a message and the preview stays', (await sheet.locator('[data-logo-err]').isVisible()) && /صورة/.test(await sheet.locator('[data-logo-err]').innerText()) && (await previewSrc(page)) === first);
    await sheet.locator('[data-logo-file]').setInputFiles(fileOf(Buffer.from('not really a picture').toString('base64'), 'broken.png', 'image/png'));
    await page.waitForTimeout(500);
    check('a damaged picture is refused with a message', (await sheet.locator('[data-logo-err]').isVisible()) && /تعذّر قراءة/.test(await sheet.locator('[data-logo-err]').innerText()) && (await previewSrc(page)) === first);

    // a big noisy photo is shrunk until it fits the limit
    const noisy = await noisyPicture(page);
    await sheet.locator('[data-logo-file]').setInputFiles(fileOf(noisy, 'photo.png'));
    await waitForPreviewChange(page, first);
    const big = await previewSrc(page);
    const bigInfo = await inspect(page, big);
    check('a big photo is shrunk to a small square that the rules accept', bigInfo.chars <= MAX_LOGO_CHARS && bigInfo.w === bigInfo.h && bigInfo.w <= 320 && ['image/png', 'image/jpeg', 'image/webp'].includes(bigInfo.type), JSON.stringify(bigInfo));
    check('the error message of a refused file is cleared by the next good pick', await sheet.locator('[data-logo-err]').isHidden());
    check('after a pick the reset button appears', await sheet.locator('[data-logo-reset]').isVisible());

    // a wide logo with a transparent background keeps its transparency and becomes a square
    const disc = await discPicture(page);
    await sheet.locator('[data-logo-file]').setInputFiles(fileOf(disc, 'disc.png'));
    await waitForPreviewChange(page, big);
    const logoUrl = await previewSrc(page);
    const info = await inspect(page, logoUrl);
    check('a simple logo stays a PNG with its transparent margins, as a square', info.type === 'image/png' && info.w === info.h && info.corner === 0 && info.centre === 255 && info.chars < 20000, JSON.stringify(info));

    await sheet.locator('[name=name]').fill('خدمة الرابعة (بعد التعديل)');
    await sheet.locator('[name=cardTitle]').fill('رابعة ابتدائي');
    await sheet.locator('[name=cardSubtitle]').fill('بنات - فوج 2');
    await submitSheet(page);
    check('saving closes the sheet and the list shows the new name', (await page.locator('#overlays .sheet').count()) === 0 && /بعد التعديل/.test(await card.innerText()));

    // the same sheet again: the stored logo is read back and shown
    await openSheetBy(page, '.svc[data-service="primary-4-girls"] [data-act="edit"]');
    await waitForPreviewChange(page, 'icons/icon-192.png').catch(() => {});
    check('reopening the sheet shows the stored logo and the reset button', (await previewSrc(page)) === logoUrl && (await sheetLoc(page).locator('[data-logo-reset]').isVisible()));
    await sheetLoc(page).locator('[data-close]').first().click();
    await page.waitForTimeout(300);

    // inside the service: the top bar, the title and the card use the new identity
    await page.locator('.svc[data-service="primary-4-girls"] [data-act="open"]').click();
    await page.waitForSelector('#ownerBar:not([hidden])');
    await page.waitForTimeout(500);
    check('the top bar shows the logo of the open service', (await page.locator('#brandLogo').getAttribute('src')) === logoUrl);
    check('the page title carries the service name', /بعد التعديل/.test(await page.title()));
    await shot(page, 'platform-inside-4');

    await go(page, 'members');
    await page.locator('#view a.item').first().click();
    await page.waitForSelector('[data-act="show-qr"]');
    await page.locator('[data-act="show-qr"]').click();
    await page.waitForSelector('.qr-preview svg');
    await page.waitForTimeout(500);
    const svgFacts = await page.evaluate(() => {
      const svg = document.querySelector('.qr-preview svg');
      return { image: svg.querySelector('image')?.getAttribute('href') || '', texts: [...svg.querySelectorAll('text')].map((t) => t.textContent) };
    });
    check('the card shows the service logo (one short in-memory address, not the long one)', /^blob:/.test(svgFacts.image), svgFacts.image.slice(0, 40));
    check('the card shows the two lines of its service', svgFacts.texts.includes('رابعة ابتدائي') && svgFacts.texts.includes('بنات - فوج 2'), JSON.stringify(svgFacts.texts));
    await shot(page, 'platform-card-with-logo');

    // the picture the card is drawn with (the one people save or share) is the service logo as well
    const pixels = await page.evaluate(async (u) => {
      const { cardCanvas } = await import('/js/ui/qr.js');
      const member = { id: 'x', name: 'اختبار', kind: 'member', qr: 'ABCDEFGH2345', phone: '' };
      const config = { qrPrefix: 'HG', card: { title: 'ت', subtitle: 'ف' }, logo: u };
      const withLogo = await cardCanvas(member, config, { scale: 1 });
      const without = await cardCanvas(member, { ...config, logo: null }, { scale: 1 });
      const at = (cv) => [...cv.getContext('2d').getImageData(300, 112, 1, 1).data];
      return { withLogo: at(withLogo), without: at(without) };
    }, logoUrl);
    check('the saved card picture draws the service logo (gold disc) at the logo spot, the default one otherwise', pixels.withLogo[0] > 180 && pixels.withLogo[2] < 80 && JSON.stringify(pixels.withLogo) !== JSON.stringify(pixels.without), JSON.stringify(pixels));
    await page.locator('#overlays [data-close]').first().click();

    // back to the owner's page: the logo goes away again
    await page.locator('[data-act="leave-service"]').click();
    await page.waitForSelector('.svc');
    await page.waitForTimeout(300);
    check('outside a service the top bar shows the app\'s own logo', /icons\/icon-192\.png$/.test(await page.locator('#brandLogo').getAttribute('src')));

    // removing the logo
    await openSheetBy(page, '.svc[data-service="primary-4-girls"] [data-act="edit"]');
    await page.waitForFunction(() => document.querySelector('#overlays .sheet [data-logo-preview]')?.getAttribute('src')?.startsWith('data:'), null, { timeout: 5000 }).catch(() => {});
    await sheetLoc(page).locator('[data-logo-reset]').click();
    check('"back to the default logo" shows the app\'s logo in the preview and hides the button', /icons\/icon-192\.png$/.test(await previewSrc(page)) && (await sheetLoc(page).locator('[data-logo-reset]').isHidden()));
    await submitSheet(page);
    await page.locator('.svc[data-service="primary-4-girls"] [data-act="open"]').click();
    await page.waitForSelector('#ownerBar:not([hidden])');
    await page.waitForTimeout(400);
    check('after the reset the service shows the app\'s logo again', /icons\/icon-192\.png$/.test(await page.locator('#brandLogo').getAttribute('src')));
    check('owner flow: no page errors', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }

  // =====================================================================================================================
  // 2. A new service made with a logo and without card lines
  // =====================================================================================================================
  {
    const { ctx, page, problems } = await newPage(browser, '&as=owner');
    await page.locator('.svc').first().waitFor();
    await openSheetBy(page, '[data-act="new"]');
    const sheet = sheetLoc(page);
    check('new service sheet: it has the logo picker', (await sheet.locator('[data-logo-file]').count()) === 1);
    const disc = await discPicture(page);
    await sheet.locator('[data-logo-file]').setInputFiles(fileOf(disc, 'disc.png'));
    await waitForPreviewChange(page, 'icons/icon-192.png');
    const logoUrl = await previewSrc(page);
    await sheet.locator('[name=name]').fill('خدمة السادس الابتدائي');
    await sheet.locator('[name=id]').fill('primary-6');
    await submitSheet(page);
    check('the new service appears in the list', (await page.locator('.svc[data-service="primary-6"]').count()) === 1);
    await page.locator('.svc[data-service="primary-6"] [data-act="open"]').click();
    await page.waitForSelector('#ownerBar:not([hidden])');
    await page.waitForTimeout(600);
    check('the new service shows its logo in the top bar', (await page.locator('#brandLogo').getAttribute('src')) === logoUrl);
    await go(page, 'members');
    check('a new service starts empty (its own data, nobody else\'s)', (await page.locator('#view a.item').count()) === 0);
    check('new service: no page errors', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }

  // =====================================================================================================================
  // 3. The administrator of a service edits its identity from the settings screen
  // =====================================================================================================================
  {
    const { ctx, page, problems } = await newPage(browser, '&as=admin4');
    await go(page, 'settings');
    await page.waitForSelector('form[data-form="prefs"]');
    const form = page.locator('form[data-form="prefs"]');
    check('settings: name, both card lines and the logo picker are there', (await form.locator('[name=name]').count()) === 1 && (await form.locator('[name=cardTitle]').inputValue()) === 'الصف الرابع الابتدائي' && (await form.locator('[name=cardSubtitle]').inputValue()) === 'بنات' && (await form.locator('[data-logo-file]').count()) === 1);
    await shot(page, 'platform-settings');
    await form.locator('[name=name]').fill('');
    await form.locator('button[type=submit]').click();
    await page.waitForTimeout(300);
    check('settings: an empty name is refused with a message under the field', (await form.locator('.field.invalid').count()) === 1 && (await form.locator('.field.invalid .err').innerText()).length > 3);
    await go(page, 'home');
    check('settings: the refused empty name was not saved (the home page still carries the old name)', (await page.locator('#title').innerText()) === 'خدمة الصف الرابع الابتدائي - بنات', await page.locator('#title').innerText());
    await go(page, 'settings');
    await page.waitForSelector('form[data-form="prefs"]');

    const disc = await discPicture(page);
    await form.locator('[data-logo-file]').setInputFiles(fileOf(disc, 'disc.png'));
    await page.waitForFunction(() => !document.querySelector('[data-logo-preview]').getAttribute('src').endsWith('icon-192.png'), null, { timeout: 10000 });
    const logoUrl = await form.locator('[data-logo-preview]').getAttribute('src');
    await form.locator('[name=name]').fill('خدمة الصف الرابع - بنات');
    await form.locator('[name=cardSubtitle]').fill('بنات - أ');
    await form.locator('button[type=submit]').click();
    await page.waitForTimeout(500);
    check('settings: after saving the top bar logo is the new one (it is hidden on this page, where the back arrow sits)', (await page.locator('#brandLogo').getAttribute('src')) === logoUrl);
    await go(page, 'home');
    check('settings: the home page carries the new name', (await page.locator('#title').innerText()) === 'خدمة الصف الرابع - بنات', await page.locator('#title').innerText());
    check('settings: on the home page the new logo is visible in the top bar', (await page.locator('#brandLogo').isVisible()) && (await page.locator('#brandLogo').getAttribute('src')) === logoUrl);
    await go(page, 'more');
    await go(page, 'settings');
    await page.waitForSelector('form[data-form="prefs"]');
    check('settings: coming back shows what was saved', (await page.locator('form[data-form="prefs"] [name=cardSubtitle]').inputValue()) === 'بنات - أ' && (await page.locator('form[data-form="prefs"] [data-logo-preview]').getAttribute('src')) === logoUrl);
    check('settings flow: no page errors', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }

  // =====================================================================================================================
  // 4. Pages that belong to no single service use the neutral platform name
  // =====================================================================================================================
  {
    const { ctx, page, problems } = await newPage(browser, '&as=owner');
    await page.locator('.svc').first().waitFor();
    check('the owner\'s page has the platform name in the tab title', /منصة الخدمات/.test(await page.title()), await page.title());
    await go(page, 'account');
    await page.locator('[data-act="logout"]').click();
    await page.waitForSelector('.full h1');
    check('the sign-in page shows the platform name and the app\'s logo, not one service\'s', (await page.locator('.full h1').innerText()) === 'منصة الخدمات' && /icons\/icon-192\.png$/.test(await page.locator('.full .logo').getAttribute('src')));
    check('full-screen pages: no page errors', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }


  // =====================================================================================================================
  // 5. Moving people to another service (owner only)
  // =====================================================================================================================
  {
    const { ctx, page, problems } = await newPage(browser, '&as=owner');
    await page.locator('.svc[data-service="primary-4-girls"] [data-act="open"]').click();
    await page.waitForSelector('#ownerBar:not([hidden])');
    await go(page, 'more');
    check('More: the owner has the "move people" link', (await page.locator('a[href="#/transfer"]').count()) === 1);
    await page.locator('a[href="#/transfer"]').click();
    await page.waitForSelector('select[name="to"]');
    await page.waitForTimeout(400);

    const options = await page.locator('select[name="to"] option').evaluateAll((os) => os.map((o) => o.value));
    check('the target list holds the other services and not the open one', options.includes('primary-5-girls') && options.includes('habib-girgis') && !options.includes('primary-4-girls'), JSON.stringify(options));
    const rowIds = await page.locator('#tlist .pick-row input').evaluateAll((els) => els.map((e) => e.value));
    const rowNames = (await page.locator('#tlist .pick-row .item-title').allInnerTexts()).map((x) => x.trim());
    const total = rowIds.length;
    check('the plain members of the open service are listed', total > 5 && rowNames.length === total, String(total));
    check('nothing is ticked: the main button is disabled and says what to do', (await page.locator('[data-act="go"]').isDisabled()) && /اختر/.test(await page.locator('[data-act="go"]').innerText()));
    await shot(page, 'platform-transfer-empty');

    // search narrows the list and keeps the typing focus
    await page.locator('#q').fill(rowNames[0].split(/\s+/)[0]);
    await page.waitForTimeout(300);
    const narrowed = await page.locator('#tlist .pick-row').count();
    check('searching narrows the list', narrowed >= 1 && narrowed < total, `${narrowed} of ${total}`);
    check('the search box keeps the focus while the list is redrawn', await page.evaluate(() => document.activeElement?.id === 'q'));
    await page.locator('#q').fill('');
    await page.waitForTimeout(300);
    check('clearing the search brings the whole list back', (await page.locator('#tlist .pick-row').count()) === total);

    // ticking
    await page.locator('#tlist .pick-row').nth(0).locator('input').check();
    await page.locator('#tlist .pick-row').nth(1).locator('input').check();
    check('the count follows the ticks', /2/.test(await page.locator('#tbar').innerText()), await page.locator('#tbar').innerText());
    check('the main button still needs a target', await page.locator('[data-act="go"]').isDisabled());
    await page.locator('select[name="to"]').selectOption('primary-5-girls');
    await page.waitForTimeout(250);
    check('with people and a target the button is enabled and says how many', (await page.locator('[data-act="go"]').isEnabled()) && /مخدومان/.test(await page.locator('[data-act="go"]').innerText()), await page.locator('[data-act="go"]').innerText());
    await page.locator('[data-act="all"]').click();
    check('"select all" ticks everybody', (await page.locator('#tlist .pick-row input:checked').count()) === total);
    await page.locator('[data-act="none"]').click();
    check('"clear" unticks everybody and disables the main button', (await page.locator('#tlist .pick-row input:checked').count()) === 0 && (await page.locator('[data-act="go"]').isDisabled()));
    await page.locator('#tlist .pick-row').nth(0).locator('input').check();
    await page.locator('#tlist .pick-row').nth(1).locator('input').check();
    await shot(page, 'platform-transfer-picked');
    const movedIds = [rowIds[0], rowIds[1]];
    const movedNames = [rowNames[0], rowNames[1]];

    // moving: a confirmation first, then the result
    await page.locator('[data-act="go"]').click();
    await page.waitForSelector('#overlays .sheet');
    await page.waitForTimeout(450);
    const asked = await sheetLoc(page).innerText();
    check('a confirmation names the number and the target', /مخدومان/.test(asked) && /الخامس/.test(asked), asked.slice(0, 80));
    await sheetLoc(page).locator('[data-close]').first().click();
    await page.waitForTimeout(350);
    check('cancelling moves nobody', (await page.locator('#tlist .pick-row').count()) === total && (await page.locator('#tresult .banner').count()) === 0);
    await page.locator('[data-act="go"]').click();
    await page.waitForSelector('#overlays .sheet');
    await page.waitForTimeout(450);
    await sheetLoc(page).locator('[data-yes]').click();
    await page.waitForSelector('#tresult .banner.ok');
    await page.waitForTimeout(400);
    const said = await page.locator('#tresult').innerText();
    check('the result says how many moved and where', /تم نقل/.test(said) && /مخدومان/.test(said) && /الخامس/.test(said), said.slice(0, 80));
    const afterIds = await page.locator('#tlist .pick-row input').evaluateAll((els) => els.map((e) => e.value));
    check('the two are no longer offered here (they are marked moved)', afterIds.length === total - 2 && !afterIds.includes(movedIds[0]) && !afterIds.includes(movedIds[1]), `${afterIds.length} of ${total}`);
    check('the main button is back to "choose people"', await page.locator('[data-act="go"]').isDisabled());
    await shot(page, 'platform-transfer-done');

    // "open": into the new service, where the person is found under the same id, with a note about where it came from
    await page.locator('[data-act="open-target"]').click();
    await page.waitForTimeout(800);
    check('"open" leads into the target service', /الخامس/.test(await page.title()), await page.title());
    await go(page, `member/${movedIds[0]}`);
    await page.waitForTimeout(500);
    const there = await page.locator('#view').innerText();
    check('the new service has the person under the same id', (await page.locator('#title').innerText()).trim() === movedNames[0], await page.locator('#title').innerText());
    check('the new record says where the person came from', /نُقل من/.test(there) && /الرابع/.test(there), there.slice(0, 120));
    await shot(page, 'platform-transfer-new-profile');
    await go(page, 'members');
    const targetHrefs = await page.locator('#list a.item').evaluateAll((els) => els.map((e) => e.getAttribute('href')));
    check('both are in the members list of the new service', targetHrefs.includes(`#/member/${encodeURIComponent(movedIds[0])}`) && targetHrefs.includes(`#/member/${encodeURIComponent(movedIds[1])}`));

    // back in the old service they are marked moved, not deleted, and cannot be moved again from there
    await page.locator('[data-act="leave-service"]').click();
    await page.waitForSelector('.svc');
    await page.locator('.svc[data-service="primary-4-girls"] [data-act="open"]').click();
    await page.waitForSelector('#ownerBar:not([hidden])');
    await go(page, 'members');
    await page.locator('.chips .chip', { hasText: 'انتقلوا' }).click();
    await page.waitForTimeout(300);
    const oldHrefs = await page.locator('#list a.item').evaluateAll((els) => els.map((e) => e.getAttribute('href')));
    check('in the old service they are listed under "moved"', oldHrefs.includes(`#/member/${encodeURIComponent(movedIds[0])}`) && oldHrefs.includes(`#/member/${encodeURIComponent(movedIds[1])}`), JSON.stringify(oldHrefs));
    await go(page, `member/${movedIds[0]}`);
    await page.waitForTimeout(400);
    const old = await page.locator('#view').innerText();
    check('the old profile shows the move and keeps the person', /نُقل إلى/.test(old) && /الخامس/.test(old) && (await page.locator('#title').innerText()).trim() === movedNames[0], old.slice(0, 120));
    check('a moved person has no "move" button in the old service', (await page.locator('[data-act="transfer"]').count()) === 0);
    check('moving: no page errors so far', problems.length === 0, problems.join(' | '));

    // from the profile of somebody else: the "move" button arrives with that person already ticked
    await go(page, `member/${rowIds[2]}`);
    await page.waitForSelector('[data-act="transfer"]');
    await page.locator('[data-act="transfer"]').click();
    await page.waitForSelector('select[name="to"]');
    await page.waitForTimeout(400);
    check('from a profile: the person is already ticked', (await page.locator('#tlist .pick-row input:checked').count()) === 1 && /1/.test(await page.locator('#tbar').innerText()), await page.locator('#tbar').innerText());
    check('from a profile: the ticked person is the one whose profile it was', (await page.locator('#tlist .pick-row:has(input:checked) .item-title').innerText()).trim() === rowNames[2]);
    check('from a profile: the button says one person', /مخدوم واحد/.test(await page.locator('[data-act="go"]').innerText()) || (await page.locator('[data-act="go"]').isDisabled()));
    await page.setViewportSize({ width: 320, height: 700 });
    await page.waitForTimeout(300);
    check('the move screen fits a 320px phone', (await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0);
    await shot(page, 'platform-transfer-320');
    check('the move flow: no page errors', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }

  {
    // an administrator of a service has no way to move people
    const { ctx, page, problems } = await newPage(browser, '&as=admin4');
    await go(page, 'more');
    check('an administrator has no "move people" link', (await page.locator('a[href="#/transfer"]').count()) === 0);
    await go(page, 'members');
    await page.locator('#view a.item').first().click();
    await page.waitForSelector('[data-act="regen-qr"]');
    check('an administrator has no "move to another service" button on a profile', (await page.locator('[data-act="transfer"]').count()) === 0);
    await go(page, 'transfer');
    await page.waitForTimeout(400);
    const notice = await page.locator('#view').innerText();
    check('typing the address by hand shows the owner-only notice and no form', /لمالك المنصة/.test(notice) && (await page.locator('select[name="to"]').count()) === 0, notice.slice(0, 80));
    check('administrator: no page errors', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }

  // =====================================================================================================================
  // 6. The owner completes the login index (people added before the platform have no entry in it)
  // =====================================================================================================================
  {
    const { ctx, page, problems } = await newPage(browser, '&as=owner&index=none');
    await go(page, 'account');
    await page.waitForSelector('[data-act="rebuild-index"]');
    const staffCount = await page.evaluate(() => [...window.__app.backend._debug.services.values()].reduce((n, x) => n + x.cols.staff.size, 0));
    const indexSize = () => page.evaluate(() => [...window.__app.backend._debug.index.values()].reduce((n, m) => n + m.size, 0));
    check('the demo starts with an empty login index (that is what this page repairs)', (await indexSize()) === 0 && staffCount >= 7, String(staffCount));
    check('the account page offers the check and shows no result yet', (await page.locator('#idxResult').count()) === 0 && /فحص الفهرس/.test(await page.locator('[data-act="rebuild-index"]').innerText()));
    await shot(page, 'platform-index-before');
    await page.locator('[data-act="rebuild-index"]').click();
    await page.waitForSelector('#idxResult');
    await page.waitForTimeout(300);
    const said = await page.locator('#idxResult').innerText();
    check('it says how many entries it added', new RegExp(`أُضيف إلى الفهرس ${staffCount} أسطر`).test(said), said);
    check('it says how many people and services it looked at', new RegExp(`فُحص ${staffCount} أشخاص في 3 خدمات`).test(said), said);
    check('every team entry now has its login-index entry', (await indexSize()) === staffCount);
    check('the button is usable again', await page.locator('[data-act="rebuild-index"]').isEnabled());
    await shot(page, 'platform-index-done');
    await page.locator('[data-act="rebuild-index"]').click();
    await page.waitForFunction(() => /سليم/.test(document.querySelector('#idxResult')?.innerText || ''));
    check('a second check finds nothing to add', /لا ينقص أحد/.test(await page.locator('#idxResult').innerText()) && (await indexSize()) === staffCount);
    await page.setViewportSize({ width: 320, height: 700 });
    await page.waitForTimeout(250);
    check('the account page fits a 320px phone', (await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0);
    check('login-index check: no page errors', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }

  // =====================================================================================================================
  // 7. The pause button, the "under repair" screen and the way back
  // =====================================================================================================================
  {
    const { ctx, page, problems } = await newPage(browser, '&as=owner');
    const card = (id) => page.locator(`.svc[data-service="${id}"]`);
    check('the owner home lists the three services, all running', (await page.locator('.svc').count()) === 3 && (await page.locator('.svc.paused').count()) === 0);
    check('every card has open, team, edit and pause buttons', await page.locator('.svc').evaluateAll((els) => els.every((e) => ['open', 'team', 'edit', 'pause'].every((a) => e.querySelector(`[data-act="${a}"]`)))));
    await shot(page, 'platform-home');

    // cancelling changes nothing
    await openSheetBy(page, '.svc[data-service="primary-4-girls"] [data-act="pause"]');
    check('the pause sheet names the service and says what its people will see', /الرابع/.test(await sheetLoc(page).locator('h2').first().innerText()) && /تحت الإصلاح/.test(await sheetLoc(page).innerText()));
    await sheetLoc(page).locator('[data-close]').first().click();
    await page.waitForTimeout(350);
    check('cancelling the pause changes nothing', (await page.locator('.svc.paused').count()) === 0 && (await page.locator('#overlays .sheet').count()) === 0);

    // the fifth is paused with a note
    await openSheetBy(page, '.svc[data-service="primary-5-girls"] [data-act="pause"]');
    await sheetLoc(page).locator('[name=note]').fill('نحدّث كشوف الحضور، نعود غداً');
    await submitSheet(page);
    const c5 = card('primary-5-girls');
    check('the paused card says so, shows the note and offers a resume button instead', (await c5.evaluate((e) => e.classList.contains('paused'))) && /نحدّث كشوف/.test(await c5.innerText()) && (await c5.locator('[data-act="resume"]').count()) === 1 && (await c5.locator('[data-act="pause"]').count()) === 0);
    check('the other services keep running and the summary counts the paused one', (await page.locator('.svc.paused').count()) === 1 && /منها 1 متوقفة/.test(await page.locator('#view .hint').first().innerText()));
    await shot(page, 'platform-home-paused');

    // its administrator now sees "under repair" and nothing of the data
    await switchTo(page, 'admin5');
    await page.waitForSelector('.full h2');
    const gateText = await page.locator('.full').innerText();
    check('the administrator of a paused service sees "under repair" with the owner\'s note', /تحت الإصلاح/.test(gateText) && /نحدّث كشوف/.test(gateText), gateText.slice(0, 120));
    check('that screen carries the service\'s own name, has no tabs, and no data was loaded', /الخامس/.test(await page.locator('.full h1').innerText()) && (await page.locator('.bottom-nav').count()) === 0 && (await page.evaluate(() => window.__app.store.state.members.length)) === 0);
    await shot(page, 'platform-paused-gate');

    // the owner still works inside it
    await switchTo(page, 'owner');
    await page.waitForSelector('.svc');
    await page.locator('.svc[data-service="primary-5-girls"] [data-act="open"]').click();
    await page.waitForSelector('#ownerBar:not([hidden])');
    await page.waitForTimeout(500);
    check('the owner enters the paused service: the bar says it is paused and its data loads', /متوقفة الآن/.test(await page.locator('#ownerBar').innerText()) && (await page.evaluate(() => window.__app.store.state.members.length)) > 0);
    await page.locator('#ownerBar [data-act="leave-service"]').click();
    await page.waitForSelector('.svc');

    // resuming asks first, then the administrator is let in again
    await card('primary-5-girls').locator('[data-act="resume"]').click();
    await page.waitForSelector('#overlays .sheet');
    await page.waitForTimeout(450);
    await sheetLoc(page).locator('[data-yes]').click();
    await page.waitForTimeout(500);
    check('resuming brings the card back to running', (await page.locator('.svc.paused').count()) === 0 && (await card('primary-5-girls').locator('[data-act="pause"]').count()) === 1);
    await switchTo(page, 'admin5');
    await page.waitForSelector('.bottom-nav');
    check('after the resume the administrator is inside his service again', (await page.locator('.full').count()) === 0 && (await page.evaluate(() => window.__app.store.state.serviceId)) === 'primary-5-girls');

    // paused again, now with no note, and resumed "from another device": the waiting screen goes away by itself
    await switchTo(page, 'owner');
    await page.waitForSelector('.svc');
    await openSheetBy(page, '.svc[data-service="primary-4-girls"] [data-act="pause"]');
    await submitSheet(page);
    await switchTo(page, 'admin4');
    await page.waitForSelector('.full h2');
    check('without a note the default message is shown', /لإجراء صيانة/.test(await page.locator('.full').innerText()));
    await page.evaluate(() => {
      const d = window.__app.backend._debug;
      Object.assign(d.services.get('primary-4-girls').doc, { paused: false, pauseNote: '', pausedAt: null, pausedBy: '' });
      d.touch();
    });
    await page.waitForSelector('.bottom-nav', { timeout: 6000 });
    check('when the owner resumes elsewhere the waiting screen goes away by itself', (await page.locator('.full').count()) === 0 && (await page.evaluate(() => window.__app.store.state.serviceId)) === 'primary-4-girls');
    check('pause and resume: no page errors', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }

  // =====================================================================================================================
  // 8. A person who belongs to two services chooses one, and has a different role in each
  // =====================================================================================================================
  {
    const { ctx, page, problems } = await newPage(browser, '&as=owner');
    await page.evaluate(() => {
      const d = window.__app.backend._debug;
      d.services.get('primary-4-girls').cols.staff.set('admin5@demo.test', { id: 'admin5@demo.test', email: 'admin5@demo.test', name: 'أمين الخامس', role: 'servant', active: true, createdAt: 1 });
      d.index.get('admin5@demo.test').set('primary-4-girls', { email: 'admin5@demo.test', serviceId: 'primary-4-girls', updatedAt: 1, updatedBy: 'owner@demo.test' });
    });
    await switchTo(page, 'admin5');
    await page.waitForSelector('[data-act="choose"]');
    const choices = await page.locator('[data-act="choose"]').allInnerTexts();
    check('a person in two services is asked which one', choices.length === 2 && choices.some((t) => /الرابع/.test(t)) && choices.some((t) => /الخامس/.test(t)), JSON.stringify(choices));
    check('that screen is the neutral platform page, not one service\'s', /منصة الخدمات/.test(await page.locator('.full h1').innerText()));
    await shot(page, 'platform-choose');
    await page.locator('[data-act="choose"]', { hasText: 'الرابع' }).click();
    await page.waitForSelector('.bottom-nav');
    await page.waitForTimeout(500);
    check('in the fourth he is only a servant: no finance tab', (await page.locator('.bottom-nav a[href="#/finance"]').count()) === 0);
    await go(page, 'more');
    check('and More has no team link, but offers to switch service', (await page.locator('a[href="#/team"]').count()) === 0 && (await page.locator('[data-act="leave-service"]').count()) === 1);
    await page.locator('[data-act="leave-service"]').click();
    await page.waitForSelector('[data-act="choose"]');
    await page.locator('[data-act="choose"]', { hasText: 'الخامس' }).click();
    await page.waitForSelector('.bottom-nav');
    await page.waitForTimeout(500);
    check('in the fifth he is the administrator: the finance tab is there', (await page.locator('.bottom-nav a[href="#/finance"]').count()) === 1);
    check('and he sees only the fifth\'s people', await page.evaluate(() => window.__app.store.state.members.length > 0 && window.__app.store.state.members.every((m) => m.createdBy === 'admin5@demo.test')));
    check('choosing a service: no page errors', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }

  // =====================================================================================================================
  // 9. A new service: the form's mistakes, the first administrator, and the team added from inside
  // =====================================================================================================================
  {
    const { ctx, page, problems } = await newPage(browser, '&as=owner');
    await openSheetBy(page, '[data-act="new"]');
    const sheet = sheetLoc(page);
    await submitSheet(page);
    check('an empty form is refused with a message on the name and on the identifier', (await page.locator('#overlays .sheet').count()) === 1 && (await fieldError(sheet, 'name').isVisible()) && (await fieldError(sheet, 'id').isVisible()));
    await sheet.locator('[name=name]').fill('خدمة الصف السادس الابتدائي - بنات');
    await sheet.locator('[name=id]').fill('Primary 6!');
    await submitSheet(page);
    check('an identifier with capitals, spaces or symbols is refused', (await fieldError(sheet, 'id').isVisible()) && /إنجليزية/.test(await fieldError(sheet, 'id').innerText()));
    await sheet.locator('[name=id]').fill('primary-4-girls');
    await submitSheet(page);
    check('an identifier that belongs to another service is refused', /مستخدم/.test(await fieldError(sheet, 'id').innerText()));
    await sheet.locator('[name=id]').fill('primary-6-girls');
    await sheet.locator('[name=adminEmail]').fill('not-an-email');
    await submitSheet(page);
    check('a wrong e-mail for the first administrator is refused', /غير صحيح/.test(await fieldError(sheet, 'adminEmail').innerText()));
    check('nothing was created by the refused tries', (await page.evaluate(() => window.__app.backend._debug.services.has('primary-6-girls'))) === false);
    await sheet.locator('[name=cardSubtitle]').fill('بنات');
    await sheet.locator('[name=adminEmail]').fill('Boss6@Example.com');
    await sheet.locator('[name=adminName]').fill('أمين السادس');
    await submitSheet(page);
    check('a good form closes the sheet and the new card appears (four services now)', (await page.locator('#overlays .sheet').count()) === 0 && (await page.locator('.svc').count()) === 4 && (await page.locator('.svc[data-service="primary-6-girls"]').count()) === 1);
    const made = await page.evaluate(() => {
      const d = window.__app.backend._debug;
      const sv = d.services.get('primary-6-girls');
      return { doc: sv.doc, staff: [...sv.cols.staff.entries()].map(([key, x]) => [key, x.role]), index: [...(d.index.get('boss6@example.com')?.keys() || [])] };
    });
    check('it has its first administrator, lower-cased, with his login-index entry', JSON.stringify(made.staff) === JSON.stringify([['boss6@example.com', 'admin']]) && made.index.join() === 'primary-6-girls', JSON.stringify(made));
    check('an empty first card line defaults to the service name', made.doc.cardTitle === 'خدمة الصف السادس الابتدائي - بنات' && made.doc.cardSubtitle === 'بنات', JSON.stringify(made.doc));
    await shot(page, 'platform-home-four');

    await page.locator('#toasts .toast button', { hasText: 'فتحها' }).click();
    await page.waitForSelector('#ownerBar:not([hidden])');
    await page.waitForTimeout(500);
    check('"open" in the toast enters the new service, which starts empty', (await page.evaluate(() => window.__app.store.state.serviceId)) === 'primary-6-girls' && (await page.evaluate(() => window.__app.store.state.members.length)) === 0);

    // the owner adds the people of that service himself
    await go(page, 'team');
    check('the team page lists the first administrator', (await page.locator('#view').innerText()).includes('boss6@example.com'));
    await page.locator('[data-act="add"]').click();
    await page.waitForSelector('.sheet form#sf');
    await page.locator('#sf input[name="email"]').fill('Servant6@Example.com');
    await page.locator('#sf input[name="name"]').fill('خادمة السادس');
    await page.locator('button[type="submit"][form="sf"]').click();
    await page.waitForTimeout(600);
    check('the owner adds a servant e-mail from inside the service; it is listed in lower case', (await page.locator('#view').innerText()).includes('servant6@example.com'));
    check('the login index follows, and a servant profile was made for her', await page.evaluate(() => {
      const d = window.__app.backend._debug;
      return !!d.index.get('servant6@example.com')?.has('primary-6-girls') && window.__app.store.state.members.some((m) => m.kind === 'servant' && m.email === 'servant6@example.com');
    }));
    await shot(page, 'platform-new-service-team');
    check('creating a service: no page errors', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }

  // =====================================================================================================================
  // 10. What other people can see: an administrator of one service, and an account that is listed nowhere
  // =====================================================================================================================
  {
    const { ctx, page, problems } = await newPage(browser, '&as=admin4');
    await go(page, 'services');
    check('an administrator typing the owner\'s address ends up on his own home page', /#\/home$/.test(await page.evaluate(() => location.hash)) && (await page.locator('.svc').count()) === 0);
    check('he has no owner bar and no platform tabs', (await page.locator('#ownerBar:not([hidden])').count()) === 0 && (await page.locator('.bottom-nav a[href="#/services"]').count()) === 0);
    check('his page title carries his own service', /الرابع/.test(await page.title()), await page.title());
    const facts = await page.evaluate(() => {
      const s = window.__app.store.state;
      return { services: s.services.length, n: s.members.length, mine: s.members.every((m) => m.createdBy === 'admin4@demo.test'), owner: s.can.owner };
    });
    check('the store holds only his service: no list of services, only his people, no owner powers', facts.services === 0 && facts.n > 0 && facts.mine && facts.owner === false, JSON.stringify(facts));
    const attempt = await page.evaluate(() => window.__app.store.actions.openService('primary-5-girls'));
    check('he cannot open another service', attempt.ok === false);
    check('administrator: no page errors', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }
  {
    const { ctx, page, problems } = await newGate(browser, '&as=stranger');
    const text = await page.locator('.full').innerText();
    check('an account listed nowhere is told it is not added, with its e-mail to copy', /غير مضاف/.test(text) && /stranger@demo\.test/.test(text) && (await page.locator('[data-act="copy-email"]').count()) === 1, text.slice(0, 100));
    check('and that page is the neutral platform page', /منصة الخدمات/.test(await page.locator('.full h1').innerText()));
    await shot(page, 'platform-denied');
    check('unknown account: no page errors', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }

  // =====================================================================================================================
  // 11. The owner inside a service works as its administrator: an emergency edit and names uploaded from a file
  // =====================================================================================================================
  {
    const { ctx, page, problems } = await newPage(browser, '&as=owner');
    await page.locator('.svc[data-service="primary-4-girls"] [data-act="open"]').click();
    await page.waitForSelector('#ownerBar:not([hidden])');
    await page.waitForTimeout(500);
    check('inside a service the owner has every administrator tab, finance included', (await page.locator('.bottom-nav a[href="#/finance"]').count()) === 1);
    await go(page, 'more');
    check('and the administrator links of More: team, import, card printing, settings', (await page.locator('a[href="#/team"]').count()) === 1 && (await page.locator('a[href="#/members/import"]').count()) === 1 && (await page.locator('a[href="#/qrcards"]').count()) === 1 && (await page.locator('a[href="#/settings"]').count()) === 1);

    // an emergency edit of a person's record
    const id = await page.evaluate(() => window.__app.store.state.members.find((m) => m.kind === 'member').id);
    await go(page, `member/${id}/edit`);
    await page.waitForSelector('form[data-form="member"]');
    await page.locator('textarea[name="notes"]').fill('تعديل طارئ من مالك المنصة');
    await page.locator('form[data-form="member"] button[type="submit"]').click();
    await page.waitForTimeout(700);
    const edited = await page.evaluate((i) => {
      const m = window.__app.store.state.byId.get(i);
      return { notes: m.notes, by: m.updatedBy };
    }, id);
    check('an emergency edit by the owner is saved and stamped with his e-mail', edited.notes === 'تعديل طارئ من مالك المنصة' && edited.by === 'owner@demo.test', JSON.stringify(edited));

    // names uploaded from a file
    await go(page, 'members/import');
    const csv = '﻿الاسم;الموبايل;المنطقة\r\nوليم نبيل;01155555555;المعادي\r\nإيرين سمير;01166666666;الهرم\r\n';
    const before = await page.evaluate(() => window.__app.store.state.members.length);
    await page.locator('input[type="file"][data-ch="file"]').setInputFiles({ name: 'names.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') });
    await page.waitForTimeout(500);
    check('the import preview counts the ready rows', /2\s*جاهز/.test(await page.locator('#view').innerText()), (await page.locator('#view').innerText()).slice(0, 120));
    await page.locator('[data-act="confirm"]').click();
    await page.waitForTimeout(700);
    const after = await page.evaluate(() => {
      const s = window.__app.store.state;
      return { n: s.members.length, by: s.members.filter((m) => m.name === 'وليم نبيل' || m.name === 'إيرين سمير').map((m) => m.createdBy) };
    });
    check('names uploaded from a file by the owner land in the open service, under his name', after.n === before + 2 && after.by.length === 2 && after.by.every((b) => b === 'owner@demo.test'), JSON.stringify(after));
    await page.locator('#ownerBar [data-act="leave-service"]').click();
    await page.waitForSelector('.svc');
    check('the other services did not receive them', (await page.evaluate(() => [...window.__app.backend._debug.services.get('primary-5-girls').cols.members.values()].some((m) => m.name === 'وليم نبيل'))) === false);
    check('owner inside a service: no page errors', problems.length === 0, problems.join(' | '));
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
