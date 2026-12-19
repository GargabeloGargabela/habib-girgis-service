// Offline / PWA checks: installs the service worker, goes offline, reloads, then simulates new releases and
// checks the update prompt, the automatic update on start, the "clear cache" button and the rescue page.
// Works on a temporary COPY of the project, so your files are never touched.
// Optional developer tool - needs Playwright (see tests/e2e.cjs).   Run:  node tests/e2e-offline.cjs
const { chromium } = require('playwright');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = Number(process.env.PORT || 5199);
const BASE = `http://localhost:${PORT}`;
let passed = 0;
const failures = [];
const check = (name, ok, extra = '') => {
  if (ok) passed++;
  else failures.push(`${name} ${extra}`);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + extra}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hg-offline-'));
  fs.cpSync(path.resolve(__dirname, '..'), tmp, { recursive: true, filter: (src) => !/node_modules|[\\/]\.git([\\/]|$)/.test(src) });
  const stamp = () => execFileSync('node', ['scripts/stamp.mjs'], { cwd: tmp, encoding: 'utf8' });
  console.log(stamp().trim());
  const server = spawn('node', ['scripts/serve.mjs', String(PORT)], { cwd: tmp, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) {
    try {
      if ((await fetch(BASE + '/')).ok) break;
    } catch (_) {
      await sleep(150);
    }
  }

  const browser = await chromium.launch();
  try {
    // ---- static: the stamped list covers every shipped file
    const sw = fs.readFileSync(path.join(tmp, 'public/sw.js'), 'utf8');
    const listed = JSON.parse(/const PRECACHE = (\[[\s\S]*?\]);/.exec(sw)[1]);
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    const shipped = walk(path.join(tmp, 'public')).map((f) => './' + path.relative(path.join(tmp, 'public'), f).split(path.sep).join('/')).filter((f) => f !== './sw.js' && f !== './reset.html');
    const missing = shipped.filter((f) => !listed.includes(f));
    check('every shipped file is in the offline list', missing.length === 0, missing.join(', '));
    check('the rescue page is never stored for offline use', !listed.includes('./reset.html') && fs.existsSync(path.join(tmp, 'public/reset.html')));
    check('the offline list includes the app entry points', ['./index.html', './js/main.js', './css/app.css', './manifest.webmanifest', './icons/icon-192.png'].every((f) => listed.includes(f)));

    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar-EG' });
    const page = await ctx.newPage();
    const problems = [];
    page.on('pageerror', (e) => problems.push(e.message));

    // ---- first visit, online
    await page.goto(`${BASE}/?demo`, { waitUntil: 'load' });
    await page.waitForSelector('.bottom-nav');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await sleep(800);
    const cacheInfo = await page.evaluate(async () => {
      const names = await caches.keys();
      const shell = names.find((n) => n.startsWith('shell-'));
      return { names, count: shell ? (await (await caches.open(shell)).keys()).length : 0 };
    });
    check('service worker installed a versioned shell cache', cacheInfo.count >= 40 && !cacheInfo.names.includes('shell-dev'), JSON.stringify(cacheInfo));
    const firstBuild = await page.evaluate(() => import('./js/build.js').then((m) => m.BUILD.id));

    // ---- offline reload
    await ctx.setOffline(true);
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.bottom-nav', { timeout: 8000 });
    check('the app reloads and renders with no connection', (await page.locator('#view').innerText()).includes('أهلاً'));
    await page.goto(`${BASE}/?demo#/members`, { waitUntil: 'load' });
    await page.waitForSelector('.bottom-nav', { timeout: 8000 });
    await sleep(300);
    check('a deep link works offline too', (await page.locator('#title').innerText()).includes('المخدومون'));
    await page.evaluate(() => (location.hash = '#/attendance'));
    await sleep(300);
    await page.locator('[data-act="mark"]').first().click();
    await sleep(300);
    check('attendance can be recorded while offline', /\d+\s*حاضر من/.test(await page.locator('#view').innerText()));
    const icon = await page.evaluate(async () => (await fetch('icons/icon-192.png')).status);
    check('icons are served from the cache offline', icon === 200);
    await ctx.setOffline(false);

    const buildId = () => page.evaluate(() => import('./js/build.js').then((m) => m.BUILD.id));
    const registrationUpdate = () => page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());

    // ---- a new release: the page offers an update (banner and the "More" card), then reloads into it
    fs.appendFileSync(path.join(tmp, 'public/js/lib/labels.js'), '\n// release 2\n');
    console.log(stamp().trim());
    await page.evaluate(() => (location.hash = '#/more'));
    await page.waitForSelector('#updateCard');
    check('the "More" screen always shows the update and clear-cache buttons', (await page.locator('#updateCard [data-act="update-now"]').count()) === 1 && (await page.locator('#updateCard [data-act="clear-cache"]').count()) === 1);
    await registrationUpdate();
    await page.waitForSelector('[data-act="apply-update"]', { timeout: 10000 }).catch(() => {});
    check('a new release shows the "update now" banner', (await page.locator('[data-act="apply-update"]').count()) > 0);
    check('the update card highlights the waiting release', (await page.locator('#updateCard.has-update').count()) === 1 && /تحديث الآن/.test(await page.locator('#updateCard').innerText()));
    await Promise.all([page.waitForNavigation({ timeout: 10000 }).catch(() => {}), page.locator('#updateCard [data-act="update-now"]').click()]);
    await page.waitForSelector('.bottom-nav', { timeout: 8000 });
    await sleep(600);
    const secondBuild = await buildId();
    check('after updating, the app runs the new release', !!secondBuild && secondBuild !== firstBuild, `${firstBuild} -> ${secondBuild}`);
    const names = await page.evaluate(() => caches.keys());
    check('the old release cache is removed', names.filter((n) => n.startsWith('shell-')).length === 1, JSON.stringify(names));

    // ---- a release that was downloaded but never applied is applied by itself the next time the app opens
    fs.appendFileSync(path.join(tmp, 'public/js/lib/labels.js'), '\n// release 3\n');
    console.log(stamp().trim());
    await registrationUpdate();
    for (let i = 0; i < 40 && !(await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()).waiting)); i++) await sleep(250);
    await page.reload({ waitUntil: 'load' });
    let thirdBuild = '';
    for (let i = 0; i < 40 && (!thirdBuild || thirdBuild === secondBuild); i++) {
      await sleep(300);
      thirdBuild = await buildId().catch(() => '');
    }
    check('a downloaded release is applied automatically when the app opens', !!thirdBuild && thirdBuild !== secondBuild, `${secondBuild} -> ${thirdBuild}`);
    await page.waitForSelector('.bottom-nav', { timeout: 8000 });
    check('the automatic update does not leave an "update now" banner behind', (await page.locator('[data-act="apply-update"]').count()) === 0);

    // ---- "clear cache": refused while offline (the app could not reopen), otherwise wipes the files and reopens on the newest release
    await page.evaluate(() => (location.hash = '#/more'));
    await page.waitForSelector('#updateCard');
    const cachesBefore = await page.evaluate(async () => (await caches.keys()).length);
    await ctx.setOffline(true);
    await page.locator('[data-act="clear-cache"]').first().click();
    await sleep(300);
    const refused = (await page.locator('.sheet').count()) === 0 && /اتصل بالإنترنت/.test(await page.locator('#toasts').innerText());
    check('clearing the cache is refused while offline', refused && (await page.evaluate(async () => (await caches.keys()).length)) === cachesBefore);
    await ctx.setOffline(false);
    await page.locator('[data-act="clear-cache"]').first().click();
    await page.waitForSelector('.sheet [data-yes]');
    await Promise.all([page.waitForNavigation({ timeout: 10000 }).catch(() => {}), page.locator('.sheet [data-yes]').click()]);
    await page.waitForSelector('.bottom-nav', { timeout: 8000 });
    check('after clearing, the app reopens on the same screen without the helper parameter', /[?]demo#\/more$/.test(page.url()), page.url());
    check('the app still works after clearing', /الأمين/.test(await page.locator('#view').innerText()));
    let fresh = false;
    for (let i = 0; i < 30 && !fresh; i++) {
      fresh = await page.evaluate(async () => (await caches.keys()).some((n) => n.startsWith('shell-')));
      if (!fresh) await sleep(250);
    }
    check('the service worker stores a fresh copy after clearing', fresh);
    const resetBody = await page.evaluate(async () => (await fetch('reset.html')).text());
    check('the rescue page comes from the network, not from the stored app', resetBody.includes('إصلاح التطبيق') && !resetBody.includes('id="app"'));

    // ---- the rescue page: refuses to run offline, otherwise clears everything and opens the app
    const offlinePage = await ctx.newPage();
    await offlinePage.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => false }));
    await offlinePage.goto(`${BASE}/reset.html`, { waitUntil: 'load' });
    await sleep(1500);
    check('the rescue page does nothing without a connection', /لا يوجد اتصال/.test(await offlinePage.locator('#msg').innerText()) && offlinePage.url().endsWith('/reset.html') && (await offlinePage.evaluate(async () => (await caches.keys()).length)) > 0);
    await offlinePage.close();
    await page.goto(`${BASE}/reset.html`, { waitUntil: 'load' });
    await page.waitForSelector('text=إعداداً أولياً', { timeout: 10000 });
    check('the rescue page opens the app again (here: the first-run screen, since no demo flag)', !/_r=/.test(page.url()), page.url());
    check('no page errors', problems.length === 0, problems.join(' | '));
    await ctx.close();
  } finally {
    await browser.close();
    server.kill();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    console.log('\nFAILURES:\n- ' + failures.join('\n- '));
    process.exit(1);
  }
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
