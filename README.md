# St. Habib Girgis Fresh-Graduates Service app | نظام خدمة حبيب جرجس لحديثي التخرج

An installable web app (PWA) that works offline: QR attendance, follow-up of absent people, and the service's accounts (monthly dues, donations, expenses). Vanilla JavaScript, no build step. Firebase (Firestore, Google sign-in, Hosting) is the backend.

**One app for many services.** Every service (a class, a year group...) has its own team, members, attendance, follow-up and finance and sees nothing of the others. The person who owns the Firebase project is the **platform owner**: he creates services, can open any of them to help in an emergency, pauses one that has a serious problem ("under repair" for its people), and moves a class to next year's service by hand.

- **Members and servants**, each with a permanent QR attendance card (navy and gold, shareable as an image, printable nine to an A4 page).
- **Attendance** by scanning the code (or manual search), with no duplicates for the same meeting.
- **Follow-up (iftiqad):** a history every servant can see, and lists of who is absent or needs a visit.
- **Team:** adding a servant's e-mail is the whole onboarding. He opens the link, signs in with Google and gets in, and a servant profile is created for him. Admins (the head and two assistants) edit everything.
- **Finance, admin-only** (screens *and* security rules): a monthly due per servant (partial and advance payments, exemptions, special amounts), donations, expenses, one balance that accumulates with no month-end closing, every change logged under the editor's name, and day-by-day exports.
- **Updates:** a visible "Clear cache & update the app" button, automatic updates, and a rescue page (`/reset.html`).
- Import a list from Excel, export lists, attendance and finance, and a full JSON backup.

## Getting started

Step-by-step guides (setup, acceptance test, daily use, troubleshooting):

- English: **[docs/operations-guide.en.md](docs/operations-guide.en.md)**
- العربية: **[docs/دليل-التشغيل.md](docs/دليل-التشغيل.md)**

Checking that the services really are kept apart, on your own computer with the Firebase emulator (one command, `npm run test:rules`):

- English: **[docs/isolation-tests.en.md](docs/isolation-tests.en.md)**
- العربية: **[docs/اختبارات-العزل.md](docs/اختبارات-العزل.md)**

A quick try with made-up data (needs only Node.js):

```bash
npm run serve
# then open  http://localhost:5173/?demo
```

## Commands

| Command | What it does |
|---|---|
| `npm test` | Logic tests, the rules-consistency test, the isolation questions answered by an interpreter of the rules, the English-comments check (no network) |
| `npm run test:rules` | The same isolation questions asked to the **real Firestore emulator** with the real `firestore.rules`. Needs Java 21+ and `npm install` once; it never touches your real project (see the isolation-tests guide) |
| `npm run check:comments` | Fails if any code comment is not in English (UI text stays Arabic) |
| `npm run e2e` | Browser tests of the main flows on the demo backend (needs Playwright and `npm run serve`) |
| `npm run e2e:features` | Browser tests for team onboarding, the attendance card, finance, the update card (needs Playwright and `npm run serve`) |
| `npm run e2e:platform` | Browser tests of the owner's flows: services, pause, create, move people, the login index, what other people see (needs Playwright and `npm run serve`) |
| `npm run e2e:offline` | Offline use, update prompts, clear-cache and the rescue page (needs Playwright; starts its own server) |
| `npm run stamp` | Stamps a new release and refreshes the offline file list |
| `npm run vendor` | Downloads the fallback QR-reader library so it is served from your site (optional) |
| `npm run deploy` | `firebase deploy` (stamps the release automatically first) |

## Project layout

```
public/            what is uploaded to Hosting
  index.html, reset.html, sw.js, manifest.webmanifest, icons/
  js/config.js     Firebase settings (paste your project's values) and the platform name
  js/data/         Firebase backend + an offline demo backend
  js/lib/          pure logic with no UI (Arabic search, absence, CSV, finance, ...)
  js/ui/           shared UI pieces (QR card, update/clear-cache, ...)
  js/views/        the screens
firestore.rules    security rules (services kept apart; the owner; the pause; finance is admin-only; the change log is create-only)
firebase.json      hosting, rules and emulator configuration
scripts/           stamp (release stamping), serve, vendor, check-comments
tests/             unit, consistency and browser tests; tests/rules/ holds the isolation questions and the emulator runner
docs/              operations guides and the isolation-tests guides (English and Arabic)
```

