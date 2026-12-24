// Handing in an assignment: look at Moodle again, upload, save, send and look once more.
// "Handed in" is only what Moodle says at the end.
//
// Moodle keeps the files of a submission as one set, and saving replaces the whole set with
// what was just uploaded. So the files that stay go up again too, and nothing is saved when
// what is in Moodle isn't what the student was looking at.

import { AssignmentGoneError, readAssignment, takesChanges, toSubmission, type Assignment, type Rules, type Submission } from "./assignments.ts";
import { accepts, moodleName, type RemoteFile } from "./files.ts";
import { isAuthError, isRefusal } from "./run.ts";
import type { Caller } from "../sorter/moodleSource.ts";

/** A file of the assignment's folder, as it was when it was copied to be handed in. */
export interface Origin {
  path: string;
  bytes: number;
  at: number;
}

/** A file chosen on this device that Moodle doesn't have yet. */
export interface LocalFile {
  name: string;
  bytes: number;
  at: number;
  /** When it is a copy of one in the folder. */
  from?: Origin;
}

export interface Plan {
  /** What is already in Moodle and stays. The rest of what was there goes away. */
  keep: RemoteFile[];
  add: LocalFile[];
  /** Where Moodle keeps drafts: also send it to the teacher, not only save it. */
  send: boolean;
  /** The student accepted the statement the assignment asks for. */
  accepted: boolean;
}

/** Where a file is in a submission. Two can't be in the same place. */
export const place = (f: Pick<RemoteFile, "folder" | "name">) => `${f.folder}${f.name}`;

/**
 * What stays of what is already in Moodle: everything but what the student took out and what
 * a new file replaces, because it has the same name or because there is room for only one.
 */
export function staying(a: Assignment, add: LocalFile[], out: ReadonlySet<string>): RemoteFile[] {
  if (add.length && a.rules.files?.max === 1) return [];
  const names = new Set(add.map((f) => `/${moodleName(f.name)}`));
  return (a.submission?.files ?? []).filter((f) => !out.has(place(f)) && !names.has(place(f)));
}

// ───────────────────────────────────────────────────────────── before

/** Why an assignment is handed in on Moodle's page and not here. */
export type Elsewhere = "paper" | "text" | "team" | "timed" | "other";

export function elsewhere(a: Pick<Assignment, "online" | "rules">): Elsewhere | null {
  const { rules: r } = a;
  if (!a.online) return "paper";
  if (r.other.length) return "other";
  // Saving only the files would leave the written part empty.
  if (r.text) return "text";
  if (r.team) return "team";
  if (r.minutes) return "timed";
  return r.files ? null : "other";
}

/** Why a file can't be handed in here, as far as it can be known before Moodle sees it. */
export function unfit(r: Pick<Rules, "files">, f: { name: string; bytes: number }): { kind: "blank" | "big" | "type"; name: string } | null {
  const { bytes, types } = r.files!;
  const kind = !f.bytes ? "blank" : bytes != null && f.bytes > bytes ? "big" : accepts(types, f.name) === false ? "type" : null;
  return kind && { kind, name: f.name };
}

export type Problem =
  | { kind: "elsewhere"; why: Elsewhere }
  | { kind: "closed" }
  | { kind: "empty" }
  /** Moodle already has exactly this. */
  | { kind: "unchanged" }
  | { kind: "statement" }
  | { kind: "many"; max: number }
  /** About one of the new files. */
  | { kind: "big" | "type" | "blank" | "same"; name: string };

/** Whether what is handed in stays as it is. */
const untouched = (s: Submission, plan: Plan) => !plan.add.length && plan.keep.length === s.files.length;

/** Everything that would make Moodle refuse it, or worse: what is too big it drops without a word, after deleting what was there. */
export function problems(a: Assignment, plan: Plan, now: number): Problem[] {
  const why = elsewhere(a);
  if (why) return [{ kind: "elsewhere", why }];
  if (!takesChanges(a, now)) return [{ kind: "closed" }];
  const out: Problem[] = [];
  const { max, bytes, types } = a.rules.files!;
  const names = plan.keep.filter((f) => f.folder === "/").map((f) => f.name);
  for (const f of plan.add) {
    const name = moodleName(f.name);
    if (!f.bytes) out.push({ kind: "blank", name: f.name });
    else if (bytes != null && f.bytes > bytes) out.push({ kind: "big", name: f.name });
    if (accepts(types, f.name) === false) out.push({ kind: "type", name: f.name });
    if (names.includes(name)) out.push({ kind: "same", name: f.name });
    names.push(name);
  }
  if (plan.keep.length + plan.add.length > max) out.push({ kind: "many", max });
  const sends = plan.send || !a.rules.drafts;
  if (!plan.keep.length && !plan.add.length) out.push({ kind: "empty" });
  else if (untouched(a.submission!, plan) && !(a.submission!.status === "draft" && plan.send)) out.push({ kind: "unchanged" });
  if (sends && a.rules.statement != null && !plan.accepted) out.push({ kind: "statement" });
  return out;
}

