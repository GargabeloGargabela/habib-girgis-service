# PROGRESS: multi-service platform (started 2026-12-08)

> Open this file first if the session was cut off. It says what is done, what is running and what is left.
> (هذا الملف يوضح ما خلص وما هو جارٍ وما تبقى. لو انقطعت الجلسة افتحه أولاً.)

## What is being built

One Firebase project and one app for many services (3 now, about 14 later). Each service has its own admin, servants,
data and finance, and sees nothing of the others.

Decisions (from the owner, 2026-12-08):
- The **platform owner** (the person who owns the Firebase project) can see **and edit** every service (emergencies, Excel imports),
  and can add the first admin and any servant's e-mail inside any service. The service admins will be told he can see their data.
- Each servant belongs to **one** service for now (the design must allow several later).
- Per service only the **name and the logo** differ (card title lines too). Same fields, same colors.
- The owner can **pause** a service from his home page: its users see an "under repair" screen instead of the data.
- The owner can **move members between services by hand** (for example a class promoted to next year's service).
- Isolation between services is tested by the owner on his own computer (Firebase emulator), with step-by-step instructions.
- Progress is reported after every stage (this file + the task list + a short message).

## Design (settled)

- `owners/{email}`: platform owners. Created by hand in the Firebase console once. The app never writes it. A person reads only their own entry.
- `userServices/{email}/services/{sid}`: login index "this e-mail belongs to service sid". Written in the same batch as the staff document.
  One entry per service, so an admin writes only the entry of his own service (no hijacking, no conflicts) and a person can belong to several services later.
- `services/{sid}`: `name`, `cardTitle`, `cardSubtitle`, `paused`, `pauseNote`, `pausedAt`, `pausedBy`, `settings`, ...
- `services/{sid}/branding/main`: the logo as a small data URL (own document, so the service document stays tiny: it is read by the rules on every request).
- Rules: the owner counts as admin of every service; a paused service is closed to everybody except the owner
  (the service document and the logo stay readable so the "under repair" notice can be shown). The rules are written once: adding a service is only data.
- A write batch holds at most **4** writes (an admin write costs up to 4 rule look-ups, Firestore allows 20 per batch).
- The owner enters a service from the platform home and works as its admin (the app switches service without reloading).
- Move members: owner only; same document id and same QR code (the printed card keeps working); source member becomes "moved".

## Status

| # | Stage | State |
|---|---|---|
| 1 | Read the code and settle the design | DONE |
| 2 | Rules + rules tests | DONE (rules written; a simulator runs the real rules text on 803 scenarios; unit tests 162/162) |
| 3 | Backend (Firebase and demo) + store: owner, service resolving, index, pause | DONE (unit tests 192/192; browser tests main 59, features 88, offline 23 all green) |
| 4 | Owner screens: services list, create/edit, pause, enter/leave a service | DONE (all suites green again after the UI edits: unit 192, browser main 59, features 88, offline 23; a dedicated platform browser suite comes in stage 7) |
| 5 | Per-service name, logo and card | DONE (unit tests 208; browser: main 59, features 88, offline 23, new platform suite 36) |
| 6 | Move members between services (+ the owner's login-index check) | DONE (unit 236; browser: main 59, features 88, offline 23, platform 79) |
| 7 | Unit tests + browser tests | DONE (unit 236; browser: main 59, features 88, offline 23, platform 129) |
| 8 | Emulator isolation tests for the owner's computer + instructions | DONE (`npm run test:rules` + two guides; written and checked against a stand-in engine, NOT run on the real emulator: the sandbox has no internet; unit 238) |
| 9 | Guides (Arabic and English), README, zip | DONE (both operations guides, README, `npm run stamp`, zip; all suites green again on a clean extraction of the zip: unit 238, comments OK, browser main 59, features 88, platform 129, offline 23) |

## Log

- 2026-12-08: decisions recorded, plan written.
- 2026-12-09: stage 1 done. Stage 2 done: `firestore.rules` rewritten (owner, pause, login index, logo, service validator);
  `tests/helpers/rules-sim.mjs` (an interpreter of the real rules text), `tests/rules/scenarios.mjs` (the isolation matrix, shared with the emulator runner),
  `tests/rules-sim.test.js` (803 scenarios, the look-up budget, and 12 deliberate breaks that the matrix must notice). `RULES_SAFE_BATCH` is now 4.
  Honest note: the simulator is not the real Firebase engine; the real one is exercised by the emulator test on the owner's computer (stage 8).
- 2026-12-10: stage 3 done.
  * `store.js`: new session layer. Signing in asks "who am I" (`owners/{email}` + the login index `userServices/{email}/services`) and decides
    where the person lands (`decideLanding` in `lib/identity.js`, pure and unit-tested): the owner -> platform home (phase `platform`), one
    service -> straight in, several -> phase `choose`, nobody in the index -> the service of this installation (old setups), else "not added".
    A paused service shows phase `paused` ("under repair") to its people; the owner still works in it. If the answers do not come (no internet)
    the installation's own service is tried after 4 s, so the door keeps working offline.
  * Owner powers in the store: `openService`, `leaveService`, `createService` (service + first admin + login index in one batch),
    `setServicePaused`, `saveServiceIdentity`, `saveLogo`. Adding / removing a team member now also writes / removes the login-index entry in the same batch.
  * Backends: `backend-firebase.js` and `backend-demo.js` share the extended interface (`useService`, root documents, path batches). The demo has an owner,
    two small class services and a "stranger" account, and imitates the rules (pause, owner, isolation).
  * Tests: `tests/platform-store.test.js` (16), `tests/identity.test.js` (12), `tests/rules-consistency.test.js` now also checks the service document,
    the logo and the login-index entries against the rules; `tests/team.test.js` updated for the login-index write.
  * Next: stage 4, the owner's screens (services list, create / edit, pause button, "under repair" and "choose service" screens).
- 2026-12-10: stage 4 done (the owner's screens).
  * Platform home (`views/platform.js`): one card per service (open / team / name and card lines / pause / resume), "new service" sheet
    (id, name, card lines, optional first admin e-mail), pause sheet with a note the people of that service will read.
  * Owner "More" tab (`views/platform-account.js`), "choose service" and "under repair" gate screens (`views/gate.js`).
  * Inside a service the owner sees a thin bar "platform owner" with a "back to services" button; a person who belongs to several services gets "switch service".
  * Tried in a real browser at 320 and 390 px: pause by tapping, owner entering a paused service, creating a service, the paused screen for the servant: no page errors, no horizontal scroll.
  * Next: stage 5, the per-service name, logo and card (logo upload with automatic shrinking, card and top bar use the service identity).
- 2026-12-11: stage 5 done (the identity of each service).
  * `lib/logo.js`: a picked picture is shrunk in the browser to a small square (PNG, else WebP, else JPEG; 320 -> 128 px) so that it fits the 150,000-character limit of the rules.
    The plan is pure and unit-tested (`tests/logo.test.js`); the canvas part is exercised in a real browser (`tests/e2e-platform.cjs`, which also feeds a 3000x2000 noisy photo).
  * Logo picker (`views/logo-field.js`) in the owner's "new service" and "name and logo" sheets and in the administrator's settings screen
    (which now also edits the two card lines and finally shows the errors of a refused save).
  * The attendance card (`ui/qr.js`) prints the logo and the two title lines of the service it belongs to; long lines shrink to fit the frame
    (`headLines`); on a printed sheet the cards share ONE in-memory copy of the logo instead of repeating it. `tests/card.test.js`.
  * The top bar shows the open service's logo; the sign-in / choose / error screens show a neutral platform name (`platformName` in config.js,
    also the name in index.html and manifest.webmanifest) and the app's own logo; the "under repair" screen shows the service's own name and logo.
  * A new service with an empty first card line gets its name there. `loadLogo(id)` lets the owner see the logo of a service he has not opened.
  * Reminder for stage 9: run `npm run stamp` (the offline file list in `sw.js` is generated from `public/`, so the new files are picked up then).
  * Next: stage 6, moving members between services.
- 2026-12-12: stage 6 done (moving people between services, and the owner's login-index check).
  * `lib/transfer.js` plans a move (pure, unit-tested). For each person: a fresh record in the target service with the SAME document id and the SAME QR code
    (status active, assigned to nobody, a note "moved from ..."), and the old record only marked `moved` (note "moved to ..."). Attendance and follow-up
    history are not copied; servants cannot be moved; two people per batch (4 writes). Moving back restores the old record of that service under the same id.
  * Store `transferMembers(ids, toId)` (owner only). Scanning the card of a moved person in the OLD service shows "moved to another service" and writes nothing.
  * Screen `views/transfer.js` (More -> "move people to another service", and a "move" button on a person's profile): choose the target, search, tick,
    confirm; the result banner offers "open the target service". Administrators never see it (typing the address shows "owner only").
  * Owner's login-index check: `lib/login-index.js` (pure planner) + store `rebuildLoginIndex()` + a button in the owner's More tab. It reads the team of every
    service and writes ONLY the missing index entries (never deletes or rewrites one), in batches of 4, and reports how many it added.
    Backends gained `getRootCollection(path)` (the Firebase one reads from the server only, so it fails honestly when offline).
  * Tests: `transfer.test.js` 10, `login-index.test.js` 8, `platform-store.test.js` 28, `rules-consistency.test.js` 10 (the scenario now also moves people and
    repairs the index), `rules-sim.test.js` 816 scenarios (5 new ones: the owner lists the team of any service, an admin cannot list another's).
    Browser: `e2e-platform.cjs` 79 checks (transfer flows, owner-only checks, 320 px, the index check). Screenshots were reviewed; the disabled "move" button
    was see-through over the list, now opaque.
  * Mutation checks done: removing the "moved" scan guard and making the planner rewrite existing entries are both caught by the tests.
  * All suites after stage 6: unit 236, main 59, features 88, offline 23, platform 79; `check:comments` OK.
  * Next: stage 7 (more browser tests of the owner flows: pause, choose service, the paused screen, create a service).
- 2026-12-12: stage 7 done (tests of the owner's flows in a real browser). `tests/e2e-platform.cjs` grew from 79 to 129 checks:
  * pause: the cancelled sheet changes nothing; a pause with a note marks the card; the administrator of that service sees "under repair" with the owner's
    note, the service's own name, no tabs, and NO data is loaded for him; the owner still enters and works in it (the bar says it is paused);
    resume asks first and lets the people back in; a resume made "elsewhere" removes the waiting screen by itself; the default message when no note was written.
  * choose: a person in two services is asked which one, is only a servant in one and an administrator in the other (finance tab / team link follow the role),
    can switch service from More, and sees only the people of the service he chose.
  * create: the refused forms (empty, bad identifier, identifier already used, wrong e-mail) create nothing; a good form makes the card, the first administrator
    (lower-cased) with his login-index entry, and defaults the first card line to the name; the toast opens it empty; the owner adds a servant from inside.
  * what others see: an administrator typing the owner's address lands on his own home and holds only his service's data and cannot open another service;
    an account listed nowhere gets the "not added" page under the neutral platform name.
  * the owner inside a service: all administrator tabs and links; an emergency edit of a person is saved with his e-mail; names uploaded from a CSV file land in the
    open service under his name and not in any other service.
  * Mutation check: breaking the paused screen in the store makes the suite fail (it waits for the "under repair" screen and times out).
  * Screenshots reviewed (home with a paused card, the paused screen, choose service, the new service's team page).
  * Next: stage 8, the emulator runner so the owner can run the isolation tests against the real Firestore rules on his own computer.
- 2026-12-13: stage 8 done (the isolation tests the owner runs on his own computer).
  * `tests/rules/emulator.test.mjs` asks the REAL Firestore emulator the same 817 questions (`tests/rules/scenarios.mjs`) with the real `firestore.rules`.
    Command: `npm run test:rules` (= `firebase emulators:exec --only firestore --project demo-habib-girgis ...`). The project id starts with `demo-`, so it
    never touches the real Firebase project. The emulator listens on 127.0.0.1:8180 (`firebase.json`, block `emulators`). Packages pinned in `devDependencies`:
    `@firebase/rules-unit-testing` 4.0.1 + `firebase` 11.10.0 (they need only Node 18+). `npm test` does not pick this file up (it needs Java).
  * How the runner works: one Firestore handle per kind of person; the database is seeded with the rules switched off and put back after every allowed write;
    only a plain `permission-denied` counts as "denied" (an emulator that is down or invalid data stops the run, so it can never pass for the wrong reason);
    batches go through `writeBatch`; a first "canary" test proves the emulator answers with the project's rules.
  * HONEST LIMIT: it has NOT been run on the real emulator (this workspace has no internet, no emulator jar, no packages). What was checked instead, with a
    stand-in engine driven by the rules interpreter: it passes (53/53 test groups, 817 questions) with the real rules; an engine that allows everything fails
    all 53; an emulator that is down or missing stops the run with a clear message and a non-zero exit (never a pass); rules broken on purpose
    (the team look-up ignoring the service id, the pause ignored) fail 45 and 43 groups and name the wrong answers; the `npm run test:rules` quoting was run
    with a stand-in `firebase` command. The guides say this plainly: the owner's first run is the first real run.
  * `tests/rules-sim.test.js`: server timestamps inside the seed are now a day OLDER than the request (as in the real database), so a rule that compares an old
    stamp with `request.time` is seen failing here (one new scenario: re-marking attendance without a fresh stamp is refused); new tests check that every scenario
    is data the real Firestore SDK can send (no `undefined`, no dotted patch keys, paths of the right parity, batches that write the same document twice only
    with updates) and that this check itself notices bad data. 817 scenarios; unit tests 238/238; `check:comments` OK.
  * Guides: `docs/isolation-tests.en.md` and `docs/اختبارات-العزل.md` (what it is and is not, one-time setup: Node 20+, Firebase CLI, Java 21+ (25 recommended),
    `npm install`; how to read a good and a bad result; what to send back; when to run; a troubleshooting table).
  * Next: stage 9 (operations guides in Arabic and English, README, `npm run stamp`, zip, final check).
- 2026-12-15: stage 9 done (guides, README, release stamp, zip). THE WHOLE PLAN IS DONE; what is left is the owner's own set-up (below).
  * Operations guides (`docs/دليل-التشغيل.md`, `docs/operations-guide.en.md`) now cover the platform: an upgrade note for a single-service install (replace the files,
    re-paste the Firebase values into the new `public/js/config.js` and `.firebaserc`, publish the rules, become owner, `firebase deploy`, run the login-index check);
    Step 5 is now "create `owners/<your gmail, lower case>` with a field `note`" (also how to share ownership later); Step 9 says a service must exist first and that the
    owner can add the elderly servants himself; a new section "The platform: several services in one app" (create a service, add people, work inside a service as owner,
    name / logo / card lines, pause, move people, login-index check, a person in two services); a 10-minute acceptance test of the platform with two practice services;
    privacy bullets (the owner sees everything; services are kept apart only by the rules; guard the owner account); a free-tier paragraph for many services
    (NOT measured; Blaze plan with a budget alert is the safe setting); seven new troubleshooting rows; developer notes and the English glossary updated.
  * `README.md` (English and Arabic): platform paragraph, links to the isolation-test guides, new rows `test:rules` and `e2e:platform`, layout lines, and the plain
    statement of what has not been run for real.
  * `npm run stamp` -> release `2026-12-13-2cf6bd8c17` (66 files; the offline list in `public/sw.js` now holds the new platform files).
  * Zip `habib-girgis-app-2026-12-15.zip` (108 files, one top-level folder `habib-girgis-app/`, UTF-8 names for the two Arabic documents). Checked after extracting it
    into a fresh folder: byte-identical to the working copy (`diff -r`), `config.js` and `.firebaserc` still hold the `PASTE_*` placeholders (no real Firebase value
    or secret is inside), and every suite was run on that clean copy: unit 238/238, `check:comments` OK, browser main 59/59, features 88/88, platform 129/129, offline 23/23.
  * Still NOT verified by me (no internet in this workspace; the owner's first real run is the first real run): `npm run test:rules` on the real Firestore emulator,
    the new platform features against the real Firebase project, Google sign-in, the logo shrinking on real phones, and the read / write counts of many services on the free plan.
    Known limits: a paused service's writes that were still waiting offline may be refused after the phone reconnects; services cannot be deleted from the app (by design).
  * Owner's order of work: (1) replace the files and re-paste the two Firebase value blocks, (2) publish `firestore.rules`, (3) create the `owners/<gmail>` document,
    (4) `firebase deploy`, (5) sign in and press "فحص الفهرس وإكمال الناقص", (6) run the 10-minute platform acceptance test, (7) run `npm run test:rules`
    (Java 21+, Node 20+, Firebase CLI) and send the output back, (8) tell the administrators that he can see their data.
