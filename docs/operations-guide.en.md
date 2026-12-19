# Operations guide: St. Habib Girgis Fresh-Graduates Service app

An app for taking attendance with QR codes, following up on absent people (*iftiqad*, الافتقاد), **and keeping the service's accounts (monthly dues, donations and expenses)**, all from a phone. It installs like an app on the phone (a PWA), **works without internet**, and sends what it recorded when the connection comes back.

This guide explains the setup, which you do **once** (about one hour in total: setup, then the team, then finance). After that, servants simply open the app from a link.

> **Words used in this guide.** A **member** is a person the service serves (مخدوم). A **servant** is a volunteer who serves (خادم). The **Amin** (الأمين) is the service head, and the two **assistants** (المساعدان) are the other two administrators. Together they are the **admins** (الإدارة).
>
> **The app's screens and buttons are in Arabic.** Wherever you must tap something, this guide writes it in English and gives the Arabic label in parentheses. A full list is in the glossary at the end.

> **What you need:** a Google (Gmail) account for the Amin, a computer for the setup only, and no payment card. Everything in this guide fits in Firebase's free plan (the Spark plan).

> **Did you already publish the previous version (attendance and follow-up only)?** Do not start over; your data stays as it is. Do just two things: (1) publish the new security rules (Step 6), because they are what keeps finance closed to everyone except the admins, then (2) run `firebase deploy` (Step 7). The update reaches the servants' phones by itself (see "Updating the app on servants' phones"). Then continue from Step 9.

> **Did you already publish the single-service version (before the platform)?** Your data stays as it is. First put the new files in place of the old ones, then paste your Firebase values into the new `public/js/config.js` and your project id into `.firebaserc` again (Step 4). After that do four things: (1) publish the new security rules (Step 6), which now also keep the services apart; (2) make yourself the platform owner (Step 5); (3) run `firebase deploy` (Step 7); (4) open the app, then More (المزيد) → **Check the index and complete what is missing** (فحص الفهرس وإكمال الناقص), once. Your service then shows on the owner's home with its team and data untouched. After that read "The platform: several services in one app".

---

## The idea in one minute

- **The app** is a set of plain files uploaded to Firebase Hosting. Servants open it from a link and pin it to their home screen.
- **The data** (members, attendance, follow-ups, finance) lives in a Cloud Firestore database shared by all servants.
- **Sign-in** is with a Google account. Only people the Amin has added under "Team" can get in. It is enough to add a servant's e-mail there and send him the link: he opens it, signs in, and a servant profile is created for him automatically (so he shows up in attendance and in monthly dues).
- **Permissions:** the admins (the Amin and the two assistants) can edit everything. An ordinary servant records attendance, adds a new member, logs follow-ups, and sees every member's details and needs so that follow-up is informed.
- **Finance is for the admins only.** An ordinary servant sees no Finance tab and no figure from it, and the database itself refuses to let him read it. It is not just hidden on screen.
- **Finance model:** every servant owes a monthly due (usually 100 EGP), plus donations and expenses, and there is one balance that keeps accumulating, **with no month-end closing**. Every addition, edit and deletion is logged under the name of whoever did it.
- **Many services, one app.** The same app and database serve every service (for example the fourth-grade girls, the fifth-grade girls, and so on, up to about fourteen). Each service has its own team, members, attendance, follow-ups and finance, and **sees nothing of the others**. You, as the platform owner, can open any service to help in an emergency, pause one that has a serious problem, and move a class to next year's service by hand.

## What you asked for, and where to find it

| What you asked for | Where it is |
|---|---|
| Finance for the Amin and the assistants only | The **Finance** tab (الماليات) is not shown to anyone else, and the Firebase security rules refuse to let anyone else read or write finance (Step 6) |
| Add a user so they can open the link and get in | More (المزيد) → Team & permissions (الفريق والصلاحيات) → Add servant (إضافة خادم), then Send the link (إرسال الرابط) |
| The servant shows up in attendance and in dues | Automatic: the box "Create a servant profile for him" (إنشاء ملف خادم له) is ticked when you add him |
| A monthly due for every servant (about 100 EGP) | Finance → Settings (الإعدادات) → "Monthly amount per servant" (المبلغ الشهري لكل خادم) |
| A different amount for one servant, or an exemption | Finance → Settings → tap the servant's name |
| Partial or advance payments | Finance → Record a monthly payment (تسجيل شهرية) |
| Donations (from a servant, from Abouna the priest, or from others) | Finance → Add donation (إضافة تبرع) |
| Expenses (gifts, drinks, food, bookings, other) | Finance → Add expense (إضافة مصروف) |
| A balance that accumulates with no month-end closing | Finance → Summary (الملخص) |
| Edit or delete any entry, and record who did it | Tap the entry → Edit (تعديل) or Delete (حذف). Everything appears in the Change log (سجل التعديلات) under the name of whoever did it |
| Export everything day by day, with dates | Finance → Export to Excel (تصدير إلى Excel). Attendance: More → Settings & export (الإعدادات والتصدير) |
| App colors taken from the service logo | Navy `#003151` and gold `#fec34b` on every screen and card |
| The QR card in the design you sent | A person's profile → Attendance code (كود الحضور), or More → Print QR cards (طباعة بطاقات QR) |
| A button that clears the cache so updates reach everyone | More → Clear cache & update the app (مسح الكاش وتحديث التطبيق) |
| One app for many services, each with its own administrator, servants, data and finance | The **Services** tab (الخدمات) → **New service** (خدمة جديدة). The services are kept apart by the security rules (Step 6) |
| The owner sees and edits every service (emergencies, uploading names from Excel) | Services tab → **Open** (فتح) on any service: you work as its administrator and everything is recorded under your e-mail |
| The owner adds the Amin's e-mail, and any servant's e-mail, from inside a service | In the New service form, or inside the service: More → Team & permissions → Add servant |
| A different logo and name for each service | The service card → **Name & logo** (الاسم والشعار); the service's own administrators can also use More → Settings & export |
| Moving members from one service to another by hand | More → **Move members to another service** (نقل مخدومين إلى خدمة أخرى), or **Move to another service** (نقل لخدمة أخرى) on a person's profile |
| A pause button for a service on the owner's home page | The service card → **Pause** (إيقاف مؤقت). Its people then see "The service is under repair" |
| Isolation tests that I run on my own computer | `npm run test:rules`, explained step by step in `docs/isolation-tests.en.md` |

---

## Before you start: try the demo (optional, 3 minutes)

To see the app with made-up data before setting anything up:

