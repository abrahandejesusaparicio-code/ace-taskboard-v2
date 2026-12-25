# Guide

How Ace Taskboard is used, built and kept running. The [README](../README.md) is the presentation.

| Screen | What it answers |
| --- | --- |
| **Home** | How the term is going, which course needs attention and what to do first |
| **Tasks** | The board: high, medium and low priority, drag and drop, list view |
| **Subjects** | Each course: weights, points earned, points left, what you need, the way back |
| **Simulator** | "What if I get 80 on the final?" Nothing is ever sent to Moodle |
| **Calendar** | Due dates and classes by week and month, and the official timetable with its changes |
| **Settings** | A few places in plain words: you and the app (nickname, theme, language), Moodle and your timetable, notifications, assignment folders, what it takes to pass, your account, saving and deleting, and this app |
| **An assignment** | Its instructions, attachments, rules and state in Moodle, and handing it in. Opens from any task or subject |

The survey helper from Burden Over is here too: pending "Envíanos tu opinión" surveys are listed, and each one is answered only when you press a rating.

## Use it

```bash
npm install
npm run dev          # http://127.0.0.1:3000
npm test             # every rule about grades, sync and dates
```

`npm run dev` keeps the board in `.ace-local/db.json` and never touches the real one. It reads Moodle with the session Burden Over saved (`~/.config/moodle-opinion-bot/token`).

No Moodle at hand? **Settings → This app → Open the sample** opens a made-up term, apart from your own data.

### Phone and desktop apps

```bash
scripts/build-apps.sh                     # desktop + Android, installed next to the old app
scripts/build-apps.sh desktop             # only one of them
scripts/build-apps.sh --replace           # takes the old app's place
```

The first form installs "Ace Taskboard V2" with its own data, so both versions can be compared. `--replace` uses the old app's identity, so it finds the Moodle session the old one saved. On the phone it installs as an update.

It needs `~/.config/ace-taskboard/app.env` (Supabase address and public key) and, for Android, the signing key in the same folder.

While both versions are on the phone, both announce the same deadlines. Uninstall the old one when you stop comparing.

### The account

The first time, the app introduces itself and asks for an account: Google, or an email and a password. Right after that it offers to connect Moodle.

- Each account sees only its own board, the same one on the phone and the computer.
- Google only allows signing in in a real browser, so the app opens it there and comes back by itself.
- Whoever signs in has their own board right away. The owner sees who has an account in **Settings → People**, and can block someone or delete a blocked account.
- **Settings → Your account** says who sees what, and lets anyone except the owner delete their account and their board.
- **Usar sin cuenta** skips it, and then the whole board stays on that device.
- Moodle's password is a different one. It goes straight to Moodle and isn't kept, and neither is the account's.
- The emails to confirm the account or to change the password carry a link. Opening it is enough to confirm. To change the password, copy the link without opening it and paste it in the app.
- Without internet the app opens with what it had. The session only ends when you sign out, when you change the password, or when the server says so.

