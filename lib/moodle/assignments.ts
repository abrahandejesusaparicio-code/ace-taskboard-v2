// One assignment, complete: what the teacher asks for, what Moodle accepts and what was
// handed in. No browser or Node code, so the app and the organizer read it the same way.

import { prettyTitle, normalizeTitle } from "../sorter/moodle.ts";
import { SITE, type Caller } from "../sorter/moodleSource.ts";
import { toFiles, type RemoteFile } from "./files.ts";

export interface Rules {
  /** What it takes. null when it doesn't take files. */
  files: { max: number; /** Per file. null = the course's limit, which Moodle doesn't say. */ bytes: number | null; /** ".pdf", or a group of Moodle's like "document". Empty = any. */ types: string[] } | null;
  /** Text written in Moodle itself. */
  text: boolean;
  /** Other ways to hand in that this app doesn't know. */
  other: string[];
  /** What the student has to accept, as HTML. */
  statement: string | null;
  /** What is saved stays a draft until it is sent in a second step. */
  drafts: boolean;
  /** One submission for the whole group. */
  team: boolean;
  /** Minutes to finish once started. */
  minutes: number | null;
  /** null = no limit. */
  attempts: number | null;
}

export interface Submission {
  status: "new" | "draft" | "submitted" | "reopened";
  files: RemoteFile[];
  /** Text written in Moodle, as HTML. */
  text: string | null;
  changedAt: number | null;
  /** 1 is the first. */
  attempt: number;
  /** Moodle was taking changes when this was read. */
  editable: boolean;
  /** The teacher locked it. */
  locked: boolean;
  graded: boolean;
  /** As Moodle writes it: "95.00 / 100.00". */
  grade: string | null;
  gradedAt: number | null;
  /** The teacher's comment, as HTML. */
  comment: string | null;
  /** Files the teacher gave back. */
  returned: RemoteFile[];
  /** A later date, only for this student. */
  extendedTo: number | null;
  /** When Moodle was asked. An older answer never replaces a newer one. */
  readAt: number;
}

export interface Assignment {
  /** The number its own functions take. */
  id: number;
  /** The number of the activity: what the gradebook and the links use. */
  cmid: number;
  courseId: number;
  title: string;
  url: string;
  /** As Moodle sent it (HTML). Empty when there is none, or while the teacher keeps it for later. */
  instructions: string;
  files: RemoteFile[];
  /** What the instructions show or link to inside the text. */
  embedded: RemoteFile[];
  /** Dates for the whole class; `deadlines` adds the student's own extension. */
  opensAt: number | null;
  dueAt: number | null;
  closesAt: number | null;
  /** false = nothing is handed in through Moodle. */
  online: boolean;
  rules: Rules;
  /** null until it has been read once. */
  submission: Submission | null;
  readAt: number;
}

type Loose = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const ms = (unix?: number | null) => (unix ? unix * 1000 : null);
const html = (s: unknown) => (typeof s === "string" && s.trim() ? s : null);
const list = (v: unknown): Loose[] => (Array.isArray(v) ? v : []);

/** Plugins that don't hand anything in. */
const NOT_A_WAY = new Set(["comments", "file", "onlinetext"]);

function toRules(raw: Loose): Rules {
  const setting = new Map<string, string>(list(raw.configs).filter((c) => c.subtype === "assignsubmission").map((c) => [`${c.plugin} ${c.name}`, String(c.value ?? "")]));
  const on = (plugin: string) => setting.get(`${plugin} enabled`) === "1";
  const types = (setting.get("file filetypeslist") ?? "").toLowerCase().split(/[\s,;]+/).filter((x) => x && x !== "*");
  return {
    files: on("file") ? { max: Math.max(1, Number(setting.get("file maxfilesubmissions")) || 1), bytes: Number(setting.get("file maxsubmissionsizebytes")) || null, types } : null,
    text: on("onlinetext"),
    other: [...setting.keys()].filter((k) => k.endsWith(" enabled")).map((k) => k.split(" ")[0]).filter((p) => !NOT_A_WAY.has(p) && on(p)),
    statement: raw.requiresubmissionstatement ? (html(raw.submissionstatement) ?? "") : null,
    drafts: Boolean(raw.submissiondrafts),
    team: Boolean(raw.teamsubmission),
    minutes: raw.timelimit ? Math.round(raw.timelimit / 60) : null,
    attempts: raw.maxattempts > 0 ? raw.maxattempts : null,
  };
}

/** One entry of mod_assign_get_assignments. What was known about the submission stays. */
export function toAssignment(raw: Loose, courseId: number, now: number, submission: Submission | null = null): Assignment {
  return {
    id: raw.id, cmid: raw.cmid, courseId,
    title: prettyTitle(String(raw.name ?? "").replace(/\s+/g, " ").trim()),
    url: `${SITE}/mod/assign/view.php?id=${raw.cmid}`,
    // Some teachers write them in the box shown only while handing in.
    instructions: [html(raw.intro), html(raw.activity)].filter(Boolean).join("\n"),
    files: [...toFiles(raw.introattachments), ...toFiles(raw.activityattachments)],
    embedded: toFiles(raw.introfiles),
    opensAt: ms(raw.allowsubmissionsfromdate), dueAt: ms(raw.duedate), closesAt: ms(raw.cutoffdate),
    online: !raw.nosubmissions, rules: toRules(raw), submission, readAt: now,
  };
}

const STATUSES = ["new", "draft", "submitted", "reopened"] as const;