1. Install **Node.js** (the LTS version) from <https://nodejs.org>.
2. Open the project folder in a terminal (Terminal / PowerShell) and run:

```bash
npm run serve
```

3. Open this in your browser: <http://localhost:5173/?demo>

You will find 26 made-up members and 5 servants, and every screen, including Finance (with a sample balance and some sample entries). Under More → "Try the roles" (تجربة الصلاحيات), switch the account between the platform owner, the administrators and a servant to see the difference: **the servant has no Finance tab**, and the owner gets the Services page (two small demo services, so you can try pausing one and moving people). Nothing is saved in the demo.

---

## Step 1: Create the Firebase project

1. Open <https://console.firebase.google.com> and sign in with the Amin's Gmail account.
2. Click **Create a project**.
3. Type a name in English, for example `habib-girgis-service`. It becomes part of the app's link, so **write it down**. Firebase may add digits at the end; that is normal.
4. Leave Google Analytics off (turn the option off), then click **Create project**.

## Step 2: Turn on Google sign-in

1. In the left menu: **Build**, then **Authentication**, then **Get started**.
2. On the **Sign-in method** tab choose **Google**, then **Enable**.
3. Type a project name that users will see, choose a support e-mail (yours), then **Save**.

## Step 3: Create the database

1. **Build**, then **Firestore Database**, then **Create database**.
2. Choose **Standard edition** if it asks for the type.
3. Choose the location **eur3 (Europe)** or **europe-west1**. **The location cannot be changed later.**
4. Choose **Start in production mode**, then **Create**. (The real rules are published in Step 6.)

## Step 4: Copy the app settings into config.js

1. Click the **gear icon** next to Project Overview, then **Project settings**.
2. Scroll to **Your apps** and click the web icon **`</>`**.
3. Type any name (for example `app`), do **not** enable Firebase Hosting here, then **Register app**.
4. A block of code with `firebaseConfig` appears. Copy these four values from it: `apiKey`, `authDomain`, `projectId` and `appId`.
5. Open the file `public/js/config.js` in any text editor (even Notepad) and paste the values in place of `PASTE_...`:

```js
firebase: {
  apiKey: 'AIza....',
  authDomain: 'habib-girgis-service.firebaseapp.com',
  projectId: 'habib-girgis-service',
  appId: '1:1234567890:web:abcdef',
},
```

> **Is the apiKey secret?** No. It is only an address for the project and appears in every web app. The real protection is signing in plus the security rules in Step 6.

6. Open the file `.firebaserc` (a hidden file in the main folder) and write your `projectId` in place of `PASTE_PROJECT_ID`.

(Optional) The same `config.js` file also has `platformName`, the name shown on the sign-in screen and under the installed app's icon (keep it equal to `name` in `public/manifest.webmanifest`). Its `serviceName` and `card` lines belong to a service made by hand before the platform existed and are used only until that service gets its own. **From now on every service has its own name, logo and two card lines, set inside the app** (see "The platform").

## Step 5: Make yourself the platform owner (by hand, once)

The platform owner is the person who can open every service and create new ones. The app can never make anybody an owner (the security rules forbid it), so you add yourself from the Firebase console, once:

1. In **Firestore Database** click **Start collection**.
2. Collection ID: `owners`, then **Next**.
3. Document ID: **your Gmail address in lowercase**, exactly, such as `name@gmail.com`
4. Add one field: name `note`, type string, value `platform owner`, then **Save**.

That is all: no service has to exist yet. You create the services from inside the app (see "The platform: several services in one app"), and for each one you can type the e-mail of its first administrator, who then adds his own servants.

- **If you already run the single-service version:** the service you made in Step 5 of the old guide (`services/habib-girgis`, with your own `staff` entry) stays exactly as it is, and shows on the owner's home as a service like any other.
- **To share the ownership later:** add one more document in `owners`, named with that person's Gmail address in lowercase. (Giving someone ownership of the Firebase project itself is a separate matter: Firebase → Project settings → Users and permissions.)

## Step 6: Publish the security rules

These rules stop anyone who is not allowed from reading or changing the data. They are also what makes **finance really admin-only** (for reading and for writing), and they stop the change log from being edited or deleted. **Do not skip this step.**

1. Open the file `firestore.rules` and copy all of it.
2. In Firebase: **Firestore Database**, then the **Rules** tab.
3. Delete the old content, paste the rules, then **Publish**.
4. A success message should appear with no red errors. If an error with a line number appears, do not continue: copy the file again in full, and if it persists, send me its text.

(The other way: the `firebase deploy` command in Step 7 also publishes the rules. And every time you receive a new version of the project, `firebase deploy` publishes the new rules with it.)

**Testing the rules before you publish a changed file.** The rules are what keep one service from seeing another. You can test them on your own computer with Google's own emulator, without touching your real data: `npm run test:rules`. The steps are in `docs/isolation-tests.en.md`. Run it once now, and before you publish any change to `firestore.rules`.

## Step 7: Put the app on the internet

1. Install **Node.js** (if you have not) from <https://nodejs.org>.
2. Open a terminal inside the project folder and run the commands in order:

```bash
npm install -g firebase-tools
firebase login
firebase deploy
```

   - `firebase login` opens the browser so you can sign in with the same Google account.
   - `firebase deploy` prepares the files, uploads them and uploads the rules. The first time it may ask to enable Hosting; accept.
3. At the end it prints two addresses: `https://...web.app` and `https://...firebaseapp.com`.

> **Use the address ending in `firebaseapp.com`** for the app. It is the one that works with Google sign-in on every browser.

Send this link to all the servants (the easiest way is from the Team screen, as in Step 9). Whenever you change anything in the files, run `firebase deploy` again and the update reaches the servants by itself (see "Updating the app on servants' phones").

## Step 8: Install the app on the phone

- **Android (Chrome):** open the link, then the ⋮ menu, then **Install app** or **Add to Home screen**.
- **iPhone (Safari only):** open the link, tap the Share button, then **Add to Home Screen**, then open the app from its icon and sign in from inside it.

The first time it opens, the app asks to sign in with Google, **which needs internet the first time only**. After that it opens and works without internet.

## Step 9: Add the team (and create servant profiles automatically)

> **A service must exist before this step.** In a new installation, open the app with your owner account and create the first service on the **Services** tab, typing the e-mail of its Amin (see "Create a service" in "The platform: several services in one app", further down). If you already run the single-service version, your service is already there.
>
> **Who does this step?** The Amin of each service, inside his own service. As the platform owner you can do the same for him inside any service (open it from the Services tab first), and that is the easy way for servants who find technology hard: ask them for their Gmail addresses and add them yourself.

