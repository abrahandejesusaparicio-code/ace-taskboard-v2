# Guide

How Ace Taskboard is used, built and kept running. The [README](../README.md) is the presentation.

| Screen | What it answers |
| --- | --- |
| **Home** | How the term is going, which course needs attention and what to do first |
| **Tasks** | The board: high, medium and low priority, drag and drop, list view, PDF import |
| **Subjects** | Each course: weights, points earned, points left, what you need, the way back |
| **Simulator** | "What if I get 80 on the final?" Nothing is ever sent to Moodle |
| **Calendar** | Due dates and classes by week and month |
| **Settings** | Moodle, grading rules, notifications, assignment folders, theme, language, backup |
| **An assignment** | Its instructions, attachments, rules and state in Moodle, and handing it in. Opens from any task or subject |

The survey helper from Burden Over is here too: pending "Envíanos tu opinión" surveys are listed, and each one is answered only when you press a rating.

## Use it

```bash
npm install
npm run dev          # http://127.0.0.1:3000
npm test             # every rule about grades, sync and dates
```

`npm run dev` keeps the board in `.ace-local/db.json` and never touches the real one. It reads Moodle with the session Burden Over saved (`~/.config/moodle-opinion-bot/token`).

No Moodle at hand? **Settings → Sample data** opens a made-up term, apart from your own data.

### Phone and desktop apps

```bash
scripts/build-apps.sh                     # desktop + Android, installed next to the old app
scripts/build-apps.sh desktop             # only one of them
scripts/build-apps.sh --replace           # takes the old app's place
```

The first form installs "Ace Taskboard V2" with its own data, so both versions can be compared. `--replace` uses the old app's identity, so it finds the Moodle session and the series list the old one saved. On the phone it installs as an update.

It needs `~/.config/ace-taskboard/app.env` (Supabase address and public key) and, for Android, the signing key in the same folder.

While both versions are on the phone, both announce the same deadlines. Uninstall the old one when you stop comparing.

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
| Tasks, subjects, classes, and the student profile from the enrollment PDF | Supabase, shared by phone and computer |
| Grades, plans, what-ifs, series | Only this device (`lib/disk.ts`). Move them with **Settings → Backup** |
| Moodle session | A file only you can read, on this device. The password is never saved |
| Files waiting to be handed in | Only this device, until Moodle confirms them |
| Assignment folders | The folder you chose on the computer |

- The app can call only the Moodle functions listed in `lib/moodle/functions.ts`, with the ones that write in lists of their own. The native side keeps the same lists and refuses the rest, and a test compares them.
- If Moodle is down or the session ends, what was read before stays. A failed read never turns into a zero.
- The Android app is left out of cloud backups.

## How grades are worked out

Everything is in `lib/grades`, with no interface code inside.

- **Weights are never made up.** When Moodle doesn't publish them, the course says so and asks for the plan in the syllabus.
- **You confirm the plan.** Until then no course is called passed or lost while it is still running.
- **What you type wins.** If Moodle changes its weights later, the app keeps yours and asks you to review them.
- **The term average is a plain average** of your courses, and says so. It is not a GPA.
- **A miss is never rounded into a pass.** 70.99 is shown as 70.99.

The rules start at 71 to pass and reválida from 61, without rounding. Change them in Settings if your faculty does it differently.

## Where things are

```
app/                 the page, styles and server routes (PDF import, local development)
components/          one folder per screen, plus ui (buttons, sheets) and charts
lib/grades/          the grade engine: read, resolve weights, analyze, recover, simulate, rank
lib/moodle/          what may be asked to Moodle, reading an assignment and handing it in
lib/folders/         what goes in each assignment's folder, for the app and the organizer
lib/html.ts          a teacher's instructions as safe text
lib/pulse/           sync, storage on the device, links between tasks and grades, sample data
lib/surveys/         opinion surveys
lib/sorter/          the organizer: Moodle and email into tasks
lib/ace-ops/         the only way the organizer writes on the board
src-tauri/           desktop and Android apps: Moodle session, files, folders, PDFs, notices with the app closed
supabase/            database changes. pending/ holds what has not been applied
```

## The organizer

`npm run sorter` puts Moodle's assignments on the board and prepares their folders with no app open. A timer runs it every 15 minutes (`systemd/`). Today that timer still runs from the first version's folder, `~/ace-task-board`, which doesn't know about folders: until it is [moved here](#retiring-the-first-version), they are prepared only while the app is open. More in [ace-chatgpt-integration.md](ace-chatgpt-integration.md) (Spanish).

## What comes next

The official timetable from the student portal, notices when a class changes, and an AI on the home server: [schedule.md](schedule.md).

## Retiring the first version

Only when you are happy with this one:

1. Save a backup in **Settings → Backup**, on the phone and on the computer.
2. Run `scripts/build-apps.sh --replace` and load the backup.
3. Point the timer at this folder: change `WorkingDirectory` in `~/.config/systemd/user/ace-sorter.service`, then `systemctl --user daemon-reload`.
4. Publish the website from this folder.
5. The Labs section is gone. Its two tables still exist, and `supabase/pending/archive_labs.sql` moves them to a private place without deleting anything.
