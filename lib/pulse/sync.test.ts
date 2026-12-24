import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { MemoryStore } from "../ace-ops/store.ts";
import { analyze } from "../grades/analyze.ts";
import { resolveCourse } from "../grades/resolve.ts";
import type { Caller } from "../sorter/moodleSource.ts";
import { demoData, demoRun, demoTables } from "./demo.ts";
import { linker, subjectFor } from "./link.ts";
import { emptyData, type PulseData } from "./storage.ts";
import { applySync, autoSyncDue, runSync, type Outcome } from "./sync.ts";

const NOW = Date.parse("2026-11-01T12:00:00-05:00");
const HOUR = 3_600_000;
const grades = (o: Outcome) => (o.grades.ok ? o.grades.value : assert.fail("grades failed"));
const statusOf = (d: PulseData, id: number, at = NOW) => analyze(resolveCourse(d.books[id], d.overrides[id], d.policy, at)).status;

/** A Moodle with one running course; `broken` functions fail. */
function moodle(broken: Record<string, string> = {}, score: number | null = 80) {
  const asked: string[] = [];
  const day = Math.floor(NOW / 1000) + 86_400;
  const send = (async (fn: string, params: Record<string, unknown> = {}) => {
    asked.push(`${fn} ${JSON.stringify(params)}`);
    if (broken[fn]) throw new Error(broken[fn]);
    switch (fn) {
      case "core_webservice_get_site_info": return { userid: 7 };
      case "core_enrol_get_users_courses": return [{ id: 50, fullname: "UDH-B1-001-FIS-014A-26-03-G1 - Física Aplicada II", shortname: "x", startdate: day - 60 * 86_400, enddate: day + 40 * 86_400 }];
      case "core_calendar_get_action_events_by_timesort":
        return { events: [{ id: 1, modulename: "assign", activityname: "Taller 1", name: "Taller 1", timesort: day, url: "https://moodle.ulatina.edu.pa/mod/assign/view.php?id=900", action: { actionable: true }, course: { fullname: "UDH-B1-001-FIS-014A-26-03-G1 - Física Aplicada II" } }] };
      case "mod_assign_get_assignments": return { courses: [{ id: 50, assignments: [{ id: 5, cmid: 900, name: "Taller 1", duedate: day }] }] };
      case "mod_quiz_get_quizzes_by_courses": return { quizzes: [] };
      case "mod_assign_get_submission_status": return { lastattempt: { submission: { status: "new" } } };
      case "gradereport_user_get_grade_items":
        return { usergrades: [{ gradeitems: [
          { id: 1, itemname: "Taller 1", itemtype: "mod", itemmodule: "assign", iteminstance: 5, cmid: 900, categoryid: 10, graderaw: null, grademin: 0, grademax: 100, weightraw: 0, status: "novalue" },
          { id: 2, itemname: "Parcial", itemtype: "manual", itemmodule: null, categoryid: 10, graderaw: score, grademin: 0, grademax: 100, weightraw: score == null ? 0 : 1, gradedategraded: day - 90_000 },
          { id: 3, itemname: null, itemtype: "course", iteminstance: 10, graderaw: score, grademin: 0, grademax: 100 },
        ] }] };
      case "mod_feedback_get_feedbacks_by_courses": return { feedbacks: [{ id: 3, course: 50, coursemodule: 33, name: "Envíanos tu opinión" }] };
      case "core_completion_get_activities_completion_status": return { statuses: [] };
      case "mod_feedback_get_feedback_access_information": return { isempty: false, isopen: true, cancomplete: true, isalreadysubmitted: false };
    }
    throw new Error(`unexpected ${fn}`);
  }) as Caller;
  return { send, asked };
}

const run = async (data: PulseData, m = moodle(), store = new MemoryStore(null), now = NOW) => ({ out: await runSync({ send: m.send, store, data, now }), store, m });

