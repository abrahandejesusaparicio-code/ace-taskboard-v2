// One sync for everything: the board's tasks, the gradebooks and the pending surveys come
// out of the same run and share its requests. Each part succeeds or fails on its own, and
// a failure never erases what was already known.

import { createOps } from "../ace-ops/ops.ts";
import type { Store } from "../ace-ops/store.ts";
import { diffAssignment, diffCourse, type Change } from "../grades/history.ts";
import type { RawCourse } from "../grades/moodle.ts";
import { newest, withActivity, type Assignment } from "../moodle/assignments.ts";
import { readGrades, type ReadResult } from "../moodle/readGrades.ts";
import { isAuthError, runner } from "../moodle/run.ts";
import { isSettledCourse, moodleSourceWith, type Caller } from "../sorter/moodleSource.ts";
import { syncMoodle, type SyncLine } from "../sorter/moodleSync.ts";
import { recordSync } from "../sorter/syncStatus.ts";
import { summary } from "../sorter/plan.ts";
import { findPendingSurveys, type Survey } from "../surveys/feedback.ts";
import type { PartStatus, PulseData } from "./storage.ts";

const KEEP_CHANGES = 400;

type Result<T> = { ok: true; value: T } | { ok: false; error: string; auth: boolean };

export interface Outcome {
  at: number;
  /** null = this build has no task sync of its own (the demo). */
  tasks: Result<SyncLine[]> | null;
  grades: Result<ReadResult>;
  surveys: Result<Survey[]>;
}

export interface SyncOptions {
  send: Caller;
  store: Store;
  data: Pick<PulseData, "books" | "assignments">;
  now?: number;
  /** Re-read finished terms too. */
  full?: boolean;
  onProgress?: (done: number, total: number) => void;
}

const settle = <T>(p: Promise<T>): Promise<Result<T>> =>
  p.then(
    (value) => ({ ok: true as const, value }),
    (e) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e), auth: isAuthError(e) }),
  );

export async function runSync({ send, store, data, now = Date.now(), full, onProgress }: SyncOptions): Promise<Outcome> {
  const call = runner(send);
  // A device that has grades from before assignments were kept reads everything once.
  full ||= !Object.keys(data.assignments).length;
  const [tasks, grades, surveys] = await Promise.all([
    settle(syncMoodle(createOps(store), moodleSourceWith(call, { now }), now)),
    settle(readGrades(call, { now, previous: data.books, known: data.assignments, full, onProgress })),
    settle(
      (async () => {
        const userid = (await call<{ userid: number }>("core_webservice_get_site_info")).userid;
        const courses = (await call<RawCourse[]>("core_enrol_get_users_courses", { userid })) ?? [];
        const recent = courses.filter((c) => !isSettledCourse(c, now));
        return findPendingSurveys(call, userid, recent.map((c) => ({ id: c.id, name: data.books[c.id]?.name ?? c.fullname ?? "" })));
      })(),
    ),
  ]);
  // The other devices show when the board was last updated.
  await recordSync(store, tasks.ok, tasks.ok ? summary(tasks.value.map((l) => ({ ...l, email: undefined as never, event: "due" as const }))) : tasks.error);
  return { at: now, tasks, grades, surveys };
}

const failed = (was: PartStatus, r: { error: string; auth: boolean }, at: number): PartStatus => ({ ...was, state: "error", tried: at, message: r.error, auth: r.auth });
const worked = (at: number, state: "ok" | "partial" = "ok", message: string | null = null): PartStatus => ({ state, at, tried: at, message, auth: false });

/**
 * Folds a run into what the device knows. Separate from runSync because the student may
 * have edited a plan while the run was on: only what Moodle owns is replaced.
 */
