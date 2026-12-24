import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { analyze } from "../grades/analyze.ts";
import { DEFAULT_POLICY } from "../grades/policy.ts";
import { resolveCourse } from "../grades/resolve.ts";
import { answerFor, findPendingSurveys, parseOptions, submitSurvey } from "../surveys/feedback.ts";
import type { Caller, Params } from "../sorter/moodleSource.ts";
import { isRead, isSubmit, isSurvey, READ_FUNCTIONS, SUBMIT_FUNCTIONS, SURVEY_FUNCTIONS } from "./functions.ts";
import { readGrades } from "./readGrades.ts";
import { isAuthError, limiter, MoodleAuthError, runner } from "./run.ts";

const NOW = Date.parse("2026-11-01T12:00:00-05:00");
const at = (days: number) => Math.floor((NOW + days * 86_400_000) / 1000);
const noWait = () => Promise.resolve();

/** A Moodle with two courses: one running, one finished long ago. */
function fakeMoodle(patch: Record<string, (p: any) => unknown> = {}) {
  const log: string[] = [];
  const item = (id: number, name: string, module: string, category: number, grade: number | null) => ({
    id, itemname: name, itemtype: "mod", itemmodule: module, iteminstance: id, cmid: id, categoryid: category,
    weightraw: grade == null ? 0 : 1, status: grade == null ? "novalue" : undefined, graderaw: grade, gradedategraded: grade == null ? null : at(-5), grademin: 0, grademax: 100,
  });
  const cat = (id: number, name: string, weight: number, grade: number | null) => ({ id: id + 900, itemname: name, itemtype: "category", iteminstance: id, categoryid: null, weightraw: weight, status: grade == null ? "novalue" : undefined, graderaw: grade, grademin: 0, grademax: 100 });
  const answers: Record<string, (p: any) => unknown> = {
    core_webservice_get_site_info: () => ({ userid: 5 }),
    core_enrol_get_users_courses: () => [
      { id: 1, shortname: "a", fullname: "UDH-B1-001-FIS-014A-26-03-G2 - Física Aplicada II", startdate: at(-60), enddate: at(40) },
      { id: 2, shortname: "b", fullname: "UDH-B1-001-EDU-005A-26-01-G1 - Inglés I", startdate: at(-300), enddate: at(-200) },
    ],
    mod_assign_get_assignments: () => ({ courses: [{ id: 1, assignments: [
      { id: 71, cmid: 101, name: "Taller 1", duedate: at(-10), cutoffdate: 0, allowsubmissionsfromdate: 0, nosubmissions: 0 },
      { id: 72, cmid: 102, name: "Taller 2", duedate: at(3), cutoffdate: at(5), allowsubmissionsfromdate: 0, nosubmissions: 0 },
    ] }] }),
    mod_quiz_get_quizzes_by_courses: () => ({ quizzes: [{ id: 81, coursemodule: 103, course: 1, timeopen: 0, timeclose: at(6), attempts: 2, grademethod: 1 }] }),
    gradereport_user_get_grade_items: ({ courseid }) => ({ usergrades: [{ gradeitems: courseid === 1
      ? [item(101, "Taller 1", "assign", 10, 90), item(102, "Taller 2", "assign", 10, null), item(103, "Quiz", "quiz", 11, 60), cat(10, "Talleres", 0.5, 90), cat(11, "Quices", 0.5, 60),
         { id: 1, itemtype: "course", iteminstance: 9, graderaw: 150, grademin: 0, grademax: 200 }]
      : [item(201, "Final", "assign", 20, 80), cat(20, "Todo", 1, 80), { id: 2, itemtype: "course", iteminstance: 19, graderaw: 80, grademin: 0, grademax: 100 }] }] }),
    mod_assign_get_submission_status: () => ({ lastattempt: { submission: { status: "new" }, submissionsenabled: true, extensionduedate: 0 } }),
    mod_quiz_get_user_attempts: () => ({ attempts: [{ state: "finished" }] }),
    ...patch,
  };
  const call = (async (fn: string, params: Params = {}) => {
    log.push(fn);
    if (!answers[fn]) throw new Error(`${fn}: no existe`);
    return structuredClone(await answers[fn](params));
  }) as Caller;
  return { call, log };
}

