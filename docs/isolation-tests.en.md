# Isolation tests on your own computer

*The command is `npm run test:rules`. Setup once (about 20–30 minutes), then one command whenever you want to check.*

> **In one sentence.** The test starts a pretend copy of Firestore on your computer, gives it the real `firestore.rules` file, and asks it about 800 questions, such as *"may the administrator of service A read a member of service B?"* (it must say **no**) or *"may the owner pause a service?"* (it must say **yes**). It then checks that every single answer is the one the design requires.

All the services live in **one** database. What keeps them apart is the rules file, so a mistake in that file is the only way one service could ever see another service's data. That is why this is the most important check of the platform.

---

## What it is, and what it is not

- **It runs only on your computer.** It never connects to your real Firebase project, never reads or writes your real data, and you do not have to sign in to anything. The pretend project is called `demo-habib-girgis`; the `demo-` at the start of the name is how Firebase's tools know it is a local, pretend project.
- **It uses Google's own rules engine** (the "Firestore emulator", a program Google publishes). That is the one thing my other tests cannot give you: the questions inside `npm test` are answered by a small program that *I wrote to imitate* the engine. The same questions, asked to the real engine, are the check to trust.
- **It checks the file `firestore.rules`**, exactly as it is in the project folder.

### What the questions cover

| Group of questions | What it checks (examples) |
|---|---|
| **Sweep** (the biggest group) | For each kind of data in a service (team, members, meetings, attendance, follow-ups, ledger, change log, dues plans, finance settings) and for each action (list, read, create, edit, delete): the answer for **its own admin, its own servant, the admin of ANOTHER service, a servant of another service, a stranger, a suspended servant, the team of a PAUSED service, and the owner** |
| **Doors** | Signed-out people, an e-mail Google has not verified, a stranger asking for their own team entry, nobody can make himself an admin, a servant cannot promote himself, attendance and follow-ups cannot be written in somebody else's name |
| **Validators** | Bad data is refused even when the owner sends it (a name that is too short, an unknown field, a negative amount, a forged time) |
| **Service document** | The owner creates, renames, pauses and resumes a service. An admin can rename his own service but cannot pause it. Nobody can delete a service from the app |
| **Owners** | Nobody can make himself an owner from the app, and nobody can list the owners |
| **Login index** | Everybody reads only his own entries; an admin writes entries only for his own service; the owner repairs any |
| **Logo** | PNG, JPEG or WebP only (no SVG, no web address), with a size ceiling |
| **Owner support** | The owner adds a first admin, uploads members, fixes a member and moves people between services, in any service, a paused one too. Even he cannot rewrite the change log |
| **Batches** | Several writes sent together (an import, adding a team member, finance entries, moving people, creating a service) pass as a whole or are refused as a whole, and stay inside Firestore's limit on look-ups |

### What it does not prove

1. **That the rules published in your Firebase project are this file.** The test reads the file in the folder, not the project. After it passes, publish the file (`firebase deploy --only firestore:rules`, or paste it in the console as in Step 6 of the operations guide).
2. **That the app's screens behave.** That is what the browser tests (`npm run e2e…`) are for.
3. **Your real data**, Google sign-in, or the free-plan limits.

> **An honest note about this test.** I wrote it in a workspace with no internet connection, so I could not download Google's emulator, and **I have not run it against the real emulator**. What I did check:
> - the test's own mechanics, against a stand-in engine: with the real rules it passes, and when I **break the rules on purpose** (for example, letting a service read another service's team, or ignoring the pause) it fails and names the wrong answers; when the emulator is not running it stops with a clear message instead of "passing";
> - that every question is data that Firestore accepts, so a surprise is about the rules and not about the data.
>
> So **your first run is the first real run**. If something unexpected fails, that is not a disaster: it is exactly what the test exists for. Send me the output (see "If a test fails" below).

---

## Setup, once

You need four things: Node.js 20 or newer, the Firebase command-line tool, Java, and the test packages of the project.

**1. Open a terminal inside the project folder** (the folder that contains `package.json` and `firebase.json`).
- Windows: open the folder in File Explorer, click the address bar, type `cmd` and press Enter.
- Mac: open Terminal, type `cd ` (with a space after it), drag the folder into the window, press Enter.

**2. Check Node.js.**

```bash
node --version
```

It must print `v20` or a higher number. If it does not (or the command is not found), install the current "LTS" version from <https://nodejs.org>, then open a new terminal.

**3. Update the Firebase tool** (you installed it to run `firebase deploy`; the latest version avoids problems with the emulator).

```bash
npm install -g firebase-tools@latest
firebase --version
```

**4. Install Java.** The emulator is a Java program, so the computer needs **Java 21 or newer**. Version **25** (the newest long-term release) is the one to choose; with 21 the tool prints a warning but works.
- Download the free **Temurin** JDK from <https://adoptium.net>: pick your system and the newest "LTS" number, and install it with the default options. If the installer offers **"Add to PATH"** or **"Set JAVA_HOME"**, turn them **on**.
- **Close the terminal and open a new one.** (A terminal that was open during the installation does not know about Java yet. This is the most common reason for a failure.)
- Check:

```bash
java -version
```

It should print a line that starts with `openjdk version "25` (or `"21`).

**5. Install the project's test packages** (in the project folder):

```bash
npm install
```

It downloads two packages the test needs (`@firebase/rules-unit-testing` and `firebase`) into a `node_modules` folder inside the project. That folder is never uploaded by `firebase deploy` and is not part of the zip. It takes a minute or two; yellow `npm warn` lines are normal.