describe("one sync for everything", () => {
  test("fills the board, the gradebook and the surveys, asking for each thing once", async () => {
    const { out, store, m } = await run(emptyData());
    const { data, news } = applySync(emptyData(), out);
    assert.equal((await store.all("tasks"))[0].external_id, "moodle:FIS-014A:taller 1");
    assert.equal(data.books[50].items.length, 2);
    assert.equal(data.surveys.length, 1);
    assert.deepEqual([data.sync.tasks.state, data.sync.grades.state, data.sync.surveys.state], ["ok", "ok", "ok"]);
    assert.equal(new Set(m.asked).size, m.asked.length, "no request was repeated");
    assert.deepEqual(news, [], "the first read is not news");
    assert.equal(data.readUntil, NOW);
  });

  test("the board's task finds its own grade item", async () => {
    const { out, store } = await run(emptyData());
    const { data } = applySync(emptyData(), out);
    const link = linker(Object.values(data.books), [], []);
    assert.deepEqual(link((await store.all("tasks"))[0] as never), { courseId: 50, itemId: "1" });
  });

  test("a second run brings only what changed, and knows when it was first seen", async () => {
    const first = applySync(emptyData(), (await run(emptyData(), moodle({}, null))).out).data;
    const later = NOW + HOUR;
    const { data, news } = applySync(first, (await run(first, moodle({}, 80), undefined, later)).out);
    assert.deepEqual(news.filter((n) => n.itemId).map((n) => [n.kind, n.itemName, n.to]), [["graded", "Parcial", 80]]);
    assert.deepEqual(news.filter((n) => !n.itemId).map((n) => n.kind), ["status_changed"], "and what it means for the course");
    assert.equal(data.seenAt["2"], later);
    assert.deepEqual(data.changes, news);
    const again = applySync(data, (await run(data, moodle({}, 80), undefined, later + HOUR)).out);
    assert.deepEqual(again.news, []);
    assert.equal(again.data.seenAt["2"], later);
  });

  test("one part failing leaves the others alone, and keeps what was known", async () => {
    const first = applySync(emptyData(), (await run(emptyData())).out).data;
    const broken = moodle({ gradereport_user_get_grade_items: "gradereport_user_get_grade_items: No permitido", mod_feedback_get_feedbacks_by_courses: "mod_feedback_get_feedbacks_by_courses: caído" });
    const { data } = applySync(first, (await run(first, broken, undefined, NOW + HOUR)).out);
    assert.equal(data.sync.tasks.state, "ok");
    assert.equal(data.sync.grades.state, "error");
    assert.equal(data.sync.grades.at, NOW, "still says when it last worked");
    assert.equal(data.sync.grades.tried, NOW + HOUR);
    assert.deepEqual(data.books, first.books);
    assert.deepEqual(data.surveys, first.surveys);
  });

  test("an expired session is told apart from Moodle being down", async () => {
    const expired = applySync(emptyData(), (await run(emptyData(), moodle({ core_webservice_get_site_info: "core_webservice_get_site_info: la sesión de Moodle caducó: vuelve a conectar Moodle" }))).out).data;
    assert.ok(expired.sync.grades.auth);
    const down = applySync(emptyData(), { at: NOW, tasks: null, grades: { ok: false, error: "No se pudo conectar", auth: false }, surveys: { ok: false, error: "x", auth: false } }).data;
    assert.equal(down.sync.grades.auth, false);
    assert.equal(down.sync.grades.state, "error");
    assert.equal(down.sync.tasks.state, "never");
  });

  test("a course Moodle stops listing stays, marked as gone", async () => {
    const known = applySync(emptyData(), (await run(emptyData())).out).data;
    const { out } = await run(known, undefined, undefined, NOW + HOUR);
    grades(out).listed.length = 0;
    grades(out).books.length = 0;
    const { data } = applySync(known, out);
    assert.deepEqual([data.gone, Object.keys(data.books)], [[50], ["50"]]);
  });

  test("a plan edited while the run was on is not overwritten", async () => {
    const first = applySync(emptyData(), (await run(emptyData())).out).data;
    const { out } = await run(first, undefined, undefined, NOW + HOUR);
    const edited = { ...first, overrides: { 50: { official: 90 } }, effort: { "1": 2 } };
    const { data } = applySync(edited, out);
    assert.deepEqual([data.overrides, data.effort], [edited.overrides, edited.effort]);
  });
});