describe("what may be asked of Moodle", () => {
  test("nothing in the reading list can write", () => {
    for (const fn of READ_FUNCTIONS) assert.match(fn, /_get_/, fn);
    for (const fn of SURVEY_FUNCTIONS) assert.ok(!isRead(fn) && isSurvey(fn) && !isSubmit(fn));
    for (const fn of SUBMIT_FUNCTIONS) assert.ok(!isRead(fn) && !isSurvey(fn) && isSubmit(fn));
    for (const fn of ["core_grades_update_grades", "mod_assign_save_grade", "", undefined, "toString"]) assert.ok(!isRead(fn) && !isSurvey(fn) && !isSubmit(fn));
  });

  test("the Rust bridge enforces the same three lists", () => {
    const rust = readFileSync(new URL("../../src-tauri/src/net.rs", import.meta.url), "utf8");
    const list = (name: string) => [...rust.match(new RegExp(`${name}: &\\[&str\\] = &\\[([^\\]]*)\\]`))![1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(list("READ_FUNCTIONS"), [...READ_FUNCTIONS]);
    assert.deepEqual(list("SURVEY_FUNCTIONS"), [...SURVEY_FUNCTIONS]);
    assert.deepEqual(list("SUBMIT_FUNCTIONS"), [...SUBMIT_FUNCTIONS]);
  });

  test("a whole grade read stays inside the reading list", async () => {
    const m = fakeMoodle();
    await readGrades(runner(m.call), { now: NOW });
    for (const fn of m.log) assert.ok(isRead(fn), fn);
  });
});

describe("the sync runner", () => {
  test("the same question is asked once, even at the same time", async () => {
    const m = fakeMoodle();
    const call = runner(m.call);
    await Promise.all([call("core_webservice_get_site_info"), call("core_webservice_get_site_info")]);
    await call("core_webservice_get_site_info");
    assert.equal(m.log.length, 1);
  });

  test("network trouble is retried with growing waits; Moodle's no is final", async () => {
    let tries = 0;
    const waits: number[] = [];
    const wait = async (ms: number) => waits.push(ms);
    const flaky = runner((async () => { if (++tries < 3) throw new Error("ECONNRESET"); return 7; }) as Caller, { wait });
    assert.equal(await flaky("x"), 7);
    assert.deepEqual(waits, [600, 1200]);
    tries = 0;
    const refused = runner((async () => { tries++; throw new Error("gradereport_x: No tiene permiso"); }) as Caller, { wait: noWait });
    await assert.rejects(refused("x"), /permiso/);
    assert.equal(tries, 1);
  });

  test("an expired session stops everything at once", async () => {
    let sent = 0;
    const call = runner((async () => { sent++; throw new Error("x: la sesión de Moodle caducó: vuelve a conectar Moodle"); }) as Caller, { wait: noWait });
    await assert.rejects(call("a"), MoodleAuthError);
    await assert.rejects(call("b"), MoodleAuthError);
    assert.equal(sent, 1);
    assert.equal(isAuthError(new Error("fetch failed")), false);
  });

  test("never more calls at once than allowed", async () => {
    let now = 0;
    let most = 0;
    const slot = limiter(3);
    await Promise.all(Array.from({ length: 20 }, () => slot(async () => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 1)); now--; })));
    assert.equal(most, 3);
  });
});