Open the app with your account from the address ending in `firebaseapp.com` (it is the address that will be sent to the servants), then:

1. More (المزيد) → **Team & permissions** (الفريق والصلاحيات) → **Add servant** (إضافة خادم).
2. Type the servant's **Gmail address** and name (and his mobile number if you like, which then shows on his attendance card). Choose the **role** (الصلاحية): **Admin** (إدارة) for the Amin and the assistants, **Servant** (خادم) for everyone else.
3. Leave the box **"Create a servant profile for him"** (إنشاء ملف خادم له) ticked. That is what makes him appear in the attendance sheet and in the servants' monthly dues, with no further step.
4. After saving, a message appears with **"Send the link"** (إرسال الرابط). Tap it to send the app link on WhatsApp (or it is copied so you can paste it). You can also copy or share the link at any time from the "App link for servants" (رابط التطبيق للخدام) card at the top of the same screen.
5. The servant opens the link and signs in with Google using **the same e-mail**, and gets straight in. (The e-mail must match exactly what you typed.)
6. **You and the assistants:** because the first administrator of a service is created without a servant profile, you do not have one yet. On the Team screen you will see a notice counting who has no servant profile, with a button **"Create the missing servant profiles"** (إنشاء ملفات الخدام الناقصة). Tap it once, and a profile is created for each of you (or linked to an existing profile with the same name). If one of you does not pay dues, exempt him later in Finance → Settings.
7. Make sure the team has **three admins** (the Amin and the two assistants).

> You cannot change your own role, deactivate yourself or remove yourself; this protects you from locking yourself out. To suspend another servant temporarily, open his name and untick "Account active" (الحساب مفعّل).

## Step 10: Members, meetings and cards

1. Add the members in one of two ways:
   - **Import a ready-made list:** More → **Import members from a file** (استيراد مخدومين من ملف). Tap **Download a ready template** (تنزيل نموذج جاهز), fill it in Excel, save it as **CSV UTF-8**, then choose it. You get a preview showing what is ready, what is a duplicate and what has errors before anything is saved.
   - **One at a time:** the **+** button on the Members screen (المخدومون).
2. The servants you added in Step 9 already have their profiles (find them under Members → "Servants" (الخدام)). If you have a servant who will not use the app but whose attendance and dues you want to record, add him from Members with **+** and choose the type **Servant**. If you later add him to the Team with the same name, he is linked to his existing profile and is not duplicated.
3. From More → **Print QR cards** (طباعة بطاقات QR), print the cards and give each person his card, or open a person's profile, tap **Attendance code** (كود الحضور) and then **Share** (مشاركة) to send the card on WhatsApp (details under "The attendance card").
4. From More → **Meetings** (اللقاءات) → **Weekly schedule** (جدولة أسبوعية): choose the meeting day and the number of weeks (up to 12). Repeat this about every two months. Any meeting (a holiday, a feast) can be cancelled or edited.

## Step 11: Set up finance (admins, once)

1. Open the **Finance** tab (الماليات) in the bottom bar (only admins see it). The first time you will find "Set up finance first" (جهّز الماليات أولاً): tap **Set up finance** (إعداد الماليات).
2. Enter:
   - **Monthly amount per servant:** usually 100 EGP.
   - **First month collection starts:** choose an earlier month if you want to record dues paid before the app was used.
   - **Opening balance:** the money the service actually holds now (leave it 0 if you start from zero).
3. Save. Every servant now appears automatically under Monthly dues (الشهريات) with the amount due.
4. For anyone with a different amount, or who is exempt: Finance → **Settings** → tap his name (see "Finance" under Daily use).

> A servant you add **after** finance has started owes dues from the month he was added, not retroactively from the start month. To change that for one servant, use "Dues start from month" (يبدأ الاشتراك من شهر) in his arrangements.

## The platform: several services in one app

One app and one Firebase project serve all the services. Each service has **its own** administrators, servants, members, attendance, follow-ups and finance, and **sees nothing of the others**. The security rules enforce this, and they are written once for all services: adding a service is only data, never a change to the rules.

You, who made the Firebase project, are the **platform owner** (Step 5). You have a home of your own, the **Services** tab (الخدمات), and you can open any service and work in it as if you were its Amin.

> **Who sees what.** An administrator or a servant sees only his own service, and only while his e-mail is in that service's Team. The owner sees every service and **can change anything in it**. Whatever the owner changes inside a service is recorded under his e-mail, like any other administrator's change. **Tell the Amin of each service that you can see and edit their data**, and why: to help in emergencies.

### Your home: the Services tab

After you sign in you land on **Platform services** (خدمات المنصة): one card per service, with its name and logo and whether it is running (تعمل) or paused (متوقفة مؤقتاً). Each card has the buttons **Open** (فتح), **Team** (الفريق), **Name & logo** (الاسم والشعار) and **Pause** (إيقاف مؤقت) (or **Restart** (إعادة التشغيل) when it is paused). **New service** (خدمة جديدة) is at the top.

### Create a service

1. Services tab → **New service** (خدمة جديدة).
2. **Service name** (اسم الخدمة), for example "خدمة الصف الخامس الابتدائي - بنات".
3. **Service ID** (معرّف الخدمة): lowercase English letters, digits and hyphens, 2 to 40 characters, for example `primary-5-girls`. It is used inside the database and **cannot be changed after you create the service**.
4. The **two lines on the attendance card** (السطر الأول / السطر الثاني على الكارت), for example "الصف الخامس الابتدائي" and "بنات". If you leave the first line empty, the service name is printed there.
5. **Service logo** (شعار الخدمة), optional: **Choose a picture** (اختيار صورة). The app shrinks it by itself. Without one, the app's own logo is used.
6. **Service head (optional)** (أمين الخدمة): his Google e-mail and name. He signs in with that e-mail and adds his own servants. You can leave it empty and add him later from inside the service.
7. **Create the service** (إنشاء الخدمة). A message "Service created" (تم إنشاء الخدمة) offers **Open it** (فتحها).

Creating the service writes the service, its first administrator (with his entry in the login index) and the logo in one go. **A service cannot be deleted from the app**, on purpose, so that no tap can wipe a service's data. If you created one by mistake, rename it or pause it, or keep it as a practice service.

### Add people: the Amin's e-mail and any servant's e-mail

