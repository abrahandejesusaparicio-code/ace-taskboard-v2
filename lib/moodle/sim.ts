// A Moodle that lives in memory, to test handing in: nothing here can touch the real one.
// It does what 4.5 does (mod/assign/locallib.php, webservice/upload.php), the unpleasant part
// included: files that are too big or too many are dropped without a word, and what already
// has a grade can still be replaced.
//
// The tests use it directly; scripts/sim-moodle.ts serves it to the app.

import { SITE, refusalText, type Caller, type Params } from "../sorter/moodleSource.ts";
import { moodleName } from "./files.ts";

const DAY = 86_400;
const MB = 1024 * 1024;

interface Stored {
  name: string;
  folder: string;
  bytes: number;
  data: Uint8Array | null;
  at: number;
}

export interface SimAssignment {
  id: number;
  cmid: number;
  course: number;
  name: string;
  intro: string;
  attached: { name: string; data: Uint8Array; at?: number }[];
  opens: number;
  due: number;
  cutoff: number;
  max: number;
  bytes: number;
  types: string;
  drafts: boolean;
  statement: string | null;
  text: boolean;
  team: boolean;
  locked: boolean;
  grade: number | null;
  attempt: number;
  status: "new" | "draft" | "submitted" | "reopened";
  files: Stored[];
  changed: number;
}

/**
 * What goes wrong with the next call to a function (or "upload"):
 * lost = it is done, but the answer never comes back; cut = it never arrives; no = an error of Moodle's;
 * out = the session ends there, until signIn().
 */
export type Trouble = "lost" | "cut" | "no" | "out";

const text = (s: string) => new TextEncoder().encode(s);