describe("reading grades", () => {
  test("joins the gradebook with dates, submissions and attempts", async () => {
    const r = await readGrades(runner(fakeMoodle().call), { now: NOW });
    const b = r.books.find((x) => x.courseId === 1)!;
    assert.deepEqual([b.code, b.name, b.term], ["FIS-014A", "Física Aplicada II", "26-03"]);
    const [t1, t2, quiz] = b.items;
    assert.equal(t1.score, 90);
    assert.deepEqual([t2.score, t2.submitted, t2.dueAt], [null, false, at(3) * 1000]);
    assert.deepEqual(quiz.attempts, { allowed: 2, used: 1, method: "highest" });
    assert.equal(b.total.score, 75);
    const a = analyze(resolveCourse(b, {}, DEFAULT_POLICY, NOW));
    assert.equal(a.best, 77.5); // (90 + 100) / 2 in Talleres, 60 in the quiz
    assert.equal(a.retakeGain, 20);
  });

  test("finished terms are read once, then left alone unless asked", async () => {
    const first = await readGrades(runner(fakeMoodle().call), { now: NOW });
    assert.equal(first.books.length, 2);
    const previous = Object.fromEntries(first.books.map((b) => [b.courseId, b]));
    const again = await readGrades(runner(fakeMoodle().call), { now: NOW, previous });
    assert.deepEqual(again.books.map((b) => b.courseId), [1]);
    assert.deepEqual(again.listed, [1, 2]);
    assert.equal((await readGrades(runner(fakeMoodle().call), { now: NOW, previous, full: true })).books.length, 2);
  });

  test("one failing course doesn't cost the others, and isn't reported as empty", async () => {
    const base = fakeMoodle();
    const m = fakeMoodle({ gradereport_user_get_grade_items: (p) => { if (p.courseid === 1) throw new Error("gradereport_user_get_grade_items: error de base de datos"); return base.call("gradereport_user_get_grade_items", p); } });
    const r = await readGrades(runner(m.call, { wait: noWait }), { now: NOW });
    assert.deepEqual(r.books.map((b) => b.courseId), [2]);
    assert.deepEqual(r.failed.map((f) => f.courseId), [1]);
  });

  test("if dates can't be read, the known ones stay and a check that failed isn't a 'no'", async () => {
    const first = await readGrades(runner(fakeMoodle().call), { now: NOW });
    const previous = Object.fromEntries(first.books.map((b) => [b.courseId, b]));
    const down = () => { throw new Error("ETIMEDOUT"); };
    const noDates = await readGrades(runner(fakeMoodle({ mod_assign_get_assignments: down }).call, { wait: noWait }), { now: NOW, previous });
    assert.equal(noDates.partial, true);
    assert.equal(noDates.books[0].items[1].dueAt, at(3) * 1000);
    const noStatus = await readGrades(runner(fakeMoodle({ mod_assign_get_submission_status: down }).call, { wait: noWait }), { now: NOW });
    assert.equal(noStatus.books[0].items[1].submitted, null);
  });

  test("an expired session fails the whole read instead of returning blanks", async () => {
    const expired = () => { throw new Error("gradereport_user_get_grade_items: la sesión de Moodle caducó: vuelve a conectar Moodle"); };
    await assert.rejects(readGrades(runner(fakeMoodle({ gradereport_user_get_grade_items: expired }).call, { wait: noWait }), { now: NOW }), MoodleAuthError);
  });

  test("every assignment comes along, also the ones outside the gradebook", async () => {
    const list = { mod_assign_get_assignments: () => ({ courses: [{ id: 1, assignments: [{ id: 72, cmid: 102, name: "Taller 2", duedate: at(3) }, { id: 90, cmid: 190, name: "Encuesta", duedate: at(3) }, { id: 91, cmid: 191, name: "En papel", nosubmissions: 1 }] }] }) };
    const m = fakeMoodle(list);
    const r = await readGrades(runner(m.call), { now: NOW });
    assert.deepEqual(r.assignments!.map((a) => [a.cmid, a.submission != null]).sort(), [[102, true], [190, true], [191, false]]);
    const down = fakeMoodle({ ...list, mod_assign_get_submission_status: () => { throw new Error("ETIMEDOUT"); } });
    const known = Object.fromEntries(r.assignments!.map((a) => [a.cmid, a]));
    const later = await readGrades(runner(down.call, { wait: noWait }), { now: NOW + 5, known });
    assert.equal(later.assignments!.find((a) => a.cmid === 102)!.submission!.readAt, NOW, "an answer that didn't come leaves the last one");
    const none = await readGrades(runner(fakeMoodle({ mod_assign_get_assignments: () => { throw new Error("ETIMEDOUT"); } }).call, { wait: noWait }), { now: NOW });
    assert.equal(none.assignments, null);
  });

  test("a personal extension and a hand-closed assignment are respected", async () => {
    const late = (status: object) => ({
      mod_assign_get_assignments: () => ({ courses: [{ id: 1, assignments: [{ id: 72, cmid: 102, name: "Taller 2", duedate: at(-4), cutoffdate: at(-2), allowsubmissionsfromdate: 0, nosubmissions: 0 }] }] }),
      mod_assign_get_submission_status: () => ({ lastattempt: { submission: { status: "new" }, ...status } }),
    });
    const state = async (status: object) => {
      const r = await readGrades(runner(fakeMoodle(late(status)).call), { now: NOW });
      return resolveCourse(r.books[0], {}, DEFAULT_POLICY, NOW).roots.flatMap((c) => (c.kind === "category" ? c.children : [])).find((l) => l.id === "102")!;
    };
    assert.equal(((await state({ submissionsenabled: true, extensionduedate: at(4) })) as any).state, "open");
    assert.equal(((await state({ submissionsenabled: false, extensionduedate: 0 })) as any).state, "closed");
  });
});