- **The first administrator** of a service: in the New service form, or later inside the service (More → Team & permissions → Add servant, with the role **Admin**).
- **The servants:** their Amin adds them (Step 9). **You can do it for him too:** open the service from the Services tab, then More → Team & permissions → Add servant. The person then only needs the link. This is the easy way for servants who find technology hard.
- Whoever is added through the app is also written into the login index automatically (see "When somebody cannot find his service").

### Work inside a service (emergencies, Excel uploads, fixes)

Tap **Open** (فتح) on a service card. A thin bar at the top says **Platform owner** (مالك المنصة) with a button to go back, and you have **all the administrator's tabs**: members, attendance, follow-up, Finance, and under More: Team, Import members from a file, Print QR cards, Settings & export. So you can fix a person's data, upload a list of names from an Excel/CSV file (Step 10), correct a finance entry or print the cards, exactly as the service's Amin could. Everything you do is recorded under **your** e-mail. To leave: More → **Back to the Services page** (العودة لصفحة الخدمات).

> You work in **one** service at a time. Look at the name at the top before you change anything.

### Name, logo and card lines

Each service has its own name, logo and the two lines printed on its attendance cards. The colors are the same for all. You change them from the service card (**Name & logo**), and the service's own administrators can change them too (More → Settings & export). The logo is shown in the top bar, on the "under repair" screen and on the cards.

### Pause a service

If something serious happens in a service (wrong data, a bad upload, a mess that needs time to fix), you can pause it:

1. On the service card tap **Pause** (إيقاف مؤقت).
2. Optionally write a message that its people will read (for example "We are fixing the attendance list, back tonight").
3. Tap **Pause the service now** (إيقاف الخدمة الآن).

From that moment the Amin and the servants of that service see **"The service is under repair"** (الخدمة تحت الإصلاح) with your message, and can neither see nor change any data: the database itself refuses them, it is not only hidden on the screen. **You** can still enter and fix things. To bring it back tap **Restart** (إعادة التشغيل) and confirm: their phones return to normal by themselves, with their data exactly as they left it.

> **Pause when nobody is recording.** A phone that recorded something while it had no internet and reconnects **after** the pause is refused by the database, so what it holds may not arrive. Before pausing, ask the team to check that no "waiting to send" badge (بانتظار الإرسال) shows, and if something is lost, record it again after the service is back.

### Move people to another service (for example when a class grows up)

Every year a class can move to the next one (for example "4th primary girls" to "5th primary girls"). You decide when, by hand:

1. More → **Move members to another service** (نقل مخدومين إلى خدمة أخرى) in the service where they are now, or **Move to another service** (نقل لخدمة أخرى) on a person's profile. (Create the target service first if it does not exist.)
2. Choose the **target service**, search by name or mobile, tick the people (or **Select all** (تحديد الكل)), tap **Move** (نقل) and confirm.
3. What happens to each person:
   - A **fresh record appears in the new service with the same attendance code**, so his **printed card keeps working**. He is assigned to nobody there. His details, needs and notes move with him.
   - In the old service he **stays, marked "Moved to another service"** (انتقل لخدمة أخرى), with his old attendance and follow-up history. If somebody scans his card in the old service, the app says he moved and records nothing.
   - **Not moved:** the attendance and follow-up history (it stays in the old service), and servants (only members move).
4. Moved by mistake? Move him back from the new service: the old record in the first service is brought back under the same code.

### When somebody cannot find his service (the login index)

The app finds a person's service from a small list kept in the database, the **login index**: one line per person per service, written automatically when somebody is added to a Team through the app. People added **from the Firebase console**, or **before the platform existed**, may have no line, so the app may not find their service.

The fix is one button: Services tab → More (المزيد) → **Login index** (فهرس الدخول) → **Check the index and complete what is missing** (فحص الفهرس وإكمال الناقص). It reads every team and adds only the missing lines (it never deletes or rewrites anything), then tells you how many it added. Run it once after upgrading from the single-service version, and whenever somebody says "This account is not added" (هذا الحساب غير مضاف) although he **is** in the Team.

### If one person serves in two services

For now each servant belongs to one service. If you add the same e-mail to two services, after signing in he gets a **Choose the service** (اختر الخدمة) screen, and he can switch later from More → **Switch service** (تبديل الخدمة).

### Testing the separation yourself

The security rules are what keep the services apart. To check them on your own computer, with Google's own emulator and without touching your data, follow `docs/isolation-tests.en.md` (the command is `npm run test:rules`).

---

## Acceptance test after publishing (10 minutes)

The security rules cannot be tried outside Firebase, so run through these steps once after publishing. **Do not skip steps 2 and 3**: they are the ones that prove finance is closed to everyone but the admins.

1. **As admin (your account):** sign in, add a test member, record his attendance, log a follow-up for him, then edit his details. If a "You do not have permission" message (ليست لديك صلاحية) appears at any step, see the troubleshooting table.
2. **Finance as admin:** open Finance (and finish "Set up finance" if you have not), then record a **monthly payment**, a **donation** (from "Abouna", for example) and an **expense**, in small amounts with the note "test". Check that **balance = opening balance + monthly payments + donations − expenses**. Open one entry and change its amount, then delete another. Open the Change log and check that the additions, the edit and the deletion are shown **under your name**, and try **Restore** (استرجاع) on the deleted entry. Then try Export to Excel and open one of the files.
3. **Add another e-mail of yours as a test servant** (from Team, with "Create a servant profile for him" ticked) and sign in with it from another browser or a private window. It must:
   - get in **straight away** with no other step, and its name must appear under Members → "Servants".
   - **not show** the Finance tab in the bottom bar, nor Team, nor Settings & export, nor Print QR cards under More.
   - if it types `…firebaseapp.com/#/finance` in the address bar, show "This page is for admins only" (هذه الصفحة للإدارة فقط).
4. **As a servant** (with the test account): record attendance, add a new person from "Add new person" (إضافة شخص جديد), and log a follow-up. Check that you can **not** edit or delete an existing member's details.
5. **The attendance card:** open a member's profile and tap **Attendance code**. The navy card with the gold frame should appear. Tap **Save image** (حفظ الصورة), then scan the code with the app's Attendance camera and check that it recognises the person.
6. **Offline:** open the app, turn on airplane mode, record a person's attendance, then turn airplane mode off. Check that the "waiting to send" badge (بانتظار الإرسال) disappears and that the record shows up on the other device.
7. **Updating:** More → the "App update" (تحديث التطبيق) card → **Check for update** (البحث عن تحديث). It should say "You are using the latest version of the app" and show the version number in the card.
8. **Clean-up:** delete the test member and the test servant (from Team, then from Members), and delete the test finance entries from Finance → Transactions (العمليات). The deleted entries stay written in the Change log, because it is never wiped; that is what it is for.