---

## Run the test

```bash
npm run test:rules
```

- **The first time only**, the Firebase tool downloads the emulator (a Java file) into a hidden folder in your user folder (`.cache/firebase/emulators`). That needs internet this once. Later runs need none and usually take well under two minutes.
- Windows may ask whether to allow Java through the firewall. Choose **Allow** (private networks). The test only talks to your own computer.
- When the test ends, the emulator shuts itself down and you get your prompt back.

### A good result

```
▶ Firestore security rules on the real emulator
  ✔ the emulator answers, with the rules of this project loaded (45ms)
  ℹ firestore.rules sha256 f4c71fec5737; 817 scenarios in 52 groups
  ✔ rules scenarios: sweep staff/list (210ms)
  ✔ rules scenarios: sweep staff/get (180ms)
  …
ℹ tests 53
ℹ pass 53
ℹ fail 0
```

(The times, the code after `sha256` and the numbers will differ, and the number of questions grows when I add more. What matters is **`fail 0`** and a ✔ on every line.)

That means every answer was exactly what the design requires: no service can see or change another, the pause works, finance is for admins only, and the owner can do his support work everywhere.

### A bad result

```
  ✖ rules scenarios: sweep members/get (180ms)
  …
  AssertionError: 2 scenario(s) of "sweep members/get" got the wrong answer:
    adminA get members of svc-b: ADMIN OF ANOTHER SERVICE: expected DENIED, the emulator said ALLOWED
    …
ℹ fail 1
```

How to read a line: *who* did *what* in *which* service: *why it matters*: **expected X, the emulator said Y**.
- **expected DENIED, the emulator said ALLOWED** = something that must be forbidden was permitted. That is a **hole**, the serious kind.
- **expected ALLOWED, the emulator said DENIED** = something that must work is blocked, so a feature would break.

### If a test fails

1. **Do not publish those rules.** If you have already published this same file, tell me at once.
2. **Send me the whole output.** Select all the text in the terminal, copy it and paste it in the chat. If it is very long, save it to a file and send the file:

```bash
npm run test:rules > result.txt 2>&1
```

You do not need to understand it. The lines that matter are the ones that say *"got the wrong answer"*.

---

## When to run it

- **Once now**, as the acceptance test for the separation between services.
- **Every time before you publish a changed `firestore.rules`**, including a new version of the project from me that changes the rules.
- It is **not** needed for daily work. Creating a service, adding servants, pausing, moving people and uploading names are *data*, not rules.

## If something goes wrong

| What you see | What it means | What to do |
|---|---|---|
| `firebase` is not recognized / command not found | The Firebase tool is not installed, or this terminal is older than the installation | Setup step 3, then open a new terminal |
| `java` is not recognized / command not found, or a message that Java could not be started | Java is not installed, or this terminal was opened before installing it | Setup step 4; **open a new terminal**; check `java -version` |
| A message that Java 21 or newer is required | An older Java is installed | Install Java 25 (or 21), then open a new terminal |
| A message that port 8180 is taken or not available | Another program is using that port | Open `firebase.json`, find `"port": 8180` inside `"emulators"`, change it to another number (for example `8190`), and run again |
| `Cannot find package '@firebase/rules-unit-testing'` or `ERR_MODULE_NOT_FOUND` | `npm install` was not run in the project folder | Setup step 5, in the right folder |
| The emulator download fails or stops the first time | No internet, or a proxy is blocking it | Check the connection and run the command again |
| `The test could not start: …` | The text after it says why | Follow the two hints printed under it |
| All the results are printed but the prompt does not come back | Rare | Press `Ctrl+C` once. The results above it are complete |
| A yellow warning that your Java is older than recommended | Information only | The test still runs. Install Java 25 when convenient |
| Yellow `npm warn …` lines | Harmless | Ignore them |

---

## For the developer

- **The questions** are written once, as plain data, in `tests/rules/scenarios.mjs` (a scenario is: who, what, where, and whether it must be allowed). There is a seed database (three services, one of them paused; an admin and a servant in each; an owner; a stranger; a suspended servant; an unverified e-mail).
- **`tests/rules/emulator.test.mjs`** sends each scenario as a real request to the emulator, as the right kind of person, and puts the database back after every allowed write. A failure that is not a plain "permission denied" (the emulator is down, the data is invalid) stops the run: it never counts as "denied", because that would let every "must be refused" question pass for the wrong reason.
- **`tests/rules-sim.test.js`** asks the same questions to an interpreter of the rules inside `npm test` (no Java needed). It also checks that every scenario is data the real Firestore SDK can send (no `undefined`, no dotted keys in a patch, paths with the right number of segments) and that the matrix fails when the rules are broken on purpose.
- **To add a question,** add a line to `scenarios.mjs`, run `npm test`, then `npm run test:rules`. If the interpreter and the emulator ever disagree, the emulator is right: fix the scenario or the interpreter.
- **Settings:** the emulator's address and port are in `firebase.json` under `emulators`; the command is `test:rules` in `package.json`; the two packages are pinned in `devDependencies` (`@firebase/rules-unit-testing` 4.0.1 with `firebase` 11.10.0: I chose this pair because it asks only for Node 18 or newer, while the newest versions of these packages need a much newer Node).
- The test needs Java 21 or newer because the Firebase tool does (version 15 and later). The tool warns when Java is older than 25 and is expected to require 25 in its next major version.