export function applySync(data: PulseData, run: Outcome): { data: PulseData; news: Change[] } {
  const next: PulseData = { ...data, sync: { ...data.sync } };
  const { at } = run;
  let news: Change[] = [];

  if (run.tasks) {
    next.sync.tasks = run.tasks.ok
      ? worked(at, "ok", run.tasks.value.filter((l) => l.action === "aviso").map((l) => l.text).join("\n") || null)
      : failed(data.sync.tasks, run.tasks, at);
  }

  next.sync.surveys = run.surveys.ok ? worked(at) : failed(data.sync.surveys, run.surveys, at);
  if (run.surveys.ok) next.surveys = run.surveys.value;

  if (!run.grades.ok) {
    next.sync.grades = failed(data.sync.grades, run.grades, at);
    return { data: next, news };
  }
  const { failed: missed, listed, partial, assignments } = run.grades.value;
  let { books } = run.grades.value;
  if (assignments) {
    const read = new Set(books.map((b) => b.courseId));
    const kept = assignments.map((a) => newest(a, data.assignments[a.cmid]));
    const course = new Map(books.map((b) => [b.courseId, b.name]));
    for (const a of kept) news.push(...changed(data.assignments[a.cmid], a, course.get(a.courseId) ?? "", at));
    next.assignments = Object.fromEntries([...Object.values(data.assignments).filter((a) => !read.has(a.courseId)), ...kept].map((a) => [a.cmid, a]));
    // One that was opened while this run was on knows more than the run.
    const later = kept.filter((a, i) => a !== assignments[i]);
    books = books.map((b) => later.filter((a) => a.courseId === b.courseId).reduce((book, a) => withActivity(book, a, at), b));
  }
  const first = Object.keys(data.books).length === 0;
  next.books = { ...data.books };
  next.seenAt = { ...data.seenAt };
  for (const book of books) {
    const before = data.books[book.courseId];
    next.books[book.courseId] = book;
    if (!before) {
      // The very first read is not news; a course that shows up later is.
      if (!first) news.push({ id: `${book.courseId}:course_added::${at}`, at, kind: "course_added", courseId: book.courseId, courseName: book.name });
      continue;
    }
    news.push(...diffCourse(before, book, data.overrides[book.courseId] ?? {}, data.policy, at).changes);
  }
  for (const c of news) if (c.kind === "graded" && c.itemId) next.seenAt[c.itemId] ??= at;
  next.gone = Object.keys(next.books).map(Number).filter((id) => !listed.includes(id));
  if (news.length) next.changes = [...news, ...data.changes].slice(0, KEEP_CHANGES);
  if (first) next.readUntil = at;
  const names = missed.map((f) => f.name).join(", ") || null;
  next.sync.grades =
    missed.length && !books.length ? failed(data.sync.grades, { error: missed[0].error, auth: false }, at) : worked(at, missed.length || partial ? "partial" : "ok", names);
  return { data: next, news };
}

/** The first time isn't news, and neither is an older read. */
const changed = (was: Assignment | undefined, is: Assignment, course: string, at: number) => (was && was !== is && was.readAt < is.readAt ? diffAssignment(was, is, course, at) : []);

/** One assignment read again by itself, and what it means for its grade. */
export function applyAssignment(data: PulseData, fresh: Assignment, now: number): PulseData {
  const was = data.assignments[fresh.cmid];
  const a = newest(fresh, was);
  const book = data.books[a.courseId];
  const news = changed(was, a, book?.name ?? "", now);
  return {
    ...data,
    assignments: { ...data.assignments, [a.cmid]: a },
    books: book ? { ...data.books, [a.courseId]: withActivity(book, a, now) } : data.books,
    ...(news.length > 0 && { changes: [...news, ...data.changes].slice(0, KEEP_CHANGES) }),
  };
}

// ───────────────────────────────────────────────────────────── when to sync by itself

const FRESH = 30 * 60_000;
const FIRST_RETRY = 2 * 60_000;
const LONGEST = 4 * 3_600_000;

/** Every half hour when all is well; after a failure, in 2, 4, 8… minutes, up to 4 hours. */
export function autoSyncDue({ tried, failures, auth, now }: { tried: number | null; failures: number; auth: boolean; now: number }): boolean {
  if (auth) return false;
  const wait = failures ? Math.min(FIRST_RETRY * 2 ** (failures - 1), LONGEST) : FRESH;
  return now - (tried ?? 0) >= wait;
}