## Acceptance test of the platform (10 minutes)

After the test above (or after upgrading), prove the separation and the owner's tools once. Use two practice services; they cost nothing.

1. **As owner:** sign in. You land on **Platform services**. If instead you see "Could not load the list of services" (تعذّر تحميل قائمة الخدمات), see Troubleshooting.
2. **Create two practice services:** "تجربة 1" (ID `practice-1`, with a **second e-mail of yours** as its service head) and "تجربة 2" (ID `practice-2`, no head). Open "تجربة 1" as the owner (it is empty), and add one test member.
3. **As the test head** (the second e-mail, in another browser or a private window): he enters **straight into "تجربة 1" and nothing else**. He sees the one test member and **none of the people of your real service**. If he types `…firebaseapp.com/#/services` in the address bar he lands back on his own home.
4. **Pause** "تجربة 1" with a note. The test head sees "The service is under repair" with your note, and no tabs and no data. You can still open it. **Restart** it: he is back in without signing in again.
5. **Move:** in "تجربة 1" open More → Move members to another service, move the test member to "تجربة 2", and check that he shows there, and in "تجربة 1" he shows as "Moved to another service".
6. **The login index:** More → Check the index and complete what is missing. It should say the index is sound (or add a few lines the first time).
7. **The isolation test on your computer:** `npm run test:rules` (see `docs/isolation-tests.en.md`). It must end with `fail 0`.
8. **Clean-up:** a service cannot be deleted from the app, so leave the two practice services **paused** (or keep one as a place to train new administrators) and remove the test e-mail from the Team of "تجربة 1".

---

## Daily use

**At the meeting:**
1. Attendance (الحضور), then **Scan QR with the camera** (مسح QR بالكاميرا), and point the camera at each person's card. A sound plays and a green message shows his name.
2. If he did not bring his card: search by name or number and tap **Present** (حضر), or **Excused** (معتذر) if he sent an excuse.
3. A new person: **Add new person** (name and number only) and his attendance is recorded straight away. The rest of his details are filled in later.
4. Recording never duplicates: if a code is scanned twice, "Already recorded" (مسجَّل بالفعل) appears with the time and who recorded it.

**After the meeting (follow-up):**
1. The **Follow-up** screen (الافتقاد) lists who needs following up: repeated absence (3 consecutive absences by default), whoever missed the last meeting, whoever is due a follow-up, and whoever was marked "needs intervention".
2. Tap **Call** or **WhatsApp**, then **Log follow-up** and write what was said and his needs, and set the date of the next follow-up.
3. Every servant sees the follow-up notes and the member's needs, so that follow-up is informed.

**Admins:** change a person's status (active, irregular, lapsed, moved to another service), assign a servant responsible for his follow-up, edit and delete details, the team, settings, export, and finance.

An excused absence **does not break** the absence counter and does not increase it. Someone who "moved to another service" does not appear in the follow-up lists. Trips and activities are not counted as absences by default.

### Finance (admins only)

The **Finance** tab (الماليات) is shown only to the Amin and the assistants. It has five sections in a bar at the top of the screen: **Summary** (الملخص), **Monthly dues** (الشهريات), **Transactions** (العمليات), **Change log** (سجل التعديلات) and **Settings** (الإعدادات).

**Balance** = opening balance + servants' monthly payments + donations − expenses. It accumulates from month to month **with no closing at all**: the app never asks you to close the month and never resets anything. The "Monthly summary" in the export is just a view of what happened in that month.

**Recording a monthly payment:** "Record a monthly payment" (تسجيل شهرية), or the "Pay" (دفع) button next to a servant's name. Choose the servant, and the app suggests the first month that still has something due and shows the amount due, paid and remaining. Enter the amount and the payment date.
- **Less than due** = a **partial** payment (جزئي): it shows "partial" with the remainder, and can be completed at any time.
- **More than due** = the rest is applied automatically to the **following months** (an advance payment). Example: the due is 100 and the servant pays 250 in January, so January 100, February 100 and March 50 (partial) are recorded. If you want it all recorded against one month, tick "Don't spread the excess over the following months" (لا توزّع الزيادة على الشهور التالية).
- An old month that was never paid: change "For month" (عن شهر) to that month. The date is the day the payment was actually made.

**Recording a donation:** "Add donation" (إضافة تبرع), then choose the **donor**: a **servant** (خادم, picked from the list), **Abouna** (أبونا, the priest) or **other** (آخر, and type a name if you like), then the amount and the date received.

**Recording an expense:** "Add expense" (إضافة مصروف), then choose the type: **gifts** (هدايا), **drinks** (مشروبات), **food** (مأكولات), **bookings** (حجوزات) or **other** (أخرى), and type the description (for example "birthday gifts"), the amount and the date spent.

**Monthly dues:** choose the month with the arrows or the list, and you see the amount due, collected and remaining, and you can filter by status (not paid, partial, paid…). Tap a **servant's name** to open his **account** (حساب خادم): the amount due so far, paid, owed and paid in advance, and all his months (tap a month to record a payment for it).

**The monthly amount and servants' arrangements (Finance → Settings):**
- **The monthly amount for all servants:** the "Change the monthly amount" (تغيير المبلغ الشهري) button, then the new amount and the month it applies from. Earlier months keep their amount, so old accounts do not change.
- **A servant with a special arrangement:** tap his name, then choose what is needed: **a special monthly amount**, **fully exempt**, **exempt months**, **dues start from month**, or **last month of dues** (if he moved to another service).
- Someone whose status is "lapsed" or "moved to another service" is not asked for dues on the Monthly dues screen.
- **Collection start and opening balance:** the "Edit" (تعديل) button in Settings.

**Editing or deleting any entry:** tap it in Summary or Transactions and you see its details, who recorded it and who last edited it, with **Edit** and **Delete**. After a delete, an **Undo** (تراجع) button shows for a few seconds, and after that you can **Restore** it from the Change log.

