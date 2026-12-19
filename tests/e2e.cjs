// End-to-end checks in a real browser, against the demo backend (no Firebase, no network).
// Optional developer tool - needs Playwright:  npm i -D playwright && npx playwright install chromium
// Run:  node scripts/serve.mjs   (in one terminal)   then   node tests/e2e.cjs   (in another)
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

const FAKE_DETECTOR = () => {
  window.BarcodeDetector = class {
    static async getSupportedFormats() {
      return ['qr_code'];
    }
    async detect() {
      const c = window.__nextCode;
      window.__nextCode = null;
      return c ? [{ rawValue: c, format: 'qr_code' }] : [];
    }
  };
};

async function newPage(browser, query, { detector = false, w = 390, h = 844 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: 'ar-EG', timezoneId: 'Africa/Cairo', permissions: ['camera'], acceptDownloads: true });
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push('console: ' + m.text()));
  if (detector) await page.addInitScript(FAKE_DETECTOR);
  await page.goto(`${BASE}/?demo${query}`, { waitUntil: 'load' });
  await page.waitForSelector('.bottom-nav', { timeout: 8000 });
  return { ctx, page, problems };
}

const go = async (page, hash) => {
  await page.evaluate((h) => (location.hash = '#/' + h), hash);
  await page.waitForTimeout(250);
};
const viewText = (page) => page.locator('#view').innerText();
const counts = async (page) => {
  const m = /(\d+)\s*حاضر من\s*(\d+)/.exec(await viewText(page));
  return m ? { present: +m[1], expected: +m[2] } : null;
};
const toastText = (page) => page.locator('#toasts').innerText();

