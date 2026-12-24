// Moodle → gradebooks. Reads everything a student can see about their grades and the
// activities behind them, course by course, so that one failing never costs the others.

import { QUIZ_METHOD, toGradebook, type ActivityInfo, type RawCourse, type RawGradeItem } from "../grades/moodle.ts";
import type { Gradebook } from "../grades/types.ts";
import type { Caller } from "../sorter/moodleSource.ts";
import { isAuthError } from "./run.ts";

const DAY = 86_400_000;
/** Grades trickle in after the last day; older courses don't change and aren't re-read. */
const SETTLED_DAYS = 60;

export interface ReadResult {
  userId: number;
  /** Freshly read courses only. */
  books: Gradebook[];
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
  /** Re-read finished terms too. */
  full?: boolean;
  onProgress?: (done: number, total: number) => void;
}

const ms = (unix?: number | null) => (unix ? unix * 1000 : null);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function readGrades(call: Caller, { now = Date.now(), previous = {}, full = false, onProgress }: ReadOptions = {}): Promise<ReadResult> {
  const userId = (await call<{ userid: number }>("core_webservice_get_site_info")).userid;
  const all = (await call<RawCourse[]>("core_enrol_get_users_courses", { userid: userId })) ?? [];
  const settled = (c: RawCourse) => Boolean(c.enddate) && c.enddate! * 1000 < now - SETTLED_DAYS * DAY;
  const wanted = all.filter((c) => full || !settled(c) || !previous[c.id]);
  if (!wanted.length) return { userId, books: [], listed: all.map((c) => c.id), failed: [], partial: false };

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
  let done = 0;
  const books = await Promise.all(
    wanted.map(async (course): Promise<Gradebook | null> => {
      try {
        const report = await call<any>("gradereport_user_get_grade_items", { courseid: course.id, userid: userId });
        const raw: RawGradeItem[] = report.usergrades?.[0]?.gradeitems ?? [];
        const old = previous[course.id];
        const activities = await readActivities(course, raw, assigns, quizzes, old);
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
  return { userId, books: books.filter((b): b is Gradebook => b != null), listed: all.map((c) => c.id), failed, partial };

  async function readActivities(course: RawCourse, raw: RawGradeItem[], assigns: any, quizzes: any, old?: Gradebook): Promise<Map<number, ActivityInfo>> {
    const out = new Map<number, ActivityInfo>();
    // What was known last time, for whatever can't be read now.
    for (const i of old?.items ?? []) {
      if (i.cmid != null) out.set(i.cmid, { cmid: i.cmid, opensAt: i.opensAt, dueAt: i.dueAt, closesAt: i.closesAt, submitted: i.submitted, online: i.online, attempts: i.attempts });
    }
    const over = settled(course);
    const graded = new Set(raw.filter((r) => r.graderaw != null).map((r) => r.cmid));
    const inGradebook = new Set(raw.map((r) => r.cmid));
    const jobs: Promise<unknown>[] = [];

    for (const a of assigns?.courses?.find((c: any) => c.id === course.id)?.assignments ?? []) {
      const info: ActivityInfo = {
        cmid: a.cmid, opensAt: ms(a.allowsubmissionsfromdate), dueAt: ms(a.duedate), closesAt: ms(a.cutoffdate),
        submitted: graded.has(a.cmid) ? true : null, online: !a.nosubmissions, attempts: null,
      };
      const was = out.get(a.cmid);
      out.set(a.cmid, info);
      if (!inGradebook.has(a.cmid) || graded.has(a.cmid) || over || a.nosubmissions) continue;
      jobs.push(
        orPartial(call<any>("mod_assign_get_submission_status", { assignid: a.id })).then((s) => {
          if (!s) return void (info.submitted = was?.submitted ?? null);
          const last = s.lastattempt ?? {};
          const status = last.submission?.status ?? last.teamsubmission?.status;
          info.submitted = status === "submitted";
          // A personal extension moves both dates; a teacher closing it by hand ends it now.
          const extension = ms(last.extensionduedate);
          if (extension) Object.assign(info, { dueAt: Math.max(extension, info.dueAt ?? 0), closesAt: info.closesAt ? Math.max(extension, info.closesAt) : null });
          else if (last.submissionsenabled === false && info.dueAt && info.dueAt < now) info.closesAt = Math.min(info.closesAt ?? now, now);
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
    return out;
  }
}