**Change log:** every addition, edit and deletion (and also a change of the monthly amount, of servants' arrangements and of the finance settings) is recorded there under the name of whoever did it, with the day and time. The log cannot be edited or deleted from the app, and the security rules forbid it too. Viewing it needs internet.

**Export:** "Export to Excel" (in Summary, Monthly dues, Transactions or Settings). Choose the period: **whole period** (كل الفترة), **this month** (هذا الشهر) or **a specific period** (فترة محددة, from a date to a date), then download what you need:
- **Day-by-day transactions statement** (كشف العمليات بالأيام): every entry with its date, in or out, **the balance after it**, and who recorded it.
- **Daily summary** (ملخص يومي): for each day, the money in, the money out and the balance at its end.
- **Monthly dues table** (جدول الشهريات): every servant in every month: paid, owed and exempt.
- **Monthly summary** (ملخص شهري): each month's income and its expenses by category, and the balance.

The files are CSV and open directly in Excel in Arabic. The numbers in them are real numbers that can be summed, and the dates are year-month-day like the attendance file. If the letters appear as strange symbols, open them in Excel through **Data → From Text/CSV** and choose UTF-8.

---

## The attendance card

Every member and servant has a card in the service's design: a navy background with a double gold frame, the logo in a circle, the titles "أسرة القديس حبيب جرجس" and "لحديثي التخرج", the QR code inside a white box, then the name, a line reading "Member attendance card" (كارت حضور مخدوم) or "Servant attendance card" (كارت حضور خادم), and the mobile number.

- **One person's card:** open his profile → **Attendance code** (كود الحضور) → **Save image** (حفظ الصورة; a PNG image is saved on the device) or **Share** (مشاركة; it opens the phone's share sheet so you can send it on WhatsApp).
- **Printing many cards:** More → **Print QR cards** (طباعة بطاقات QR): choose Members, Servants or All, then **Print**. **Nine cards are printed on each A4 page**; print, then cut the cards out. In the print dialog tick **Background graphics** if the cards come out white. On a phone choose "Save as PDF".
- **The two texts under the logo** are changed in `public/js/config.js` (the `card` line), and the logo is the file `public/icons/icon-512.png`.
- The code holds no personal data. If a card is lost: open the person's profile → **New code** (كود جديد), and the old one stops working.

## Updating the app on servants' phones

After every `firebase deploy`, the new version reaches the servants in four ways, from the easiest to the strongest:

1. **Automatically:** every phone that opens the app, or comes back to it after being away, or about once an hour, checks for a new version and downloads it in the background. When it is ready, a message "A new app update is available" (يتوفر تحديث جديد للتطبيق) appears with an **Update now** (تحديث الآن) button. If nobody taps it, the downloaded version is applied by itself the next time the app is opened.
2. **By hand:** More → the **App update** (تحديث التطبيق) card → **Check for update** (البحث عن تحديث). If a new version exists the button becomes **Update now**; otherwise it says "You are using the latest version of the app". The version number is written in the card, so you can compare two phones. (The same card is in "System information" (معلومات النظام).)
3. **Clear the cache:** the **Clear cache & update the app** (مسح الكاش وتحديث التطبيق) button in the same card. It deletes the app files stored on the phone and downloads the latest version from the internet. **It deletes no data:** members, attendance, finance and anything not yet sent are all kept. It needs internet.
4. **The app will not open at all:** open `…firebaseapp.com/reset.html` in the browser. The page clears the stored files and opens the app afresh, and it does not touch the data or the sign-in.

---

## Working offline: what you should know

- The first sign-in on any device needs internet. After that the app opens without a connection.
- While offline, a **"No internet"** (بدون إنترنت) badge shows. Recording continues, and **"Waiting to send"** (بانتظار الإرسال) shows until the connection returns.
- **Do not log out** and do not clear the browser's data while the device holds entries waiting to be sent. The app itself warns you about this. (The "Clear cache & update the app" button is safe: it does not wipe those entries.)
- What you see offline is the last data loaded on the device. Other people's updates arrive when you reconnect.
- If two servants record the same person at the same time while offline, there is only one record (no duplicate), and the later one is shown.
- **Finance** works offline too, on an admin's device that has opened it once with internet; what you record shows "waiting to send" and is sent when the connection returns. The **Change log** and the backup need internet.

## Privacy and security

- The QR code holds a random token with **no personal data**, and it is useless on its own without the app. If a card is lost: open the person's profile, then **New code**, and the old one stops working.
- Every servant sees every member's details and needs (as you decided). Write in the notes only what follow-up requires, and tell the servants these are a trust: not to be photographed and not to leave the service.
- **Finance** is seen and edited only by the Amin and the assistants. This is enforced in the screens **and in the security rules** (Step 6): an ordinary servant's account cannot read any financial record, even if he tried from outside the app. So give the "Admin" role only to those you want to see and edit finance (it is also the role that manages the team).
- **The change log is written by the app** with every financial entry, and the security rules stop it from being edited or deleted. But the rules **cannot** force every financial write to leave a log record: someone who writes into the database directly from the Firebase console (which belongs to the project owner) leaves no trace in it. The log is designed for review among the three admins and for catching mistakes, not for preventing deliberate tampering by the project owner. So keep ownership of the Firebase project with the Amin.
- Turn on **2-step verification** on the Google accounts of the Amin and the assistants.
- When a servant leaves the service: Team, open him, then **Remove** (إزالة), or suspend him by unticking "Account active". He is out of the app immediately on every device. His old records and his servant profile stay as they are.
- Exported files (Excel and JSON) contain phone numbers, notes and finance figures, so keep them somewhere safe and send them to no one outside the admins.
- **The platform owner sees everything.** As owner of the Firebase project, you (and anyone you add to `owners`) can read and change every service's data, finance included, and the security rules do not stand in the way, because the owner is the one who has to repair things. Changes made through the app are recorded under the owner's e-mail. **Tell every Amin** that you can see their data.
- **The services are kept apart by the security rules**, not by separate databases, so a mistake in the rules is the only way one service could see another. That is why the isolation test (`npm run test:rules`) exists: run it before you publish any change to the rules.
- **Guard the owner account.** Turn on 2-step verification on it, and never share its password. To let a second person act as owner, add his Gmail as another document in `owners` (Step 5) instead of sharing yours.

## Backup

From More → **Settings & export** (الإعدادات والتصدير), download a **full backup (JSON)** once a month and keep it somewhere safe (for example the Amin's own Google Drive). It covers members, attendance, follow-ups **and all of finance** (entries, the change log, servants' arrangements and the finance settings), and downloading it needs internet. Also download the **members list**, the **attendance table** and **finance day by day** (Excel files) whenever you need them.

An honest note: the backup is for safekeeping and review, **and the app has no restore button**. If you ever need to restore it into a new project, a developer is needed to import the file.

## The free tier: is it enough?

