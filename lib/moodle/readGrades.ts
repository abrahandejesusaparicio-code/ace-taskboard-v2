// Moodle → gradebooks. Reads everything a student can see about their grades and the
// activities behind them, course by course, so that one failing never costs the others.

import { QUIZ_METHOD, toGradebook, type ActivityInfo, type RawCourse, type RawGradeItem } from "../grades/moodle.ts";
import type { Gradebook } from "../grades/types.ts";
import { isSettledCourse, type Caller } from "../sorter/moodleSource.ts";
import { activityOf, toAssignment, toSubmission, type Assignment } from "./assignments.ts";
import { isAuthError } from "./run.ts";

export interface ReadResult {
  userId: number;
  /** Freshly read courses only. */
  books: Gradebook[];
  /** Every assignment of those courses. null when Moodle didn't give the list: the known ones stay. */
  assignments: Assignment[] | null;
  /** Ids Moodle still lists for this student, read or not. */
  listed: number[];
  /** Courses that failed this time: their previous copy is still the truth. */
  failed: { courseId: number; name: string; error: string }[];
  /** Dates, attempts or submissions that couldn't be read; the previous ones were kept. */
  partial: boolean;
}

export interface ReadOptions {
  now?: number;
  previous?: Record<string, Gradebook>;
  /** The assignments already on this device. */
  known?: Record<string, Assignment>;
  /** Re-read finished terms too. */
  full?: boolean;
  onProgress?: (done: number, total: number) => void;
}

const ms = (unix?: number | null) => (unix ? unix * 1000 : null);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function readGrades(call: Caller, { now = Date.now(), previous = {}, known = {}, full = false, onProgress }: ReadOptions = {}): Promise<ReadResult> {
  const userId = (await call<{ userid: number }>("core_webservice_get_site_info")).userid;
  const all = (await call<RawCourse[]>("core_enrol_get_users_courses", { userid: userId })) ?? [];
  const settled = (c: RawCourse) => isSettledCourse(c, now);
  const wanted = all.filter((c) => full || !settled(c) || !previous[c.id]);
  if (!wanted.length) return { userId, books: [], assignments: null, listed: all.map((c) => c.id), failed: [], partial: false };

  let partial = false;
  const courseids = wanted.map((c) => c.id);
  const orPartial = <T>(p: Promise<T>): Promise<T | null> =>
    p.catch((e) => {
      if (isAuthError(e)) throw e;
      partial = true;
      return null;
    });
  const [assigns, quizzes] = await Promise.all([
    orPartial(call<any>("mod_assign_get_assignments", { courseids })),
    orPartial(call<any>("mod_quiz_get_quizzes_by_courses", { courseids })),
  ]);

  const failed: ReadResult["failed"] = [];
  const read: Assignment[] = [];
  let done = 0;
  const books = await Promise.all(
    wanted.map(async (course): Promise<Gradebook | null> => {
      try {
        const report = await call<any>("gradereport_user_get_grade_items", { courseid: course.id, userid: userId });
        const raw: RawGradeItem[] = report.usergrades?.[0]?.gradeitems ?? [];
        const old = previous[course.id];
        const { activities, assignments } = await readActivities(course, raw, assigns, quizzes, old);
        read.push(...assignments);
        return toGradebook(course, raw, activities, now);
      } catch (e) {
        if (isAuthError(e)) throw e;
        failed.push({ courseId: course.id, name: previous[course.id]?.name ?? course.fullname ?? String(course.id), error: message(e) });
        return null;
      } finally {
        onProgress?.(++done, wanted.length);
      }
    }),
  );
  return { userId, books: books.filter((b): b is Gradebook => b != null), assignments: assigns && read, listed: all.map((c) => c.id), failed, partial };

  async function readActivities(course: RawCourse, raw: RawGradeItem[], assigns: any, quizzes: any, old?: Gradebook): Promise<{ activities: Map<number, ActivityInfo>; assignments: Assignment[] }> {
    const out = new Map<number, ActivityInfo>();
    const mine: Assignment[] = [];
    // What was known last time, for whatever can't be read now.
    for (const i of old?.items ?? []) {
      if (i.cmid != null) out.set(i.cmid, { cmid: i.cmid, opensAt: i.opensAt, dueAt: i.dueAt, closesAt: i.closesAt, submitted: i.submitted, online: i.online, attempts: i.attempts });
    }
    const over = settled(course);
    const graded = new Set(raw.filter((r) => r.graderaw != null).map((r) => r.cmid));
    const inGradebook = new Set(raw.map((r) => r.cmid));
    const jobs: Promise<unknown>[] = [];

    for (const listed of assigns?.courses?.find((c: any) => c.id === course.id)?.assignments ?? []) {
      const was = out.get(listed.cmid);
      const done = graded.has(listed.cmid);
      // What is known about the submission stays until Moodle answers about it.
      const a = toAssignment(listed, course.id, now, known[listed.cmid]?.submission ?? null);
      const note = () => {
        const info = activityOf(a, done, now);
        out.set(a.cmid, { ...info, submitted: info.submitted ?? was?.submitted ?? null });
      };
      mine.push(a);
      note();
      if (done || over || !a.online) continue;
      jobs.push(
        orPartial(call<any>("mod_assign_get_submission_status", { assignid: a.id })).then((s) => {
          if (!s) return;
          a.submission = toSubmission(s, now);
          note();
        }),
      );
    }

    for (const q of (quizzes?.quizzes ?? []).filter((q: any) => q.course === course.id)) {
      const closes = ms(q.timeclose);
      const info: ActivityInfo = {
        cmid: q.coursemodule, opensAt: ms(q.timeopen), dueAt: closes, closesAt: closes, submitted: graded.has(q.coursemodule) ? true : null, online: true,
        attempts: { allowed: q.attempts ?? 1, used: null, method: QUIZ_METHOD[q.grademethod] ?? "highest" },
      };
      const was = out.get(q.coursemodule);
      out.set(q.coursemodule, info);
      const canRetake = (!closes || closes > now) && q.attempts !== 1;
      if (!inGradebook.has(q.coursemodule) || over || (graded.has(q.coursemodule) && !canRetake)) continue;
      jobs.push(
        orPartial(call<any>("mod_quiz_get_user_attempts", { quizid: q.id, status: "all" })).then((r) => {
          if (!r) {
            info.submitted ??= was?.submitted ?? null;
            info.attempts!.used = was?.attempts?.used ?? null;
            return;
          }
          const finished = (r.attempts ?? []).filter((a: any) => a.state === "finished").length;
          info.attempts!.used = (r.attempts ?? []).length;
          info.submitted = finished > 0;
        }),
      );
    }
    await Promise.all(jobs);
    return { activities: out, assignments: mine };
  }
}