describe("opinion surveys", () => {
  const feedbacks = [1, 2, 3, 4].map((id) => ({ id, course: 1, coursemodule: 500 + id, name: `Envíanos  tu opinión ${id}` }));
  const open = { isalreadysubmitted: false, isempty: false, cancomplete: true, isopen: true };

  test("lists only what can really be answered now", async () => {
    const m = fakeMoodle({
      mod_feedback_get_feedbacks_by_courses: () => ({ feedbacks }),
      core_completion_get_activities_completion_status: () => ({ statuses: [{ cmid: 501, state: 1 }, { cmid: 502, state: 0 }] }),
      mod_feedback_get_feedback_access_information: ({ feedbackid }) => (feedbackid === 3 ? { ...open, isopen: false } : open),
    });
    const list = await findPendingSurveys(m.call, 5, [{ id: 1, name: "Física" }]);
    assert.deepEqual(list.map((s) => s.id), [2, 4]);
    assert.equal(list[0].name, "Envíanos tu opinión 2");
    assert.ok(m.log.every(isRead), "looking never answers");
  });

  test("reads options and answers like Burden Over did", () => {
    assert.deepEqual(parseOptions("r>>>>>Excelente\r|Muy Bueno\r|Bueno<<<<<1"), { type: "r", options: ["Excelente", "Muy Bueno", "Bueno"] });
    assert.deepEqual(parseOptions("r>>>>>0####Excelente|1####Bueno").options, ["Excelente", "Bueno"]);
    const item = { typ: "multichoice", id: 7, presentation: "r>>>>>A|B|C", required: 1 };
    assert.deepEqual(answerFor(item, 1), [{ name: "multichoice_7", value: "1" }]);
    assert.deepEqual(answerFor(item, 9), [{ name: "multichoice_7", value: "3" }]);
    assert.deepEqual(answerFor({ ...item, presentation: "c>>>>>A|B" }, 2), [{ name: "multichoice_7[0]", value: "2" }]);
    assert.deepEqual(answerFor({ typ: "textarea", id: 8, required: false }, 1), []);
    assert.deepEqual(answerFor({ typ: "textarea", id: 8, required: 1 }, 1), [{ name: "textarea_8", value: "Ninguno" }]);
  });

  test("goes page by page and sends each page exactly once", async () => {
    const sent: any[] = [];
    const m = fakeMoodle({
      mod_feedback_launch_feedback: () => ({ gopage: 0 }),
      mod_feedback_get_page_items: ({ page }) => ({ items: [{ typ: "label", id: 1, hasvalue: 0 }, { typ: "multichoice", id: 10 + page, hasvalue: 1, presentation: "r>>>>>A|B|C" }] }),
      mod_feedback_process_page: (p) => { sent.push(p); return p.page === 0 ? { completed: false, jumpto: 1 } : { completed: true }; },
    });
    await submitSurvey(m.call, { id: 2, courseId: 1, cmid: 502, name: "", courseName: "" }, 2);
    assert.deepEqual(sent.map((s) => [s.page, s.responses]), [[0, [{ name: "multichoice_10", value: "2" }]], [1, [{ name: "multichoice_11", value: "2" }]]]);
  });

  test("a refusal is reported in Moodle's words and never retried", async () => {
    let sent = 0;
    const m = fakeMoodle({
      mod_feedback_launch_feedback: () => ({ gopage: 0 }),
      mod_feedback_get_page_items: () => ({ items: [] }),
      mod_feedback_process_page: () => { sent++; return { completed: false, jumpto: 0, warnings: [{ message: "Falta una respuesta" }] }; },
    });
    await assert.rejects(submitSurvey(m.call, { id: 2, courseId: 1, cmid: 502, name: "", courseName: "" }, 1), /página 1. Falta una respuesta/);
    assert.equal(sent, 1);
  });
});