The free plan (Spark) gives you about **50,000 reads and 20,000 writes per day** in Firestore. That is usually enough for a service of three admins, a handful of servants and about 150 members, but it is an **estimate that has not been measured on real use**: every device that opens the app reads the members list, and every attendance record reaches the other servants' devices. So watch the usage for the first two weeks in Firebase, then **Firestore Database**, then the **Usage** tab.

**Finance** is loaded only on the admins' devices (three people), so it adds nothing to the other servants' usage. Every financial entry writes one document for the entry and another in the log (two writes). All entries are read the first time it opens on a device, and they may all be re-read after a long disconnection, so reads grow slowly over the years with the number of entries (a few hundred a year is expected). This too is an estimate that has not been measured.

**With many services the numbers add up.** Roughly, each busy service uses what the single service used to, so about fourteen services use about fourteen times as much. The security rules also look up the person's team entry and the service document to decide, and Firebase counts those look-ups as reads (a few extra reads for each write). All of this is an **estimate that has not been measured**: watch the Usage tab from the first week, and if the services together approach 50,000 reads or 20,000 writes a day, upgrade to the Blaze plan with a budget alert. Nothing changes in the app.

**If you go over the free limit, Firebase does not bill you automatically, but it stops this product.** Firebase's official page says the stop may last until the end of the month. The app tries to send what you recorded later. If you get close to the limit, upgrade the project to the Blaze plan (pay as you go, which needs a payment card) and turn on a budget alert. You do not need to change anything in the app.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| A page "The app needs initial setup" appears | The Firebase settings were not pasted into `public/js/config.js` (Step 4), or you did not run `firebase deploy` again after pasting. |
| "This account is not added" (هذا الحساب غير مضاف) | The e-mail is not in the Team of a service, or it was typed in different letters (a Team entry made by hand in the console must have the e-mail in **lowercase** as its document ID). For you, the owner, it means the `owners` document of Step 5 is missing, or its ID is not exactly your Gmail address in lowercase. |
| After sign-in: "You do not have permission for this operation" (ليست لديك صلاحية لهذه العملية) | The rules were not published (Step 6), or the fields in the `staff` document are missing or the wrong type (`active` must be boolean). |
| In Finance: "Could not load finance" (تعذّر تحميل الماليات) with `permission-denied` | The new rules were not published (Step 6), or your account is not "Admin". Publish the rules, then tap **Try again** (إعادة المحاولة). |
| "This page is for admins only" for a servant you want to see finance | His role is "Servant". Change it to "Admin" from Team. |
| A servant you added does not appear in attendance or in dues | He has no servant profile. Open him in Team, then **Create a servant profile**, or tap **Create the missing servant profiles**. |
| A servant says he cannot sign in | Check that he uses the Google account with **the same e-mail** typed in Team, that "Account active" is ticked, and that he opens the address ending in `firebaseapp.com`. |
| The Google sign-in window does not open | Allow pop-ups for the site. Make sure you are opening the `firebaseapp.com` address. If you use another address, add it in Authentication, then Settings, then **Authorized domains**. |
| The camera does not work | Allow the app to use the camera in the phone's settings. At any time you can use **manual search** or **from a photo**. |
| Printed cards come out white | In the print dialog tick **Background graphics**. Or save the card as an image from "Attendance code" and send it to be printed. |
| An old app shows after an update | More → the "App update" card → **Check for update**, then **Update now**. If nothing changes: **Clear cache & update the app** (it deletes no data). |
| The app does not open or shows blank after an update | Open `…firebaseapp.com/reset.html` in the browser (it only clears the stored files, then opens the app). |
| The "waiting to send" badge does not go away | Check the internet connection and wait a minute. Do not log out. |
| Arabic digits in the import file | They are accepted. So are dates like `15/03/1999` or `1999-03-15`. |
| Strange Arabic letters when opening an export file | Open it from Excel through **Data → From Text/CSV** and choose UTF-8. |
| The owner's home says "Could not load the list of services" (تعذّر تحميل قائمة الخدمات) | Your e-mail is not an owner. Check the document in `owners` (Step 5): its ID must be your Gmail in lowercase. Or the new rules were not published (Step 6). |
| An administrator or servant sees "This account is not added" (هذا الحساب غير مضاف) though he is in a Team | Check that he is in the Team of the **right service**, with exactly the same e-mail. If he was added from the Firebase console, run **Check the index and complete what is missing** (More, owner only). |
| Everybody of one service sees "The service is under repair" (الخدمة تحت الإصلاح) | You paused it. Services tab → **Restart** (إعادة التشغيل) on its card. |
| After a pause a servant says something he recorded did not arrive | It was recorded on a phone that was offline during the pause, and the database refused it. Record it again. Pause when nobody is recording. |
| A person's old card shows "moved to another service" (انتقل لخدمة أخرى) | He was moved. The same card works in his new service; in the old one the app only tells you that he moved. |
| A servant is asked to "Choose the service" (اختر الخدمة) | His e-mail is in two Teams. That is allowed: he picks one, and can switch from More. |
| I created a service by mistake | A service cannot be deleted from the app. Rename it (Name & logo) and pause it, or keep it as a practice service. |

To see the system's state (version, sync, offline operation): More, then **System information** (معلومات النظام).

---

## Notes for the developer