The database has to be told once whose the board is: [turning the sign-in on](#turning-the-sign-in-on).

### Updates

The app looks for a new version when it opens and offers it on **Home**. One press downloads it, checks that it is the published one and installs it. On the phone, Android asks to confirm, and the first time also for permission to install apps from this one.

It reads the releases on GitHub, so it works only while the repository is public. Only the published apps do this. One that you build yourself without the publishing key, or with `--replace`, stays as it is.

### Handing in

Open the assignment, choose the files or drag them onto the window, review and confirm. Nothing is sent before that.

- Files wait on the device until they are sent, even if the app closes. They are erased when Moodle confirms.
- "Handed in" means Moodle said so. If the connection drops halfway, the app checks what Moodle has before trying again.
- Assignments that ask for text, are done in a group or have a time limit are handed in on Moodle's page. The app says which ones.

### Folders

Only on the computer. In **Settings → Assignment folders**, choose a folder for the term, and each assignment gets its own:

```
Universidad/Primer cuatrimestre/
  Física Aplicada II/
    Taller 1 Vectores/
      INSTRUCTIONS.md    what the teacher asks for, kept up to date
      Resources/         the teacher's files. Word, PowerPoint and Excel are here as PDF
      Originals/         those same files as they were uploaded, and earlier versions
      My Work/           yours. The submission offers these files first
```

- PDFs need LibreOffice (`sudo pacman -S libreoffice-fresh`). Without it the files arrive anyway, and the PDFs are made once it is installed.
- Folders can be renamed and moved inside the term's folder. A hidden file in each one says which assignment it belongs to.
- Nothing of yours is deleted, moved or written over. If you changed a file, `INSTRUCTIONS.md` included, and the teacher updates it, the new one goes next to yours with its date.

### Logo

It is drawn once, in `lib/logo.ts`. After changing it, `npm run icons` redraws the icons of the desktop app, the phone app and the website. The same drawing rolls in when the app opens (`components/LaunchAnimation.tsx`).

### Website

`npm run build` on Vercel, with the variables from [.env.example](../.env.example). The website shows the board and the classes. Grades are not there on purpose.

## Where your data is

| Data | Place |
| --- | --- |
| Tasks, subjects, classes, and the student profile if an older version read one | Supabase, shared by phone and computer |
| Grades, plans, what-ifs | Only this device (`lib/disk.ts`). Move them with **Settings → Save and delete** |
| Sessions of the account and of Moodle | Files only you can read, on this device. The passwords are never saved |
| Session of the student portal, in an app that has it | A private file on the computer, encrypted on the phone. Its password is saved only if you ask, in the computer's keyring or encrypted with a key that never leaves the phone |
| Files waiting to be handed in | Only this device, until Moodle confirms them |
| Assignment folders | The folder you chose on the computer |

- The app can call only the Moodle functions listed in `lib/moodle/functions.ts`, with the ones that write in lists of their own. The native side keeps the same lists and refuses the rest, and a test compares them.
- If Moodle is down or the session ends, what was read before stays. A failed read never turns into a zero.
- The Android app is left out of cloud backups.

## The official timetable

`lib/official` compares what the university publishes with what the board has. Where it is read from is a separate piece, `@official` in `tsconfig.json`. In this repository there is none (`lib/official/none.ts`), and everything else builds and works the same. `lib/official/source.ts` says what a piece like that has to offer.

- An answer that is empty or cut never erases anything. A class or a room that disappears is believed only when a second look, at least an hour later, says the same.
- The term isn't in the answer. It comes from the dates of the Moodle courses, or from the day the student says.
- What the student added stays. What they changed stays until the university changes that same thing.
- The record is on the board (`schedule_profile.original_snapshot`), so every device compares against the same one, and each one tells a change once.

## How grades are worked out

Everything is in `lib/grades`, with no interface code inside.

- **Weights are never made up.** When Moodle doesn't publish them, the course says so and asks for the plan in the syllabus.
- **You confirm the plan.** Until then no course is called passed or lost while it is still running.
- **What you type wins.** If Moodle changes its weights later, the app keeps yours and asks you to review them.
- **The term average is a plain average** of your courses, and says so. It is not a GPA.
- **A miss is never rounded into a pass.** 70.99 is shown as 70.99.
- **An exam waits for its grade.** Once its date passes it isn't late, and having nothing handed in is never a zero (`lib/grades/exam.ts`). While Moodle still takes files, it stays pending two more days, in case it had to be uploaded.

The rules start at 71 to pass and reválida from 61, without rounding. Change them in Settings if your faculty does it differently.

## Where things are

```
app/                 the page, styles and server routes (Moodle sync, local development)
components/          one folder per screen, plus login (the introduction and the account), ui (buttons, sheets) and charts
lib/grades/          the grade engine: read, resolve weights, analyze, recover, simulate, rank
lib/moodle/          what may be asked to Moodle, reading an assignment and handing it in
lib/folders/         what goes in each assignment's folder, for the app and the organizer
lib/html.ts          a teacher's instructions as safe text
lib/pulse/           sync, storage on the device, links between tasks and grades, sample data
lib/official/        the timetable the university publishes: comparing it, finding each course, telling its changes
lib/account/         the account: session, using the app without one, what the server answers
lib/update.ts        new versions of the app, with src-tauri/src/update.rs
lib/surveys/         opinion surveys
lib/sorter/          the organizer: Moodle and email into tasks
lib/ace-ops/         the only way the organizer writes on the board
src-tauri/           desktop and Android apps: Moodle session, files, folders, PDFs, notices with the app closed
supabase/            database changes. pending/ holds what has not been applied
```

## The organizer

`npm run sorter` puts Moodle's assignments on the board and prepares their folders with no app open. A timer runs it every 15 minutes (`systemd/`). Today that timer still runs from the first version's folder, `~/ace-task-board`, which doesn't know about folders: until it is [moved here](#retiring-the-first-version), they are prepared only while the app is open. More in [ace-chatgpt-integration.md](ace-chatgpt-integration.md) (Spanish).

## Turning the sign-in on

Once, for the board that already exists. Until then, anyone with the app's public key can read and change it.

1. Install this version on the phone and the computer, and save a backup of each one in **Settings → Save and delete**.
2. In one of them, create your account and open the link of the confirmation email. It opens the old website, which is fine. The app signs in by itself when you go back to it.
3. In Supabase, open **SQL Editor**, paste [supabase/pending/login.sql](../supabase/pending/login.sql), write your email where it says `mine`, and run it. If something isn't as expected, it says so and changes nothing.
4. The table that appears must say `no` in every row. Reload the app: the board is there.
5. Sign in on the other device.
6. In Supabase, under **Authentication → Sign In / Providers**, turn off **Allow new users to sign up**. Leave it on only if you want other people to keep their boards in your project. Each one would see only their own.
7. Publish the website from this folder, as in [Website](#website). The old one can't sign in, so its board will be empty.

From that moment the first version stops showing the board. [login-undo.sql](../supabase/pending/login-undo.sql) opens it again. Neither script deletes a row.

Supabase's own emails go only to the members of your project's team, about two an hour. They are enough for you. For other people it needs an email service of your own (**Authentication → Emails → SMTP Settings**).

## Letting other people in

Once, after [turning the sign-in on](#turning-the-sign-in-on). Keep new accounts turned off until step 5.

1. In Supabase, open **SQL Editor**, paste [supabase/pending/people.sql](../supabase/pending/people.sql) and run it. No row of the table that appears may say `REVISAR`. It lets the owner block an account and each person delete theirs. Someone blocked can't read or save anything, even with another app.
2. In [Google Cloud](https://console.cloud.google.com/auth/clients), make a project, fill in its consent screen for **External** users and publish it. Then create an OAuth client of the type **Web application**. Its **Authorized redirect URI** is the **Callback URL** that Supabase shows under **Authentication → Sign In / Providers → Google**.
3. On that same page of Supabase, paste the client's ID and secret, and turn Google on.
4. In **Authentication → URL Configuration → Redirect URLs**, add the ways back to the app:

   ```text
   http://127.0.0.1:47213/entrar/*
   http://127.0.0.1:47214/entrar/*
   com.ace.taskboard.v2://entrar/*
   ```

5. Turn on **Allow new users to sign up**. From then on anyone who has the app can make an account. Turning it off again stops new ones, and those already in stay.

Everyone shares the project's free limits. The first one to run out would be the 5 GB of data sent each month, and it's shared by every project of the same organization: look at **Usage** now and then.

## Publishing a version

1. Raise the number in `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `src-tauri/Cargo.lock`.
2. Say what is new in `docs/news/<version>.json`, in Spanish and English. The app shows it before updating.
3. `scripts/build-apps.sh`
4. `node scripts/release.mjs` checks both apps, signs the release and leaves it in `dist-release/`. It ends with the command that publishes it.

**Keep a copy of `~/.config/ace-taskboard/` somewhere else.** `release.jks` signs the phone app and `update-key.pem` signs the updates. Without them, the apps already installed can't update, and someone would have to install the next one by hand. Whoever has `update-key.pem` can send a program to every computer with this app.

## What comes next

What is left, in order: [schedule.md](schedule.md).

## Retiring the first version

Only when you are happy with this one:

1. Save a backup in **Settings → Save and delete**, on the phone and on the computer.
2. Run `scripts/build-apps.sh --replace` and load the backup.
3. Point the timer at this folder: change `WorkingDirectory` in `~/.config/systemd/user/ace-sorter.service`, then `systemctl --user daemon-reload`.
4. [Turn the sign-in on](#turning-the-sign-in-on) and publish the website from this folder.
5. The Labs section is gone. Its two tables still exist, and `supabase/pending/archive_labs.sql` moves them to a private place without deleting anything.
