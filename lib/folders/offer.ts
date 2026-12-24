// The student's files in an assignment's folder, as something to hand in. Nothing here
// chooses for them: it says what there is and how each file stands.

import type { Assignment, Submission } from "../moodle/assignments.ts";
import { moodleName, namesFor } from "../moodle/files.ts";
import { unfit, type LocalFile, type Origin, type Plan } from "../moodle/handIn.ts";
import type { Work } from "./types.ts";

export const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** The name it has in Moodle, from there or from here. */
const isCalled = (path: string, name: string) => name === moodleName(nameOf(path)) || name === namesFor([{ name: nameOf(path) }])[0];

/** What went from the folder the last time, exactly as it was. */
export interface Went {
  /** When it changed, as Moodle says. With another date, someone handed in something else. */
  at: number | null;
  files: Origin[];
}

/** Once Moodle has it: what went now, and what stayed there from before. */
export function wentWith(was: Went | undefined, before: Submission | null, plan: Pick<Plan, "keep" | "add">, after: Submission): Went {
  const now = plan.add.flatMap((f) => f.from ?? []);
  const stay = was?.at === before?.changedAt ? (was?.files ?? []).filter((o) => !now.some((f) => f.path === o.path) && plan.keep.some((k) => isCalled(o.path, k.name))) : [];
  return { at: after.changedAt, files: [...stay, ...now] };
}

/** Moodle's clock and this computer's don't have to agree. */
const DRIFT = 10 * 60_000;

/** Next to what Moodle has: the same file, one that changed after it went up, or another one with its name. */
export type Against = "same" | "later" | "other";

export function against(f: Work, { submission: s }: Pick<Assignment, "submission">, went?: Went): Against | null {
  if (!s) return null;
  const sent = went?.at === s.changedAt ? went?.files.find((o) => o.path === f.path) : null;
  if (sent) return sent.bytes === f.bytes && sent.at === f.at ? "same" : "later";
  // It went from the website or another app: only its name, its size and its date can tell.
  const there = s.files.find((x) => x.folder === "/" && isCalled(f.path, x.name));
  if (!there) return null;
  const after = s.changedAt == null ? 0 : f.at - s.changedAt;
  if (there.bytes == null || there.bytes === f.bytes) return after > DRIFT ? "later" : "same";
  return after > 0 ? "later" : "other";
}

export interface Offer {
  file: Work;
  against: Against | null;
  /** Why it can't be handed in here. */
  no: ReturnType<typeof unfit>;
}

/** Everything the student has there and hasn't chosen yet. What fits goes first. */
export function offers(a: Pick<Assignment, "rules" | "submission">, work: Work[], add: LocalFile[], went?: Went): Offer[] {
  const chosen = new Set(add.map((f) => f.from?.path));
  const all = work.filter((f) => !chosen.has(f.path)).map((file) => ({ file, against: against(file, a, went), no: unfit(a.rules, { name: nameOf(file.path), bytes: file.bytes }) }));
  return [...all.filter((o) => !o.no), ...all.filter((o) => o.no)];
}

/** The name one of them waits under: its own, unless another one from the folder already has it. */
export function nameFor(file: Pick<Work, "path">, add: LocalFile[]): string {
  return namesFor([{ name: nameOf(file.path) }], add.filter((f) => f.from && f.from.path !== file.path).map((f) => f.name))[0];
}

/** The copies the student has gone on working on since. */
export const behind = (add: LocalFile[], work: Work[]): { copy: LocalFile; now: Work }[] =>
  add.flatMap((copy) => {
    const now = work.find((w) => w.path === copy.from?.path);
    return now && (now.bytes !== copy.from!.bytes || now.at !== copy.from!.at) ? [{ copy, now }] : [];
  });