- Main files: `public/js/config.js` (settings), `firestore.rules` (rules), `firebase.json` (hosting).
- Commands: `npm test` (logic tests, the consistency of the rules with what the app writes, and the isolation questions answered by an interpreter of the rules; no network), `npm run check:comments`, and `npm run e2e`, `npm run e2e:features`, `npm run e2e:offline` and `npm run e2e:platform` (the owner's flows), which are optional browser tests (they need Playwright). The first two and `e2e:platform` need a local server: run `npm run serve` in one terminal and the test in another. `e2e:offline` starts its own server on a temporary copy. **`npm run test:rules`** asks the real Firestore emulator the same isolation questions (it needs Java: see `docs/isolation-tests.en.md`).
- **All code comments are in English** (UI text stays in Arabic). `npm run check:comments` checks this and is part of `npm test`, so it fails if an Arabic comment appears.
- `npm run stamp` stamps a new version and refreshes the list of files cached for offline use, and runs automatically before `firebase deploy`. **Do not upload the files to another host without running it**, or the servants' devices will not learn there is a new version.
- To avoid depending on an external CDN for the fallback QR reader (for iPhone): `npm run vendor`, then `firebase deploy`.
- Data: `owners/{email}` (platform owners, made by hand), `userServices/{email}/services/{serviceId}` (the login index), and `services/{serviceId}` with its fields (name, card lines, `paused`, `pauseNote`...) and the sub-collections `branding/main` (the logo), `staff`, `members`, `meetings`, `attendance`, `followups`, `ledger`, `ledgerLog`, `duesPlans` and `financeConfig`. The last four are finance, and only administrators (and the owner) can read or write them. The change log `ledgerLog` is create-only: it is never edited or deleted. **A new service is only data** (created from the app): the rules are generic and never change for it. A batch holds at most 4 writes (`RULES_SAFE_BATCH`), because each administrator write costs up to 4 look-ups in the rules and Firestore allows 20 per batch.
- The card logo is `public/icons/icon-512.png`, and the card design is one table (`CARD`) in `public/js/ui/qr.js` used by the vector drawing (screen and print) and by the saved PNG, so the look stays identical.
- **What has not been run for real:** the connection to Firebase and the security rules cannot be run outside your project. The rules were checked in three ways: by reading; by a consistency test (`tests/rules-consistency.test.js`) that verifies that every document the app writes matches the rules' conditions; and by an interpreter of the rules (`tests/helpers/rules-sim.mjs`) that answers more than 800 isolation questions (`tests/rules/scenarios.mjs`). But none of that is Google's real engine. The same questions are written to be asked to the real emulator with `npm run test:rules`, and **that file was written without being able to run it** (no internet in the workspace where it was made), so your first run is its first real run (`docs/isolation-tests.en.md`). That is why the **acceptance tests** above are necessary after publishing.

---

## Glossary: the app's Arabic labels and what they mean

**Bottom bar**

| Arabic | English |
|---|---|
| الرئيسية | Home |
| الحضور | Attendance |
| المخدومون | Members |
| الافتقاد | Follow-up |
| الماليات | Finance (admins only) |
| المزيد | More |

**More screen**

| Arabic | English |
|---|---|
| اللقاءات | Meetings |
| الفريق والصلاحيات | Team & permissions |
| استيراد مخدومين من ملف | Import members from a file |
| طباعة بطاقات QR | Print QR cards |
| الإعدادات والتصدير | Settings & export |
| معلومات النظام | System information |
| تحديث التطبيق (card) | App update |
| البحث عن تحديث | Check for update |
| تحديث الآن | Update now |
| مسح الكاش وتحديث التطبيق | Clear cache & update the app |
| تجربة الصلاحيات (demo only) | Try the roles |
| تسجيل الخروج | Log out |

**Team**

| Arabic | English |
|---|---|
| إضافة خادم | Add servant |
| إنشاء ملف خادم له | Create a servant profile for him |
| إرسال الرابط | Send the link |
| رابط التطبيق للخدام | App link for servants |
| إنشاء ملفات الخدام الناقصة | Create the missing servant profiles |
| الحساب مفعّل | Account active |
| إزالة | Remove |
| إدارة / خادم | Admin / Servant |

**Finance**

| Arabic | English |
|---|---|
| الملخص | Summary |
| الشهريات | Monthly dues |
| العمليات | Transactions |
| سجل التعديلات | Change log |
| الإعدادات | Settings |
| جهّز الماليات أولاً / إعداد الماليات | Set up finance first / Set up finance |
| تسجيل شهرية | Record a monthly payment |
| إضافة تبرع | Add donation |
| إضافة مصروف | Add expense |
| دفع | Pay |
| عن شهر | For month |
| لا توزّع الزيادة على الشهور التالية | Don't spread the excess over the following months |
| خادم / أبونا / آخر (المتبرع) | Servant / Abouna (the priest) / Other (the donor) |
| هدايا / مشروبات / مأكولات / حجوزات / أخرى | Gifts / Drinks / Food / Bookings / Other |
| مسدّد / جزئي / لم يدفع / معفى | Paid / Partial / Not paid / Exempt |
| حساب خادم | Servant account |
| ترتيبات | Arrangements |
| المبلغ الشهري لكل خادم | Monthly amount per servant |
| تغيير المبلغ الشهري | Change the monthly amount |
| بداية التحصيل والرصيد الافتتاحي | Collection start & opening balance |
| مبلغ شهري خاص به | A special monthly amount |
| معفى من الاشتراك بالكامل | Fully exempt |
| شهور معفى فيها | Exempt months |
| يبدأ الاشتراك من شهر | Dues start from month |
| آخر شهر عليه اشتراك | Last month of dues |
| تعديل / حذف / تراجع / استرجاع | Edit / Delete / Undo / Restore |
| تصدير إلى Excel | Export to Excel |
| كل الفترة / هذا الشهر / فترة محددة | Whole period / This month / A specific period |
| كشف العمليات بالأيام | Day-by-day transactions statement |
| ملخص يومي | Daily summary |
| جدول الشهريات | Monthly dues table |
| ملخص شهري | Monthly summary |

**Attendance and cards**

| Arabic | English |
|---|---|
| مسح QR بالكاميرا | Scan QR with the camera |
| حضر / معتذر | Present / Excused |
| إضافة شخص جديد | Add new person |
| كود الحضور | Attendance code (the card) |
| حفظ الصورة / مشاركة | Save image / Share |
| كود جديد | New code |
| كارت حضور مخدوم / كارت حضور خادم | Member attendance card / Servant attendance card |
| بانتظار الإرسال | Waiting to send |
| بدون إنترنت | No internet |

**The platform (owner)**

| Arabic | English |
|---|---|
| الخدمات (bottom tab) | Services |
| خدمات المنصة | Platform services |
| مالك المنصة | Platform owner |
| خدمة جديدة / إنشاء الخدمة | New service / Create the service |
| اسم الخدمة / معرّف الخدمة | Service name / Service ID |
| شعار الخدمة / اختيار صورة | Service logo / Choose a picture |
| أمين الخدمة | Service head |
| فتح | Open |
| الفريق | Team |
| الاسم والشعار | Name & logo |
| تعمل / متوقفة مؤقتاً | Running / Paused |
| إيقاف مؤقت / إيقاف الخدمة الآن | Pause / Pause the service now |
| إعادة التشغيل | Restart |
| الخدمة تحت الإصلاح | The service is under repair |
| العودة لصفحة الخدمات | Back to the Services page |
| تبديل الخدمة / اختر الخدمة | Switch service / Choose the service |
| نقل مخدومين إلى خدمة أخرى | Move members to another service |
| نقل لخدمة أخرى | Move to another service (on a person's profile) |
| انتقل لخدمة أخرى | Moved to another service (a person's status) |
| تحديد الكل / نقل | Select all / Move |
| فهرس الدخول | Login index |
| فحص الفهرس وإكمال الناقص | Check the index and complete what is missing |
