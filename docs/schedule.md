# Schedule

What comes after the revamp, in order. Written on December 24, 2026, from three planning documents that aren't in the repository and from what could be checked that day.

**The date that matters:** the next term. Last year Moodle opened the first courses on December 29 and the first assignment on January 9. If this one is alike, real work starts in the second week of January 2027, and stages 1 to 5 should be ready by then.

| Stage | Comes from | State | Needs from you |
| --- | --- | --- | --- |
| **0. V2 in daily use** | Revamp | Waiting for you | Install it and use it. Then point the organizer's timer here ([how](guide.md#retiring-the-first-version)) |
| **0b. Account, updates and a public repository** | You asked for them | Done on December 25. The sign-in is on, checked from outside, and the old website is paused | Nothing |
| **0c. A livelier app** | You asked for it | Built: everything answers to a touch, Settings in plain words, the nickname asked on the way in, light and dark one touch away | Nothing |
| **0d. Boards for friends** | You asked for it | Built: Google, a board for whoever signs in, blocking and deleting an account. Tried with made-up people | Turn it on in Supabase and Google ([how](guide.md#letting-other-people-in)) |
| **1. The assignment, complete** | Submissions 1, Workspaces 2 | Built | Nothing |
| **2. Submit from the app** | Submissions 2 and 3 | Built, never used with the real Moodle | The first real submission, done together |
| **3. Folders that prepare themselves** | Workspaces 1, 2 and 3 | Built | LibreOffice installed, and the term's folder chosen in Settings |
| **4. From the folder to Moodle** | Workspaces 4 | Built, never used with the real Moodle | Nothing |
| **5. The official timetable** | Student portal 1 and 2 | Built, never used with a real account inside the app | Connect the portal in Settings |
| **6. Changes in the timetable** | Student portal 3 | Built, tried with invented changes | Nothing |
| **7. AI on the home server** | Local AI 1 | Decided against, for now ([why](#why-there-is-no-ai)) | Nothing |

Reading the student portal itself is a separate piece that isn't in this repository. What is here is everything around it (`lib/official`): comparing, telling and showing. An app built from this repository works the same, without that connection.

## What stages 1 to 6 do

- **The assignment.** A task opens with its instructions, attachments, rules, your files, the feedback and its real state in Moodle. If the teacher changes something, it says so.
- **Submitting.** You choose the files, review them and confirm. The app sends them and asks Moodle whether it arrived. If the connection drops halfway, it checks what Moodle has before trying again.
- **Folders.** Each assignment gets one, with the instructions, the teacher's files and their PDFs. The app prepares them while it is open, and the organizer while it is closed.
- **From the folder.** What you save in `My Work` is offered first. If you save it again before sending, the newest version is the one that goes.
- **The official timetable.** The classes come in with their rooms, and each subject finds its Moodle course. The university doesn't say which term it shows, so Moodle's dates decide: last term's classes don't fill this week, and the next ones wait for their first day. What you added by hand stays, and past terms are kept.
- **Its changes.** A new room, day or time is told once, and the class shows how it was before. An empty or broken answer changes nothing, and a class that disappears is believed only when a second look, an hour later, says the same.

They were tried against a simulated Moodle and an invented timetable, in the browser, in the desktop app and on a virtual phone. With your real Moodle, only reading was tried.

**Left for Moodle's own page:** assignments that ask for written text, are done in a group, have a time limit, or need something the app doesn't know. The app says why and opens the page.

## Why there is no AI

It was going to be built only if something still needed it. On December 25 nothing did:

- **The timetable** arrives already in rows. There is nothing to interpret.
- **The instructions** are short. Of 118 real assignments, half have 9 words or fewer, 9 out of 10 have fewer than 60, and one passes 250.
- **The dates** are in Moodle. None of the 118 is missing its date.
- **The home server** has 8 GB of memory, no graphics card and other work to do. It would run a small model slowly, and the phone would need the private network always on to reach it.

An answer that is sometimes wrong isn't worth it for something the app already knows for sure. It would make sense again if teachers start sending what matters only as scanned pages or photos.

## What was checked

| Question | Answer |
| --- | --- |
| What do assignments accept? | 118 in 15 courses. All take files, none is text only or in groups, one asks to accept a statement |
| Is there a draft step? | Not in any of the 118. Sending is final at once, though Moodle usually lets you replace the file until the deadline. So there is no "Save draft" where Moodle has none |
| Does Moodle accept submissions from an app? | Yes. GFROG Scan's notes say so for this server, usually with up to 20 files of 20 MB |
| What do professors attach? | 46 assignments have an attachment: 23 PDF and 23 Word. Another 9 PowerPoint files are linked inside the instructions, along with 38 pasted images |
| Do the PDFs come out well? | 32 real documents were converted, in 1 to 3 seconds each. It was done with a separate copy of LibreOffice, because this computer doesn't have it: `sudo pacman -S libreoffice-fresh` |
| Can the app show an assignment's rubric or tags? | No. Moodle doesn't give them to a student through this connection. They are on its page |
| What is the home server? | Intel i5-10210U, 8 GB of memory, no graphics card, Docker installed |

**Closed on December 25:** without signing in, nobody can read or change the board, and new accounts are turned off. The first app and its website no longer show it.

**Before the repository was public:** the files and every past commit were searched for keys, emails, names and ID numbers, and there were none.

**Not checked yet:** how long a session of the student portal lasts, and on what day it publishes the next term.

## What holds in every stage

- Nothing is submitted without you choosing the files and confirming. Preparing folders never sends anything.
- The functions that write to Moodle go in their own list, apart from the ones that read, like the surveys.
- "Submitted" is shown only when Moodle confirms it. If an answer is lost, the app asks Moodle before trying again.
- What you wrote is never deleted, moved or overwritten.
- No password or session goes to the AI, to the logs or to the website.
- Folders live on the computer. The phone shows the instructions and submits files, but doesn't keep folders.

The connector for ChatGPT and the rest of [project-roadmap.mmd](project-roadmap.mmd) come after these stages.
