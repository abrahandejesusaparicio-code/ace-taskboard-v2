// The Moodle source with no Node in it: shared by the organizer (scripts/sorter.ts,
// over Node https) and the native app (over a Rust command). Only the transport differs.

import { findCourse, type Course, type Due } from "./moodle.ts";

export const SITE = "https://moodle.ulatina.edu.pa";

export type Params = Record<string, unknown>;

/** Moodle's form encoding for arrays and objects: courseids[0]=1, options[0][name]=x. */
export function flatten(prefix: string, value: unknown, out: [string, string][]) {
  if (Array.isArray(value)) value.forEach((v, i) => flatten(`${prefix}[${i}]`, v, out));
  else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) flatten(prefix ? `${prefix}[${k}]` : k, v, out);
  else if (value !== undefined && value !== null) out.push([prefix, String(value)]);
}

/** An assignment or quiz, keyed the same way the email organizer keyed them. */
export interface Activity {
  cmid: number;
  /** The assign/quiz id (not the cmid): what the per-module functions take. */
  instance: number;
  module: "assign" | "quiz";
  title: string;
  /** Moodle's number for the course. The same course taken twice has two. */
  courseId: number;
  course?: Course;
  due: Due | null;
  url: string;
}

/** Something Moodle says still needs action (not submitted / not attempted). */
export interface Pending extends Omit<Activity, "instance"> {
  overdue: boolean;
}

export interface MoodleSource {
  pending(): Promise<Pending[]>;
  /** Of the courses still running, or of every course the student ever took. */
  activities(scope?: "running" | "all"): Promise<Activity[]>;
  /** true = submitted/attempted, false = not yet, null = couldn't tell. */
  finished(a: Activity): Promise<boolean | null>;
}

const DAY = 86_400_000;
/** Grades trickle in after the last day; past this, a course doesn't change and isn't read again. */
const SETTLED_DAYS = 60;
export const isSettledCourse = (c: { enddate?: number }, now: number) => Boolean(c.enddate) && c.enddate! * 1000 < now - SETTLED_DAYS * DAY;

/** Unix seconds → Panama date and time (UTC−5, no DST). */
export function panamaDue(unix: number): Due {
  const iso = new Date((unix - 5 * 3600) * 1000).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

const MODULES = new Set(["assign", "quiz"]);
const cmidFrom = (url: string) => Number(new URL(url).searchParams.get("id"));
const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** Sends one web-service call and returns the parsed JSON (errors already thrown). */
export type Caller = <T = any>(fn: string, params?: Params) => Promise<T>;

/** Moodle's error envelope → an Error; anything else passes through. */
export function checkMoodle<T>(fn: string, json: any): T {
  if (json && typeof json === "object" && !Array.isArray(json) && (json.exception || json.errorcode)) throw new Error(refusalText(fn, json));
  return json as T;
}
export const refusalText = (fn: string, no: { errorcode?: string; message?: string }) =>
  `${fn}: ${no.errorcode === "invalidtoken" ? "la sesión de Moodle caducó: vuelve a conectar Moodle" : no.message || no.errorcode}`;

export function moodleSourceWith(call: Caller, opts: { now?: number; lookbackDays?: number } = {}): MoodleSource {
  const now = opts.now ?? Date.now();
  let userid: number | undefined;
  let courses: { id: number; fullname: string; enddate?: number }[] | undefined;
  const acts: Partial<Record<"running" | "all", Activity[]>> = {};

  const user = async () => (userid ??= (await call("core_webservice_get_site_info")).userid as number);
  const myCourses = async () =>
    (courses ??= ((await call<any[]>("core_enrol_get_users_courses", { userid: await user() })) ?? []).map((c) => ({ id: c.id, fullname: c.fullname ?? c.shortname, enddate: c.enddate })));
  const courseOf = (cs: { id: number; fullname: string }[], id: number) => findCourse(cs.find((c) => c.id === id)?.fullname ?? "");

  return {
    async pending() {
      const from = Math.floor(now / 1000) - (opts.lookbackDays ?? 14) * 86_400;
      const out: Pending[] = [];
      let after: number | undefined;
      for (let page = 0; page < 10; page++) {
        const r = await call("core_calendar_get_action_events_by_timesort", {
          timesortfrom: from,
          limitnum: 50,
          limittononsuspendedevents: 1,
          ...(after ? { aftereventid: after } : {}),
        });
        const events: any[] = r.events ?? [];
        for (const e of events) {
          if (!MODULES.has(e.modulename) || !e.action?.actionable) continue;
          out.push({
            cmid: cmidFrom(e.url),
            module: e.modulename,
            title: clean(e.activityname || e.name),
            courseId: e.course?.id ?? 0,
            course: findCourse(e.course?.fullname ?? ""),
            due: e.timesort ? panamaDue(e.timesort) : null,
            url: e.url,
            overdue: Boolean(e.overdue) || e.timesort * 1000 < now,
          });
        }
        if (events.length < 50) break;
        after = events[events.length - 1].id;
      }
      return out;
    },

    async activities(scope = "running") {
      const known = acts[scope];
      if (known) return known;
      const cs = await myCourses();
      // The same courses the gradebook reads, so that in the app it is one request for both.
      const courseids = cs.filter((c) => scope === "all" || !isSettledCourse(c, now)).map((c) => c.id);
      if (!courseids.length) return (acts[scope] = []);
      const [a, q] = await Promise.all([
        call("mod_assign_get_assignments", { courseids }),
        call("mod_quiz_get_quizzes_by_courses", { courseids }).catch(() => ({ quizzes: [] })),
      ]);
      const out: Activity[] = [];
      for (const c of a.courses ?? [])
        for (const x of c.assignments ?? [])
          out.push({ cmid: x.cmid, instance: x.id, module: "assign", title: clean(x.name), courseId: c.id, course: courseOf(cs, c.id), due: x.duedate ? panamaDue(x.duedate) : null, url: `${SITE}/mod/assign/view.php?id=${x.cmid}` });
      for (const x of q.quizzes ?? [])
        out.push({ cmid: x.coursemodule, instance: x.id, module: "quiz", title: clean(x.name), courseId: x.course, course: courseOf(cs, x.course), due: x.timeclose ? panamaDue(x.timeclose) : null, url: `${SITE}/mod/quiz/view.php?id=${x.coursemodule}` });
      return (acts[scope] = out);
    },

    async finished(a) {
      try {
        if (a.module === "assign") {
          const s = await call("mod_assign_get_submission_status", { assignid: a.instance });
          const st = s.lastattempt?.submission?.status ?? s.lastattempt?.teamsubmission?.status;
          // A graded one is finished too: an exam taken in class has a score and nothing handed in.
          return st === "submitted" || s.lastattempt?.graded === true || s.feedback?.grade?.grade != null;
        }
        const r = await call("mod_quiz_get_user_attempts", { quizid: a.instance, status: "finished" });
        return (r.attempts ?? []).length > 0;
      } catch {
        return null;
      }
    },
  };
}