// ───────────────────────────────────────────────────────────── afterwards

type Sent = Pick<RemoteFile, "name" | "folder" | "bytes">;

/** What Moodle should have when it is done. Kept on the device, so that a cut connection or a closed app never leaves a doubt. */
export interface Mark {
  cmid: number;
  files: Sent[];
  /** It should end up handed in, not as a draft. */
  send: boolean;
  /** How it was before. */
  was: Submission["status"];
  since: number | null;
  at: number;
}

const list = (files: Sent[]) => files.map((f) => `${f.folder} ${f.name} ${f.bytes ?? "?"}`).sort().join("\n");
function sameFiles(a: Sent[], b: Sent[]): boolean {
  // Moodle doesn't always say the sizes.
  const rough = [...a, ...b].some((f) => f.bytes == null);
  const of = (files: Sent[]) => list(rough ? files.map((f) => ({ ...f, bytes: null })) : files);
  return of(a) === of(b);
}

/** done; draft = it got there but wasn't sent; lost = nothing changed; other = Moodle has something else. */
export type Outcome = "done" | "draft" | "lost" | "other";

export function outcome(m: Omit<Mark, "at">, s: Submission): Outcome {
  const moved = s.status !== m.was || s.changedAt !== m.since;
  if (!moved) return "lost";
  if (!sameFiles(s.files, m.files)) return "other";
  return s.status === "submitted" || !m.send ? "done" : "draft";
}

/** The student would be changing something else than what they see. */
const changed = (saw: Submission | null, is: Submission) => !saw || saw.status !== is.status || saw.attempt !== is.attempt || saw.changedAt !== is.changedAt || !sameFiles(saw.files, is.files);

// ───────────────────────────────────────────────────────────── the way

export type Step =
  | { at: "looking" }
  | { at: "uploading"; name: string; nth: number; of: number; /** 0 to 1, of everything. */ part: number }
  | { at: "saving" }
  | { at: "sending" }
  | { at: "checking" };

export type Failure =
  | "changed" // Moodle has something newer than what was on screen
  | "problems" // Moodle no longer takes this
  | "stopped" // the student stopped it in time
  | "upload" // a file didn't get there; nothing changed
  | "refused" // Moodle said no
  | "lost" // the connection was cut and nothing changed
  | "draft" // it is in Moodle, but not sent
  | "other" // Moodle has something else than what was sent
  | "unsure"; // it can't be known yet

export class HandInError extends Error {
  readonly kind: Failure;
  /** What Moodle said, if it said anything. */
  readonly said: string | null;
  /** The assignment as Moodle has it now, if it could be read. */
  readonly now: Assignment | null;
  readonly problems: Problem[];
  constructor(kind: Failure, more: { said?: string | null; now?: Assignment | null; problems?: Problem[] } = {}) {
    super(more.said ?? kind);
    this.kind = kind;
    this.said = more.said ?? null;
    this.now = more.now ?? null;
    this.problems = more.problems ?? [];
  }
}

/** What the device puts in. */
export interface Hands {
  /** Has to ask Moodle every time: here an answer that is kept is a wrong one. */
  read: Caller;
  /** Reaches only the functions in SUBMIT_FUNCTIONS. */
  write: Caller;
  /** Puts a file in a draft area of Moodle's (0 = a new one), where nobody sees it until it is saved. */
  upload(file: RemoteFile | LocalFile, area: number, told: (sent: number) => void): Promise<{ area: number; name: string; bytes: number }>;
  stopped?(): boolean;
  /** Called just before Moodle changes, and that has to be remembered. */
  mark?(m: Mark): void;
  now?(): number;
  wait?(ms: number): Promise<unknown>;
}

/** These functions answer with a list of warnings. Empty means it worked. */
function complaint(answer: unknown): string | null {
  const all = Array.isArray(answer) ? answer : ((answer as { warnings?: unknown[] })?.warnings ?? []);
  const w = all[0] as { warningcode?: string; item?: string; message?: string } | undefined;
  if (!w) return null;
  // The detail of this one is a list of internal numbers.
  return (w.warningcode !== "couldnotsubmitforgrading" && w.item) || w.message || w.warningcode || "";
}

