# Schedule

What comes after the revamp, in order. Written on December 24, 2026, from the three documents in `Md and mock desings/implementations after revamp/` and from what could be checked that day.

**The date that matters:** the next term. Last year Moodle opened the first courses on December 29 and the first assignment on January 9. If this one is alike, real work starts in the second week of January 2027, and stages 1 to 5 should be ready by then.

| Stage | Comes from | Needs from you | Done when | Claude's time |
| --- | --- | --- | --- | --- |
| **0. V2 in daily use** | Revamp | Install it and use it. Then point the organizer's timer here ([how](guide.md#retiring-the-first-version)) | You no longer open the old app | – |
| **1. The assignment, complete** | Submissions 1, Workspaces 2 | Nothing | A task shows its instructions, attachments, rules, your files and its real state in Moodle | 25 min |
| **2. Submit from the app** | Submissions 2 and 3 | The first real submission, done together | Moodle confirms it, and GFROG Scan sees the same | 40 min |
| **3. Folders that prepare themselves** | Workspaces 1, 2 and 3 | The term's folder, and LibreOffice installed | A new assignment gets its folder, instructions, files and PDFs without touching anything | 40 min |
| **4. From the folder to Moodle** | Workspaces 4 | Nothing | What you leave in `My Work` is what the submission offers first | 15 min |
| **5. Official timetable and courses** | Portal 0, 2 and 3 | Opening the student portal together, as soon as you can | The active term comes from the portal, or from its PDF if it can't be read | Depends on the portal |
| **6. Class changes** | Portal 4 | Nothing, but it's only possible if stage 5 can read the portal itself | A room change updates the timetable and tells you once | 15 min |
| **7. AI on the home server** | Portal 1 | Permission to install it there | The app reads a schedule that stage 5 couldn't | 30 min |

The times are estimates and include the checks. The polish each document leaves for last (Submissions 4, Portal 5) is part of the stage it belongs to.

## Where it stands

**Stage 1 is started, and nothing of it shows in the app yet.** Written and saved on December 24:

- `lib/html.ts` turns a teacher's instructions into safe text. It has tests.
- `lib/moodle/assignments.ts` and `lib/moodle/files.ts` hold the record of one assignment: rules, dates, files, submission and state. They have no tests yet.

**Left for stage 1, in order:**

1. Fill that record from the sync (`lib/moodle/readGrades.ts`), save it on the device, and refresh one assignment when it is opened.
2. Give each activity its own task when a course repeats a title. Today both share one key (`externalId`), so by the code the board keeps a single task for the two. One real course has this case.
3. Fetch and open Moodle's files: `src-tauri/src/files.rs`, a `Files.kt` for Android and a development route. The comments in `lib/moodle/files.ts` already name them.
4. The panel itself, opened from the board, the subject and the recovery plan, plus made-up assignments for the sample term.

## Why this order

- **Submissions go first** because nothing blocks them: GFROG Scan already does the whole cycle with this same Moodle, and its steps can be reused.
- **Stage 1 is shared.** Submitting and preparing folders both need the assignment read in full, so it is built once.
- **Folders need stage 0.** The organizer that already runs every 15 minutes will prepare them, so they are ready even with the app closed.
- **The portal is looked at early and built later.** It is the only unknown, and it needs you. Meanwhile nothing is missing: the app already tells terms apart by Moodle's group code, and it already imports the schedule PDF.
- **The local AI goes last**, although its document puts it earlier. If the schedule can be read directly, it isn't needed.

## What was checked

| Question | Answer |
| --- | --- |
| What do assignments accept? | 118 in 15 courses. All take files, none is text only or in groups, one asks to accept a statement |
| Is there a draft step? | Not in any of the 118. Sending is final at once, though Moodle usually lets you replace the file until the deadline. So there will be no "Save draft" where Moodle has none |
| Does Moodle accept submissions from an app? | Yes. GFROG Scan's notes say so for this server, usually with up to 20 files of 20 MB |
| What do professors attach? | 46 assignments have an attachment: 23 PDF and 23 Word. Another 9 PowerPoint files are linked inside the instructions, along with 38 pasted images |
| Can this computer convert to PDF? | Not yet. LibreOffice is missing: `sudo pacman -S libreoffice-fresh` (155 MB) |
| What is the home server? | Intel i5-10210U, 8 GB of memory, no graphics card, Docker installed |

**Not checked yet:** how the portal works, and which model the home server can run. With that hardware, a small text model is likely, slowly, and scanned pages may be too much for it.

## What holds in every stage

- Nothing is submitted without you choosing the files and confirming. Preparing folders never sends anything.
- The functions that write to Moodle go in their own list, apart from the ones that read, like the surveys today.
- "Submitted" is shown only when Moodle confirms it. If an answer is lost, the app asks Moodle before trying again.
- What you wrote is never deleted, moved or overwritten.
- The portal is only read. No password or session goes to the AI, to the logs or to the website.
- Folders live on the computer. The phone shows the instructions and submits files, but doesn't keep folders.

The connector for ChatGPT and the rest of [project-roadmap.mmd](project-roadmap.mmd) come after these stages.
