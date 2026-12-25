# Schedule

What comes after the revamp, in order. Written on December 24, 2026, from the three documents in `Md and mock desings/implementations after revamp/` and from what could be checked that day.

**The date that matters:** the next term. Last year Moodle opened the first courses on December 29 and the first assignment on January 9. If this one is alike, real work starts in the second week of January 2027, and stages 1 to 5 should be ready by then.

| Stage | Comes from | State | Needs from you |
| --- | --- | --- | --- |
| **0. V2 in daily use** | Revamp | Waiting for you | Install it and use it. Then point the organizer's timer here ([how](guide.md#retiring-the-first-version)) |
| **0b. Account, updates and a public repository** | You asked for them | The account and the updates are built | [Turn the sign-in on](guide.md#turning-the-sign-in-on), then say when the repository opens |
| **1. The assignment, complete** | Submissions 1, Workspaces 2 | Built | Nothing |
| **2. Submit from the app** | Submissions 2 and 3 | Built, never used with the real Moodle | The first real submission, done together |
| **3. Folders that prepare themselves** | Workspaces 1, 2 and 3 | Built | LibreOffice installed, and the term's folder chosen in Settings |
| **4. From the folder to Moodle** | Workspaces 4 | Built, never used with the real Moodle | Nothing |
| **5. Official timetable and courses** | Portal 0, 2 and 3 | Not started | Opening the student portal together, as soon as you can |
| **6. Class changes** | Portal 4 | Not started | Nothing, but it's only possible if stage 5 can read the portal itself |
| **7. AI on the home server** | Portal 1 | Not started | Permission to install it there |

Stages 6 and 7 are about 15 and 30 minutes of Claude's time, with their checks. Stage 5 has no estimate until the portal has been seen.

## What stages 1 to 4 do

- **The assignment.** A task opens with its instructions, attachments, rules, your files, the feedback and its real state in Moodle. If the teacher changes something, it says so.
- **Submitting.** You choose the files, review them and confirm. The app sends them and asks Moodle whether it arrived. If the connection drops halfway, it checks what Moodle has before trying again.
- **Folders.** Each assignment gets one, with the instructions, the teacher's files and their PDFs. The app prepares them while it is open, and the organizer while it is closed.
- **From the folder.** What you save in `My Work` is offered first. If you save it again before sending, the newest version is the one that goes.

They were tried against a simulated Moodle, in the browser, in the desktop app and on a virtual phone. With your real Moodle, only reading was tried.

**Left for Moodle's own page:** assignments that ask for written text, are done in a group, have a time limit, or need something the app doesn't know. The app says why and opens the page.

## Why this order

- **The portal is looked at early and built later.** It is the only unknown, and it needs you. Meanwhile nothing is missing: the app already tells terms apart by Moodle's group code, and it already imports the schedule PDF.
- **The local AI goes last**, although its document puts it earlier. If the schedule can be read directly, it isn't needed.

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

**To fix in stage 5:** importing a schedule PDF works, but it deletes the old schedule before saving the new one, so a connection that drops halfway can leave none. It also removes the activities you added by hand, like work or the gym. The app warns about that, but it should keep them.

**Open until the sign-in is on:** the app and the website reach the database with a public key, so anyone who finds that key can read and change the tasks, the schedule and the student profile, which has your name and ID number. Emptying those two in Settings isn't enough, because the saved copy of the imported PDF keeps them. The account is built, and it closes this as soon as [its script](guide.md#turning-the-sign-in-on) is run. The first version can't sign in and will stop working then.

**Before the repository is public:** the sign-in on, and the old website replaced, because its PDF import spends your AI key without asking who is there. The files and every past commit were searched for keys, emails, names and ID numbers, and there are none. The one thing to leave out is `Md and mock desings/`, with screenshots of other people's designs.

**Not checked yet:** how the portal works, and which model the home server can run. With that hardware, a small text model is likely, slowly, and scanned pages may be too much for it.

## What holds in every stage

- Nothing is submitted without you choosing the files and confirming. Preparing folders never sends anything.
- The functions that write to Moodle go in their own list, apart from the ones that read, like the surveys.
- "Submitted" is shown only when Moodle confirms it. If an answer is lost, the app asks Moodle before trying again.
- What you wrote is never deleted, moved or overwritten.
- The portal is only read. No password or session goes to the AI, to the logs or to the website.
- Folders live on the computer. The phone shows the instructions and submits files, but doesn't keep folders.

The connector for ChatGPT and the rest of [project-roadmap.mmd](project-roadmap.mmd) come after these stages.