describe("the demo sync", () => {
  test("goes through the same door and brings one grade each time, then nothing", () => {
    let data = demoData(NOW);
    const seen: string[] = [];
    for (let k = 1; k <= 5; k++) {
      const r = applySync(data, demoRun(data, NOW + k * HOUR));
      data = r.data;
      seen.push(r.news.filter((n) => n.kind === "graded").map((n) => n.itemName).join());
    }
    assert.deepEqual(seen, ["Reporte 3: Interferencia", "Foro 3: Probabilidad", "Quiz 3: Áreas entre curvas", "", ""]);
    assert.equal(data.gone.length, 0);
  });

  test("its first grade changes what the student can hope for", () => {
    const before = demoData(NOW);
    const { data, news } = applySync(before, demoRun(before, NOW + HOUR));
    assert.notEqual(statusOf(before, 9002), statusOf(data, 9002, NOW + HOUR));
    assert.ok(news.some((n) => n.kind === "status_changed" && n.courseId === 9002));
  });
});

describe("linking", () => {
  const data = demoData(NOW);
  const tables = demoTables(NOW);
  const subjects = tables.subjects as { id: string; name: string }[];

  test("a task typed by hand is recognized by its subject and title", () => {
    const link = linker(Object.values(data.books), subjects, []);
    assert.equal(link({ title: "taller 3 integracion por partes", subject_id: "s9001" })?.courseId, 9001);
    assert.deepEqual(link({ title: "Taller 3: Integración por partes", subject_id: "s9002" }), { courseId: 9002, itemId: null }, "the course is known, the activity isn't guessed");
    assert.equal(link({ title: "Taller 3: Integración por partes", subject_id: null }), null);
  });

  test("the schedule's code connects names that don't match", () => {
    const book = { name: "FÍSICA APLICADA II", code: "FIS-014A" };
    const mine = [{ id: "a", name: "Física 2" }];
    assert.equal(subjectFor(book, mine, []), null);
    assert.equal(subjectFor(book, mine, [{ code: "FIS-014A", name: "Fisica 2" }])?.id, "a");
  });

  test("a course taken again points at the latest attempt", () => {
    const old = data.books[9001];
    const again = { ...old, courseId: 9999, startsAt: old.startsAt! + 1e10 };
    const task = { title: "x", subject_id: null, external_id: "moodle:MAT-012A:parcial 1" };
    assert.equal(linker([again, old], subjects, [])(task)?.courseId, 9999);
  });

  test("two activities with the same name are left alone rather than guessed", () => {
    const b = structuredClone(data.books[9001]);
    b.items[1].name = b.items[0].name;
    assert.equal(linker([b], subjects, [])({ title: b.items[0].name, subject_id: "s9001" })?.itemId, null);
  });

  test("a Moodle task keeps its course when no grade has its title", () => {
    const link = linker(Object.values(data.books), subjects, []);
    const code = data.books[9001].code;
    assert.deepEqual(link({ title: "Otra cosa", subject_id: null, external_id: `moodle:${code}:otra cosa` }), { courseId: 9001, itemId: null });
    assert.equal(link({ title: "Laboratorio 1", subject_id: null, external_id: "moodle:?:laboratorio 1" }), null);
  });
});

describe("syncing by itself", () => {
  const due = (ago: number, failures = 0, auth = false) => autoSyncDue({ tried: NOW - ago, failures, auth, now: NOW });
  test("every half hour, and never with an expired session", () => {
    assert.deepEqual([due(29 * 60_000), due(31 * 60_000), due(9e9, 0, true)], [false, true, false]);
    assert.ok(autoSyncDue({ tried: null, failures: 0, auth: false, now: NOW }));
  });
  test("backs off after each failure, up to four hours", () => {
    assert.deepEqual([due(3 * 60_000, 1), due(3 * 60_000, 2), due(9 * 60_000, 3), due(3.9 * HOUR, 30), due(4.1 * HOUR, 30)], [true, false, true, false, true]);
  });
});