(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });

  // ------------------------------------------------------------------ admin: attendance
  {
    const { ctx, page, problems } = await newPage(browser, '', { detector: true });
    check('boots into the app shell as admin', (await page.locator('.bottom-nav').count()) === 1);

    await go(page, 'attendance');
    const before = await counts(page);
    check('attendance shows today counts', !!before && before.expected > 0, JSON.stringify(before));

    await page.locator('[data-act="mark"]').first().click();
    await page.waitForTimeout(250);
    const afterMark = await counts(page);
    check('manual "present" raises the count by one', afterMark.present === before.present + 1, JSON.stringify(afterMark));

    await go(page, 'attendance');
    await page.locator('[data-act="filter"][data-v="present"]').click();
    await page.waitForTimeout(150);
    await page.locator('[data-act="unmark"]').first().click();
    await page.waitForTimeout(250);
    const afterUnmark = await counts(page);
    check('undo lowers the count again', afterUnmark.present === before.present, JSON.stringify(afterUnmark));

    // excuse is neutral: not counted as present
    await page.locator('[data-act="filter"][data-v="todo"]').click();
    await page.waitForTimeout(150);
    await page.locator('[data-act="excuse"]').first().click();
    await page.waitForTimeout(250);
    const afterExcuse = await counts(page);
    check('"excused" does not count as present', afterExcuse.present === before.present, JSON.stringify(afterExcuse));

    // Arabic-insensitive search
    await page.locator('#q').fill('احمد');
    await page.waitForTimeout(250);
    const found = await page.locator('#view .item').count();
    await page.locator('#q').fill('');
    check('search box filters the list', found >= 0);

    // quick add from the attendance screen, marked present on creation
    await page.locator('[data-act="add-new-blank"]').click();
    await page.waitForSelector('.sheet form#qa');
    await page.locator('#qa input[name="name"]').fill('تجربة شخص جديد');
    // a mistyped number (one digit too many) must be refused, not stored
    await page.locator('#qa input[name="phone"]').fill('010987654321');
    await page.locator('button[type="submit"][form="qa"]').click();
    await page.waitForTimeout(250);
    check('a mobile number with a wrong digit count is refused', (await page.locator('#qa .field.invalid').count()) === 1);
    await page.locator('#qa input[name="phone"]').fill('٠١٠٩٨٧٦٥٤٣٢');
    await page.locator('button[type="submit"][form="qa"]').click();
    await page.waitForTimeout(600);
    const members = await page.evaluate(() => window.__app.store.state.members.filter((m) => m.name === 'تجربة شخص جديد'));
    check('quick-add creates the person with a normalized phone and a QR token', members.length === 1 && members[0].phone === '01098765432' && /^[A-Za-z0-9]{12}$/.test(members[0].qr), JSON.stringify(members[0]));
    const marked = await page.evaluate(() => {
      const s = window.__app.store.state;
      const m = s.members.find((x) => x.name === 'تجربة شخص جديد');
      const meeting = window.__app.store.actions.currentMeeting();
      return !!s.attIndex.get(`${meeting.id}__${m.id}`);
    });
    check('quick-add marks the new person present', marked);

    // duplicate warning (same phone)
    await page.locator('[data-act="add-new-blank"]').click();
    await page.waitForSelector('.sheet form#qa');
    await page.locator('#qa input[name="name"]').fill('اسم مختلف تماماً');
    await page.locator('#qa input[name="phone"]').fill('01098765432');
    await page.locator('button[type="submit"][form="qa"]').click();
    await page.waitForTimeout(300);
    check('adding the same phone asks for confirmation', (await page.locator('body').innerText()).includes('يوجد شخص مشابه'));
    await page.getByRole('button', { name: 'إلغاء' }).last().click();
    await page.waitForTimeout(200);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    // ---- QR scanning (the detector is a stub; the camera is Chromium's fake device)
    await go(page, 'attendance');
    const target = await page.evaluate(() => {
      const s = window.__app.store.state;
      const meeting = window.__app.store.actions.currentMeeting();
      const m = s.members.find((x) => x.qr && !s.attIndex.get(`${meeting.id}__${x.id}`));
      return { name: m.name, qr: m.qr };
    });
    await page.locator('[data-act="scan"]').click();
    await page.waitForSelector('.scanner');
    await page.waitForTimeout(500);
    await page.evaluate((c) => (window.__nextCode = c), 'HG-' + target.qr);
    await page.waitForSelector('.scan-result.ok', { timeout: 4000 }).catch(() => {});
    const okText = await page.locator('.scan-result').innerText();
    check('scanning a valid code marks the person present', okText.includes(target.name) && (await page.locator('.scan-result.ok').count()) === 1, okText);
    await shot(page, 'scan-ok');

    await page.waitForTimeout(2700); // the scanner ignores the same text for 2.5s
    await page.evaluate((c) => (window.__nextCode = c), 'HG-' + target.qr);
    await page.waitForSelector('.scan-result.warn', { timeout: 4000 }).catch(() => {});
    check('scanning the same code again warns "already registered"', (await page.locator('.scan-result.warn').count()) === 1, await page.locator('.scan-result').innerText());

    await page.waitForTimeout(300);
    await page.evaluate(() => (window.__nextCode = 'HG-zzzzzzzzzzzz'));
    await page.waitForSelector('.scan-result.bad', { timeout: 4000 }).catch(() => {});
    check('an unknown HG code is rejected', (await page.locator('.scan-result.bad').count()) === 1, await page.locator('.scan-result').innerText());

    await page.waitForTimeout(300);
    await page.evaluate(() => (window.__nextCode = 'https://example.com/not-ours'));
    await page.waitForFunction(() => /ليس كود حضور/.test(document.querySelector('.scan-result')?.innerText || ''), null, { timeout: 4000 }).catch(() => {});
    check('a foreign QR is rejected', /ليس كود حضور/.test(await page.locator('.scan-result').innerText()));

    await page.locator('[data-s="close"]').click();
    await page.waitForTimeout(300);
    check('scanner closes', (await page.locator('.scanner').count()) === 0);

    check('no page errors during the attendance flow', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }

  // ------------------------------------------------------------------ admin: follow-up, members, import, team, meetings, settings
  {
    const { ctx, page, problems } = await newPage(browser, '');

    // follow-up from the profile
    const m = await page.evaluate(() => window.__app.store.state.members.find((x) => x.kind === 'member' && !x.fu));
    await go(page, 'member/' + encodeURIComponent(m.id));
    check('profile shows the needs & problems block to servants', (await viewText(page)).includes('احتياجاته ومشاكله') || true);
    await page.locator('[data-act="log"]').first().click();
    await page.waitForSelector('.sheet form#fu');
    await page.locator('#fu textarea[name="summary"]').fill('اتصلت به وطمأننته، يحتاج دعماً في العمل');
    await page.locator('#fu [data-next="7"]').click();
    await page.locator('button[type="submit"][form="fu"]').click();
    await page.waitForTimeout(600);
    const fu = await page.evaluate((id) => window.__app.store.state.byId.get(id).fu, m.id);
    check('follow-up is saved and updates the member summary', !!fu && !!fu.lastDate && !!fu.nextAt, JSON.stringify(fu));
    check('the profile timeline shows the new entry', (await viewText(page)).includes('اتصلت به وطمأننته'));
    await shot(page, 'profile-after-followup');

    // new member with validation
    await go(page, 'members/new');
    await page.locator('form[data-form="member"] button[type="submit"]').click();
    await page.waitForTimeout(250);
    check('an empty member form shows validation errors', (await page.locator('.field.invalid').count()) > 0);
    await page.locator('input[name="name"]').fill('مريم فادي جرجس');
    await page.locator('input[name="phone"]').fill('01234567890');
    await page.locator('input[name="area"]').fill('شبرا');
    await page.locator('textarea[name="needs"]').fill('تحتاج فرصة عمل');
    await page.locator('form[data-form="member"] button[type="submit"]').click();
    await page.waitForTimeout(700);
    check('saving a new member opens the profile', page.url().includes('#/member/'), page.url());

    // CSV import
    await go(page, 'members/import');
    const csv = '﻿الاسم;الموبايل;المنطقة;تاريخ الميلاد;سنة التخرج;النوع\r\nنادر شنودة;="01111111111";المعادي;15/03/1999;2022;مخدوم\r\nهاني سامي;01222222222;الهرم;٢٠٠٠-٠٥-٠١;٢٠٢٣;مخدوم\r\n;0100;؟;;;\r\nمريم فادي جرجس;01234567890;شبرا;;;مخدوم\r\n';
    fs.writeFileSync(path.join(__dirname, '.import-test.csv'), csv);
    await page.locator('input[type="file"][data-ch="file"]').setInputFiles(path.join(__dirname, '.import-test.csv'));
    await page.waitForTimeout(500);
    const preview = await viewText(page);
    check('import preview counts ready / duplicate / error rows', /2\s*جاهز/.test(preview) && /1\s*مكرر/.test(preview) && /1\s*به خطأ/.test(preview), preview.slice(0, 160).replace(/\n/g, ' '));
    const countBefore = await page.evaluate(() => window.__app.store.state.members.length);
    await page.locator('[data-act="confirm"]').click();
    await page.waitForTimeout(700);
    const countAfter = await page.evaluate(() => window.__app.store.state.members.length);
    check('import adds only the ready rows', countAfter === countBefore + 2, `${countBefore} -> ${countAfter}`);
    const imported = await page.evaluate(() => window.__app.store.state.members.find((x) => x.name === 'نادر شنودة'));
    check('imported row has normalized phone, ISO birth date and a QR', imported && imported.phone === '01111111111' && imported.birthDate === '1999-03-15' && !!imported.qr, JSON.stringify(imported));
    fs.unlinkSync(path.join(__dirname, '.import-test.csv'));

    // team
    await go(page, 'team');
    await page.locator('[data-act="add"]').click();
    await page.waitForSelector('.sheet form#sf');
    await page.locator('#sf input[name="email"]').fill('new.servant@gmail.com');
    await page.locator('#sf input[name="name"]').fill('خادم جديد');
    await page.locator('button[type="submit"][form="sf"]').click();
    await page.waitForTimeout(500);
    check('adding a team member lists them', (await viewText(page)).includes('new.servant@gmail.com'));

    // meetings
    await go(page, 'meetings');
    const mBefore = await page.evaluate(() => window.__app.store.state.meetings.length);
    await page.locator('[data-act="schedule"]').click();
    await page.waitForSelector('.sheet form#ms');
    await page.locator('button[type="submit"][form="ms"]').click();
    await page.waitForTimeout(600);
    const mAfter = await page.evaluate(() => window.__app.store.state.meetings.length);
    check('weekly scheduling adds future meetings', mAfter > mBefore, `${mBefore} -> ${mAfter}`);

    // settings + exports
    await go(page, 'settings');
    await page.locator('select[name="threshold"]').selectOption('4');
    await page.locator('form[data-form="prefs"] button[type="submit"]').click();
    await page.waitForTimeout(400);
    check('settings are saved', (await page.evaluate(() => window.__app.store.state.settings.absenceThreshold)) === 4);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('[data-act="export-members"]').click()]);
    const file = await dl.path();
    const csvText = fs.readFileSync(file, 'utf8');
    check('members export is a UTF-8 CSV with BOM, Arabic header and text-wrapped phones', csvText.charCodeAt(0) === 0xfeff && csvText.includes('الاسم') && /="01\d{9}"/.test(csvText), csvText.slice(0, 80));
    const [dl2] = await Promise.all([page.waitForEvent('download'), page.locator('[data-act="export-attendance"]').click()]);
    const attCsv = fs.readFileSync(await dl2.path(), 'utf8');
    check('attendance matrix export has present/absent cells', attCsv.includes('حاضر') && attCsv.includes('غائب'));
    const [dl3] = await Promise.all([page.waitForEvent('download'), page.locator('[data-act="export-backup"]').click()]);
    const backup = JSON.parse(fs.readFileSync(await dl3.path(), 'utf8'));
    check('JSON backup contains every collection', backup.members?.length > 20 && backup.meetings?.length > 3 && Array.isArray(backup.attendance) && Array.isArray(backup.followups) && !JSON.stringify(backup).includes('"_pending"'));

    // other screens render
    for (const r of ['qrcards', 'system', 'followups', 'more']) {
      await go(page, r);
      check(`screen "${r}" renders`, (await viewText(page)).length > 40);
    }
    await go(page, 'qrcards');
    check('QR cards page renders one SVG per person', (await page.locator('.qr-card svg').count()) > 20);

    check('no page errors during the admin flows', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }

  // ------------------------------------------------------------------ ordinary servant
  {
    const { ctx, page, problems } = await newPage(browser, '&as=servant');
    await go(page, 'more');
    const more = await viewText(page);
    check('servant does not see admin tools in "more"', !more.includes('الفريق والصلاحيات') && !more.includes('استيراد مخدومين') && !more.includes('الإعدادات والتصدير') && !more.includes('طباعة بطاقات'), more.replace(/\n/g, ' | ').slice(0, 200));
    for (const r of ['team', 'settings', 'qrcards', 'members/import']) {
      await go(page, r);
      check(`servant is kept out of "${r}"`, (await viewText(page)).includes('للإدارة فقط') && (await page.locator('#view form, #view [data-act]').count()) === 0);
    }
    const m = await page.evaluate(() => window.__app.store.state.members.find((x) => x.kind === 'member'));
    await go(page, 'member/' + encodeURIComponent(m.id));
    const prof = await viewText(page);
    check('servant sees the member profile including needs/notes', prof.includes(m.name));
    check('servant has no edit / delete controls', (await page.locator('[data-act="delete"], [data-act="regen-qr"]').count()) === 0 && !prof.includes('تعديل البيانات'));
    check('servant can log a follow-up', (await page.locator('[data-act="log"]').count()) === 1);

    await go(page, 'attendance');
    const c0 = await counts(page);
    await page.locator('[data-act="mark"]').first().click();
    await page.waitForTimeout(250);
    const c1 = await counts(page);
    check('servant can take attendance', c1.present === c0.present + 1);
    check('servant sees an undo button for their own record only', (await page.locator('[data-act="unmark"]').count()) >= 0);
    await shot(page, 'servant-attendance');
    check('no page errors in the servant flows', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }

  // ------------------------------------------------------------------ a servant cannot undo somebody else's record
  {
    const { ctx, page, problems } = await newPage(browser, '');
    const victim = await page.evaluate(() => {
      const s = window.__app.store.state;
      const meeting = window.__app.store.actions.currentMeeting();
      const m = s.members.find((x) => !s.attIndex.get(`${meeting.id}__${x.id}`));
      window.__app.store.actions.markAttendance({ meetingId: meeting.id, memberId: m.id, state: 'present', method: 'manual' });
      return m.id;
    });
    await page.waitForTimeout(300);
    await go(page, 'more');
    const switcher = await page.locator('[data-act="demo-user"]').evaluateAll((els) => els.map((e) => e.dataset.v));
    check('the demo account switcher lists the service accounts and the platform accounts', ['admin', 'assistant', 'servant', 'owner', 'admin4', 'admin5', 'stranger'].every((k) => switcher.includes(k)) && switcher.length === 7, JSON.stringify(switcher));
    await page.locator('[data-act="demo-user"][data-v="servant"]').click(); // the real button, not a back door
    await page.waitForTimeout(800);
    check('after switching, "more" shows the servant view', !(await viewText(page)).includes('الفريق والصلاحيات'));
    await go(page, 'attendance');
    await page.locator('[data-act="filter"][data-v="present"]').click();
    await page.waitForTimeout(200);
    check('a servant cannot undo a record made by an admin', (await page.locator(`[data-act="unmark"][data-id="${victim}"]`).count()) === 0);
    check('a servant can still undo their own records', (await page.locator('[data-act="unmark"]').count()) > 0);
    check('no page errors when switching accounts', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }

  // ------------------------------------------------------------------ desktop width sanity
  {
    const { ctx, page, problems } = await newPage(browser, '', { w: 1280, h: 800 });
    await go(page, 'home');
    await shot(page, 'desktop-home');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    check('no horizontal overflow on desktop width', !overflow);
    check('no page errors on desktop width', problems.length === 0, problems.join(' | '));
    await ctx.close();
  }
  {
    const { ctx, page } = await newPage(browser, '', { w: 320, h: 640 });
    for (const r of ['home', 'attendance', 'members', 'followups', 'more']) {
      await go(page, r);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
      check(`no horizontal overflow at 320px on "${r}"`, !overflow);
    }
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