export function simMoodle(now: () => number = Date.now) {
  const unix = () => Math.floor(now() / 1000);
  const t0 = unix();
  const make = (id: number, name: string, over: Partial<SimAssignment>): SimAssignment => ({
    id, cmid: 1000 + id, course: 1, name, intro: "<p>Entrega tu trabajo en un solo documento.</p>", attached: [], opens: t0 - 10 * DAY, due: t0 + 3 * DAY, cutoff: 0,
    max: 20, bytes: 20 * MB, types: "", drafts: false, statement: null, text: false, team: false, locked: false, grade: null, attempt: 0, status: "new", files: [], changed: 0, ...over,
  });
  const stored = (name: string, body: string, days: number): Stored => ({ name, folder: "/", bytes: text(body).length, data: text(body), at: t0 + days * DAY });
  const assignments = [
    make(1, "TALLER 1: VECTORES", { intro: `<p>Resuelve los <strong>cinco</strong> problemas de la guía.</p><p><img src="${SITE}/webservice/pluginfile.php/9/mod_assign/intro/dibujo.png" alt="Dibujo"></p>`, attached: [{ name: "Guía de vectores.pdf", data: text("%PDF-1.4 guía") }, { name: "Plantilla.docx", data: text("PK plantilla") }] }),
    make(2, "INFORME 2: PÉNDULO", { max: 1, types: ".pdf", due: t0 - DAY, cutoff: t0 + 2 * DAY }),
    make(3, "PROYECTO: PROPUESTA", { drafts: true, statement: "<p>Este trabajo es mío.</p>", due: t0 + 9 * DAY }),
    make(4, "TALLER 2: FUERZAS", { status: "submitted", files: [stored("Taller 2.pdf", "%PDF-1.4 taller dos", -1), stored("Fotos.zip", "PK fotos", -1)], changed: t0 - DAY }),
    make(5, "PRUEBA CORTA", { due: t0 - 5 * DAY, cutoff: t0 - 4 * DAY }),
    make(6, "ENSAYO EN LÍNEA", { text: true, course: 2 }),
    make(7, "TRABAJO EN GRUPO", { team: true, course: 2 }),
    make(8, "TALLER 3: ENERGÍA", { status: "reopened", attempt: 1, course: 2, max: 2, types: "document" }),
    make(9, "TALLER 0: REPASO", { status: "submitted", files: [stored("Repaso.pdf", "%PDF-1.4 repaso", -8)], changed: t0 - 8 * DAY, due: t0 - 7 * DAY, grade: 88 }),
  ];
  const courses = [
    { id: 1, shortname: "FIS", fullname: "UDH-B1-001-FIS-014A-26-03-G2 - Física Aplicada II", startdate: t0 - 60 * DAY, enddate: t0 + 45 * DAY },
    { id: 2, shortname: "ESP", fullname: "UDH-B1-001-ESP-010-26-03-G1 - Español", startdate: t0 - 60 * DAY, enddate: t0 + 45 * DAY },
  ];
  const areas = new Map<number, Stored[]>();
  const trouble = new Map<string, Trouble[]>();
  let ended = false;
  const log: string[] = [];
  let nextArea = 500;

  const find = (id: unknown) => {
    const a = assignments.find((x) => x.id === Number(id));
    if (!a) throw refuse("invalidrecord", "Can't find data record in database.");
    return a;
  };
  const isOpen = (a: SimAssignment) => !a.locked && a.opens <= unix() && (!a.cutoff || unix() <= a.cutoff) && !(a.drafts && a.status === "submitted");
  const warning = (a: SimAssignment, warningcode: string, item: string, message: string) => [{ item, itemid: a.id, warningcode, message }];
  const address = (a: SimAssignment, area: string, f: { name: string; folder?: string }) => `${SITE}/webservice/pluginfile.php/${a.cmid}/${area}${f.folder ?? "/"}${encodeURIComponent(f.name)}`;
  const listed = (a: SimAssignment, area: string, files: { name: string; folder?: string; bytes: number; at: number }[]) => files.map((f) => ({ filename: f.name, filepath: f.folder ?? "/", filesize: f.bytes, fileurl: address(a, area, f), timemodified: f.at, mimetype: f.name.endsWith(".pdf") ? "application/pdf" : "application/octet-stream", isexternalfile: false }));
  const config = (plugin: string, name: string, value: string) => ({ plugin, subtype: "assignsubmission", name, value });

  const answers: Record<string, (p: any) => unknown> = {
    core_webservice_get_site_info: () => ({ userid: 5, fullname: "Estudiante de prueba", uploadfiles: 1, usermaxuploadfilesize: 500 * MB }),
    core_enrol_get_users_courses: () => courses,
    mod_assign_get_assignments: ({ courseids }) => ({
      courses: courses.filter((c) => courseids.map(Number).includes(c.id)).map((c) => ({
        id: c.id,
        assignments: assignments.filter((a) => a.course === c.id).map((a) => ({
          id: a.id, cmid: a.cmid, course: c.id, name: a.name, intro: a.intro, introfiles: [], introattachments: listed(a, "introattachment", a.attached.map((f) => ({ name: f.name, bytes: f.data.length, at: f.at ?? a.opens }))),
          allowsubmissionsfromdate: a.opens, duedate: a.due, cutoffdate: a.cutoff, nosubmissions: 0, submissiondrafts: a.drafts ? 1 : 0, requiresubmissionstatement: a.statement ? 1 : 0, ...(a.statement && { submissionstatement: a.statement }),
          teamsubmission: a.team ? 1 : 0, maxattempts: -1, grade: 100,
          configs: [config("file", "enabled", "1"), config("file", "maxfilesubmissions", String(a.max)), config("file", "maxsubmissionsizebytes", String(a.bytes)), config("file", "filetypeslist", a.types), config("comments", "enabled", "1"), ...(a.text ? [config("onlinetext", "enabled", "1")] : [])],
        })),
      })),
    }),
    mod_quiz_get_quizzes_by_courses: () => ({ quizzes: [] }),
    mod_quiz_get_user_attempts: () => ({ attempts: [] }),
    mod_feedback_get_feedbacks_by_courses: () => ({ feedbacks: [] }),
    core_completion_get_activities_completion_status: () => ({ statuses: [] }),
    core_calendar_get_action_events_by_timesort: () => ({
      events: assignments.filter((a) => a.status !== "submitted" && isOpen(a)).map((a) => {
        const c = courses.find((x) => x.id === a.course)!;
        return { id: a.cmid, name: `${a.name} is due`, activityname: a.name, modulename: "assign", timesort: a.due, overdue: a.due < unix(), course: c, url: `${SITE}/mod/assign/view.php?id=${a.cmid}`, action: { actionable: true } };
      }),
    }),
    gradereport_user_get_grade_items: ({ courseid }) => {
      const mine = assignments.filter((a) => a.course === Number(courseid));
      return { usergrades: [{ gradeitems: [
        ...mine.map((a) => ({ id: a.cmid, itemname: a.name, itemtype: "mod", itemmodule: "assign", iteminstance: a.id, cmid: a.cmid, categoryid: 10, weightraw: 1 / mine.length, graderaw: a.grade, gradedategraded: a.grade == null ? null : a.changed + DAY, status: a.grade == null ? "novalue" : undefined, grademin: 0, grademax: 100 })),
        { id: 900, itemname: "Trabajos", itemtype: "category", iteminstance: 10, categoryid: null, weightraw: 1, graderaw: null, grademin: 0, grademax: 100 },
        { id: 901, itemtype: "course", iteminstance: 9, graderaw: null, grademin: 0, grademax: 100 },
      ] }] };
    },
    mod_assign_get_submission_status: ({ assignid }) => {
      const a = find(assignid);
      const submission = { id: 70 + a.id, userid: 5, attemptnumber: a.attempt, timecreated: a.changed, timemodified: a.changed || a.opens, status: a.status, groupid: 0, plugins: [{ type: "file", name: "File submissions", fileareas: [{ area: "submission_files", files: listed(a, "submission_files", a.files) }] }, { type: "comments", name: "Submission comments" }] };
      return { lastattempt: { [a.team ? "teamsubmission" : "submission"]: submission, submissionsenabled: true, locked: a.locked, graded: a.grade != null, canedit: isOpen(a), cansubmit: isOpen(a) && a.drafts && a.status === "draft", extensionduedate: 0, blindmarking: false, gradingstatus: a.grade == null ? "notgraded" : "graded", usergroups: [] }, warnings: [] };
    },

    mod_assign_save_submission: ({ assignmentid, plugindata }) => {
      const a = find(assignmentid);
      if (!isOpen(a)) return warning(a, "couldnotsavesubmission", "The due date for this assignment has now passed", "Could not save submission.");
      const area = areas.get(Number(plugindata?.files_filemanager)) ?? [];
      if (!area.length) return warning(a, "couldnotsavesubmission", "Nothing was submitted", "Could not save submission.");
      const fits = area.filter((f) => !a.bytes || f.bytes <= a.bytes).slice(0, a.max);
      a.files = fits.map((f) => ({ ...f, at: unix() }));
      if (!fits.length) return warning(a, "couldnotsavesubmission", "Nothing was submitted", "Could not save submission.");
      a.status = a.drafts ? "draft" : "submitted";
      a.changed = Math.max(unix(), a.changed + 1);
      return [];
    },
    mod_assign_submit_for_grading: ({ assignmentid, acceptsubmissionstatement }) => {
      const a = find(assignmentid);
      if (!isOpen(a) || (a.statement && !Number(acceptsubmissionstatement)) || a.status === "submitted") return warning(a, "couldnotsubmitforgrading", `User id: 5, Assignment id: ${a.id} Notices:`, "Could not submit for grading.");
      a.status = "submitted";
      a.changed = Math.max(unix(), a.changed + 1);
      return [];
    },
  };

  /** Runs one thing with the trouble that was planned for it: "upload", or "upload#name.pdf" for one of them. */
  async function run<T>(what: string, which: unknown, job: () => T): Promise<T> {
    log.push(what);
    const plan = trouble.get(what)?.shift() ?? trouble.get(`${what}#${which}`)?.shift();
    if (plan === "out") ended = true;
    if (ended) throw refuse("invalidtoken", "Token inválido");
    if (plan === "cut") throw new SimCut();
    if (plan === "no") throw refuse("internalerror", "Algo salió mal en Moodle");
    const answer = job();
    if (plan === "lost") throw new SimCut();
    return structuredClone(answer);
  }

  return {
    assignments, log,
    ended: () => ended,
    signIn: () => void (ended = false),
    /** The next calls to `what` go wrong, one after the other. */
    fail: (what: string, ...how: Trouble[]) => void trouble.set(what, [...(trouble.get(what) ?? []), ...how]),
    answer: (fn: string, params: Params) => run(fn, params.assignid ?? params.assignmentid, () => {
      if (!answers[fn]) throw refuse("invalidrecord", `No existe ${fn}`);
      return answers[fn](params);
    }),
    /** webservice/upload.php: a list with one entry, which may be an error. */
    upload: (file: { name: string; data: Uint8Array | null; bytes: number }, area: number, folder = "/") => run("upload", file.name, () => {
      const id = area > 0 ? area : nextArea++;
      const files = areas.get(id) ?? [];
      areas.set(id, files);
      const name = moodleName(file.name);
      if (files.some((f) => f.name === name && f.folder === folder)) return [{ filename: name, errortype: "filenameexist", error: `File name already exists: ${name}` }];
      files.push({ name, folder, bytes: file.bytes, data: file.data, at: unix() });
      return [{ component: "user", filearea: "draft", filename: name, filepath: folder, itemid: id, filesize: file.bytes }];
    }),
    /** What an address of Moodle's holds. */
    file(url: string): Uint8Array | null {
      for (const a of assignments) {
        const own = a.files.find((f) => address(a, "submission_files", f) === url);
        if (own) return own.data;
        const given = a.attached.find((f) => address(a, "introattachment", f) === url);
        if (given) return given.data;
      }
      return null;
    },
    named: (start: string) => assignments.find((a) => a.name.startsWith(start))!,
  };
}
export type Sim = ReturnType<typeof simMoodle>;

/** The connection was cut. */
export class SimCut extends Error {
  constructor() {
    super("No se pudo conectar a Moodle (connection reset).");
  }
}
/** Moodle's error envelope, as an error. */
export class SimRefusal extends Error {
  readonly errorcode: string;
  constructor(errorcode: string, message: string) {
    super(message);
    this.errorcode = errorcode;
  }
}
const refuse = (code: string, message: string) => new SimRefusal(code, message);

/** The same as the app's transports, straight to the simulator. */
export const simCaller = (sim: Sim) => ((fn: string, params: Params = {}) => sim.answer(fn, params).catch(heard(fn))) as Caller;
/** A refusal, in the words the app's transports use. */
export const heard = (fn: string) => (e: unknown): never => {
  throw e instanceof SimRefusal ? new Error(refusalText(fn, e)) : e;
};