const size = (f: { bytes: number | null }) => f.bytes ?? 0;

export async function handIn(saw: Assignment, plan: Plan, hands: Hands, told: (s: Step) => void = () => {}): Promise<Assignment> {
  const clock = hands.now ?? Date.now;
  const wait = hands.wait ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const stop = () => {
    if (hands.stopped?.()) throw new HandInError("stopped");
  };

  told({ at: "looking" });
  const start = await readAssignment(hands.read, saw, clock());
  const before = start.submission!;
  if (changed(saw.submission, before)) {
    // An earlier try that seemed lost and wasn't.
    const wanted = [...plan.keep, ...plan.add.map((f) => ({ name: moodleName(f.name), folder: "/", bytes: f.bytes }))];
    if (before.status === "submitted" && plan.add.length && sameFiles(before.files, wanted)) return start;
    throw new HandInError("changed", { now: start });
  }
  const bad = problems(start, plan, clock());
  if (bad.length) throw new HandInError("problems", { now: start, problems: bad });
  const { drafts } = start.rules;
  const mark: Omit<Mark, "at"> = { cmid: saw.cmid, files: before.files, send: plan.send || !drafts, was: before.status, since: before.changedAt };

  let area = 0;
  const saves = !untouched(before, plan);
  if (saves) {
    const all = [...plan.keep, ...plan.add];
    const total = all.reduce((n, f) => n + size(f), 0) || 1;
    const up: Sent[] = [];
    let past = 0;
    for (const [i, f] of all.entries()) {
      stop();
      const say = (sent: number) => told({ at: "uploading", name: f.name, nth: i + 1, of: all.length, part: Math.min(1, (past + Math.min(sent, size(f))) / total) });
      say(0);
      try {
        const r = await hands.upload(f, area, say);
        area = r.area;
        up.push({ name: r.name, bytes: r.bytes, folder: "folder" in f ? f.folder : "/" });
      } catch (e) {
        stop();
        if (isAuthError(e)) throw e;
        throw new HandInError("upload", { said: e instanceof Error ? e.message : String(e) });
      }
      past += size(f);
    }
    stop();
    mark.files = up;
    // A big file takes minutes: another app may have handed something in meanwhile.
    const again = toSubmission(await hands.read("mod_assign_get_submission_status", { assignid: saw.id }), clock());
    if (changed(before, again)) throw new HandInError("changed", { now: { ...start, submission: again } });
  }
  stop();

  /** true = Moodle did it, false = Moodle said no, null = nobody knows. */
  const ask = async (fn: string, params: Record<string, unknown>): Promise<{ ok: boolean | null; said: string | null }> => {
    try {
      const said = complaint(await hands.write(fn, params));
      return { ok: said == null, said };
    } catch (e) {
      if (isAuthError(e)) throw e;
      return isRefusal(e) ? { ok: false, said: (e as Error).message.replace(/^[a-z0-9_]+: /, "") } : { ok: null, said: null };
    }
  };
  const look = async () => {
    for (const pause of [0, 1500, 4000, 8000]) {
      if (pause) await wait(pause);
      try {
        return await readAssignment(hands.read, saw, clock());
      } catch (e) {
        if (isAuthError(e) || e instanceof AssignmentGoneError) break;
      }
    }
    return null;
  };

  hands.mark?.({ ...mark, at: clock() });
  let last: { ok: boolean | null; said: string | null } = { ok: true, said: null };
  if (saves) {
    told({ at: "saving" });
    last = await ask("mod_assign_save_submission", { assignmentid: saw.id, plugindata: { files_filemanager: area } });
  }
  if (last.ok && drafts && plan.send) {
    told({ at: "sending" });
    last = await ask("mod_assign_submit_for_grading", { assignmentid: saw.id, acceptsubmissionstatement: plan.accepted ? 1 : 0 });
  }

  told({ at: "checking" });
  let end = await look();
  // Cutting the connection doesn't stop Moodle: it may still be working on it.
  for (const pause of last.ok == null ? [3000, 6000] : []) {
    if (!end || outcome(mark, end.submission!) !== "lost") break;
    await wait(pause);
    end = await look();
  }
  if (!end) throw new HandInError("unsure", { said: last.said });
  const is = outcome(mark, end.submission!);
  if (is === "done") return end;
  // It got there although the answer didn't, and there is still a step to go.
  if (is === "draft" && last.ok == null && saves) throw new HandInError("draft", { now: end });
  if (is === "lost") throw new HandInError(last.ok === false ? "refused" : "lost", { now: end, said: last.said });
  throw new HandInError(is, { now: end, said: last.said });
}