## What has not been run outside Firebase

The tests cover the logic, the screens and offline use against the demo backend. The **real Firebase connection and the security rules** cannot be run outside your own project. The rules were reviewed by reading, by an automated consistency test, and by an interpreter of the rules that answers more than 800 isolation questions, but that interpreter is not Google's engine. The same questions are written to be asked to the real emulator (`npm run test:rules`), **and that runner has not been run yet**: it was written in a workspace with no internet, so the owner's first run is its first real run. The guides also include **acceptance tests** to run once after publishing. Read-budget estimates for the free plan are estimates, not measurements.

---

## بالعربية

تطبيق ويب يُثبَّت على الهاتف (PWA) ويعمل بدون إنترنت: الحضور بالـ QR، والافتقاد، وحسابات الخدمة (الشهريات والتبرعات والمصروفات).

**تطبيق واحد لعدة خدمات.** لكل خدمة (فصل أو سنة دراسية...) فريقها ومخدوموها وحضورها وافتقادها وماليتها، ولا ترى شيئاً من الخدمات الأخرى. ومن يملك مشروع Firebase هو **مالك المنصة**: ينشئ الخدمات، ويفتح أي خدمة للمساعدة في الطوارئ، ويوقف خدمة بها مشكلة جسيمة (فيرى أهلها «تحت الإصلاح»)، وينقل فصلاً إلى خدمة السنة التالية يدوياً.

- **المخدومون والخدام** بكارت QR دائم لكل شخص (كحلي بإطار ذهبي، يُحفظ صورة ويُشارَك ويُطبع تسعة في صفحة A4).
- **الحضور** بمسح الكود أو بحث يدوي، بلا تكرار في اللقاء نفسه.
- **الافتقاد:** سجل متابعة يراه كل الخدام، وقوائم الغائبين ومن يحتاج زيارة.
- **الفريق:** يكفي إضافة بريد الخادم: يفتح الرابط ويدخل بحساب Google ويُنشأ له ملف خادم تلقائياً. الإدارة (الأمين والمساعدان) تعدّل كل شيء.
- **الماليات للإدارة فقط** (في الشاشات وفي قواعد الأمان): اشتراك شهري لكل خادم (دفع جزئي ومقدّم، إعفاءات، مبالغ خاصة)، وتبرعات، ومصروفات، ورصيد واحد يتراكم بلا تقفيل شهري، وكل تعديل مسجّل باسم من قام به، وتصدير بالأيام.
- **التحديث:** زر ظاهر «مسح الكاش وتحديث التطبيق»، وتحديث تلقائي، وصفحة إنقاذ (`/reset.html`).
- استيراد قائمة من Excel، وتصدير القوائم والحضور والماليات، ونسخة احتياطية كاملة.

الدليل الكامل بالعربية خطوة بخطوة: **[docs/دليل-التشغيل.md](docs/دليل-التشغيل.md)**، وبالإنجليزية: **[docs/operations-guide.en.md](docs/operations-guide.en.md)**.

للتأكد من أن الخدمات مفصولة فعلاً، على جهازك وبمحاكي Firebase (أمر واحد: `npm run test:rules`): **[docs/اختبارات-العزل.md](docs/اختبارات-العزل.md)**، وبالإنجليزية: **[docs/isolation-tests.en.md](docs/isolation-tests.en.md)**.

**ما لم يُجرَّب خارج Firebase:** الاتصال الفعلي بـ Firebase وقواعد الأمان لا يمكن تشغيلهما خارج مشروعك. وملف اختبار المحاكي الحقيقي (`npm run test:rules`) كُتب دون أن أستطيع تشغيله، فتشغيلك الأول هو أول تشغيل حقيقي له. لذلك يتضمن الدليل «اختبارات قبول» تجريها مرة واحدة بعد النشر.
"# habib-girgis-service" 