/** The answer of mod_assign_get_submission_status, asked at `at`. */
export function toSubmission(raw: Loose, at: number): Submission {
  const last = raw?.lastattempt ?? {};
  // In a group, what counts is what the group handed in.
  const own = last.teamsubmission ?? last.submission ?? {};
  const inside = (plugins: unknown, type: string, area: string) => toFiles(list(plugins).filter((p) => p.type === type).flatMap((p) => list(p.fileareas).filter((f) => f.area === area).flatMap((f) => list(f.files))));
  const written = (plugins: unknown, type: string) => html(list(plugins).filter((p) => p.type === type).flatMap((p) => list(p.editorfields)).map((f) => f.text).join("\n"));
  const { feedback } = raw ?? {};
  return {
    status: STATUSES.find((s) => s === own.status) ?? "new",
    files: inside(own.plugins, "file", "submission_files"),
    text: written(own.plugins, "onlinetext"),
    changedAt: own.status && own.status !== "new" ? ms(own.timemodified) : null,
    attempt: (own.attemptnumber ?? 0) + 1,
    editable: Boolean(last.canedit),
    locked: Boolean(last.locked),
    graded: Boolean(last.graded),
    grade: feedback?.gradefordisplay ? String(feedback.gradefordisplay).replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim() || null : null,
    gradedAt: ms(feedback?.gradeddate),
    comment: written(feedback?.plugins, "comments"),
    returned: [...inside(feedback?.plugins, "file", "feedback_files"), ...inside(feedback?.plugins, "editpdf", "download")],
    extendedTo: ms(last.extensionduedate),
    readAt: at,
  };
}

/** The dates that count for this student. */
export function deadlines(a: Pick<Assignment, "dueAt" | "closesAt" | "submission">): { dueAt: number | null; closesAt: number | null } {
  const later = a.submission?.extendedTo;
  if (!later) return { dueAt: a.dueAt, closesAt: a.closesAt };
  return { dueAt: Math.max(later, a.dueAt ?? 0), closesAt: a.closesAt ? Math.max(later, a.closesAt) : null };
}

export type AssignmentState =
  | "unknown" // Moodle hasn't said yet
  | "paper" // it isn't handed in through Moodle
  | "soon" // not open yet
  | "open"
  | "late" // past its date, Moodle still takes it
  | "draft" // saved in Moodle, not sent
  | "reopened" // the teacher asks for another attempt
  | "submitted"
  | "graded"
  | "closed"; // nothing was handed in and Moodle no longer takes it

export function assignmentState(a: Assignment, now: number, graded = false): AssignmentState {
  const s = a.submission;
  if (s?.status === "reopened" && s.editable) return "reopened";
  if (s?.graded || graded) return "graded";
  if (s?.status === "submitted") return "submitted";
  if (!a.online) return "paper";
  if (!s) return "unknown";
  if (a.opensAt && a.opensAt > now) return "soon";
  const { dueAt, closesAt } = deadlines(a);
  if (s.locked || !s.editable || (closesAt != null && closesAt < now)) return "closed";
  if (s.status === "draft") return "draft";
  return dueAt != null && dueAt < now ? "late" : "open";
}

export const isDone = (state: AssignmentState) => state === "submitted" || state === "graded";

/** Handed in after its date. null when there is nothing to compare. */
export function handedLate(a: Assignment): boolean | null {
  const { dueAt } = deadlines(a);
  const at = a.submission?.changedAt;
  return a.submission?.status !== "submitted" || !at || !dueAt ? null : at > dueAt;
}

/** Moodle would take another version of what was handed in, or a first one. */
export function takesChanges(a: Assignment, now: number): boolean {
  const { closesAt } = deadlines(a);
  return a.online && !!a.submission?.editable && !a.submission.locked && !(a.opensAt && a.opensAt > now) && !(closesAt != null && closesAt < now);
}

/** Moodle still lists the course but not this assignment: the teacher hid it or took it away. */
export class AssignmentGoneError extends Error {}

/** Reads one assignment again: what it asks for and what was handed in. `at` is when it started. */
export async function readAssignment(call: Caller, was: Pick<Assignment, "id" | "cmid" | "courseId">, at: number): Promise<Assignment> {
  const [all, status] = await Promise.all([call("mod_assign_get_assignments", { courseids: [was.courseId] }), call("mod_assign_get_submission_status", { assignid: was.id })]);
  const raw = list(all?.courses).flatMap((c) => list(c.assignments)).find((a) => a.cmid === was.cmid);
  if (!raw) throw new AssignmentGoneError("Moodle ya no muestra esta tarea.");
  return toAssignment(raw, was.courseId, at, toSubmission(status, at));
}

// ───────────────────────────────────────────────────────────── which one is it

export interface Clue {
  courseId: number | null;
  /** The activity's number, when it is known: then there is nothing to guess. */
  cmid: number | null;
  title: string;
  dueAt: number | null;
}

/**
 * The assignments a task can be about. Usually one or none; several when the course repeats a
 * title and the date doesn't settle it. Then the student says which, nobody guesses.
 */
export function assignmentFinder(all: Assignment[]): (clue: Clue) => Assignment[] {
  const byCmid = new Map(all.map((a) => [a.cmid, a]));
  const byTitle = new Map<string, Assignment[]>();
  const key = (courseId: number, title: string) => `${courseId} ${normalizeTitle(title)}`;
  for (const a of all) byTitle.set(key(a.courseId, a.title), [...(byTitle.get(key(a.courseId, a.title)) ?? []), a]);
  const minute = (at: number | null) => (at == null ? null : Math.floor(at / 60_000));
  return ({ courseId, cmid, title, dueAt }) => {
    if (cmid != null) return byCmid.has(cmid) ? [byCmid.get(cmid)!] : [];
    const same = courseId == null ? [] : (byTitle.get(key(courseId, title)) ?? []);
    if (same.length < 2) return same;
    const onTime = same.filter((a) => minute(deadlines(a).dueAt) === minute(dueAt));
    return onTime.length === 1 ? onTime : same;
  };
}
