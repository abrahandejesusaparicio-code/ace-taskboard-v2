import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { analyze } from "../grades/analyze.ts";
import { resolveCourse } from "../grades/resolve.ts";
import type { Task } from "../types.ts";
import { demoData } from "./demo.ts";
import { linker } from "./link.ts";
import { boardKey } from "./link.ts";
import { describeTask, isAt, isSettled, openWork, STAGES, workOf, type Stage } from "./work.ts";

const NOW = Date.parse("2026-11-01T12:00:00-05:00");
const DAY = 86_400_000;
const data = demoData(NOW);
const setup = (now: number) => {
  const books = Object.values(data.books);
  const courses = books.map((b) => ({ id: b.courseId, a: analyze(resolveCourse(b, data.overrides[b.courseId], data.policy, now)) }));
  return { courses, byId: new Map(courses.map((c) => [c.id, c])), link: linker(books, [], []) };
};
const day = (at: number) => new Date(at).toISOString().slice(0, 10);
const task = (over: Partial<Task>): Task => ({ id: "t", title: "Tarea", priority: "high", completed: false, position: 0, subject_id: null, due_date: null, due_time: null, source: "manual", status_note: null, external_id: null, created_at: "", updated_at: "", ...over }) as Task;

describe("open work", () => {
  const graded = data.books[9001].items.find((i) => i.score != null)!;
  const past = Object.values(data.books).find((b) => b.courseId === 8001)!;

  test("what Moodle already graded is not something to do", () => {
    const { courses, link } = setup(NOW);
    const t = task({ title: graded.name, external_id: `moodle:${data.books[9001].code}:x`, subject_id: null, due_date: day(NOW - 5 * DAY) });
    const same = task({ ...t, external_id: null, id: "u" });
    const linked = { ...t, external_id: `moodle:${data.books[9001].code}:${graded.name.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9#]+/g, " ").trim()}` };
    const list = openWork([linked, same], link, courses, NOW);
    assert.ok(!list.some((w) => w.task?.id === "t"));
    assert.ok(list.some((w) => w.task?.id === "u"), "a task Moodle doesn't know stays");
  });

  test("work of a course that ended is settled, except what is still to come or typed by hand", () => {
    const { courses, byId, link } = setup(NOW);
    const id = `moodle:${past.code}:trabajo final`;
    const late = task({ title: "Trabajo final", external_id: id, due_date: day(NOW - 40 * DAY) });
    const retake = task({ ...late, id: "r", due_date: day(NOW + 5 * DAY) });
    const w = describeTask(late, link(late), byId, NOW);
    assert.deepEqual([w.course?.id, w.over, isSettled(w)], [8001, true, true]);
    assert.equal(isSettled(describeTask(retake, link(retake), byId, NOW)), false);
    assert.equal(isSettled(describeTask(task({ title: "Devolver el libro" }), { courseId: 8001, itemId: null, cmid: null }, byId, NOW)), false);
    assert.deepEqual(openWork([late, retake], link, courses, NOW).filter((x) => x.task).map((x) => x.task!.id), ["r"]);
  });

  test("a finished course offers nothing by itself", () => {
    const { courses, link } = setup(NOW);
    assert.ok(openWork([], link, courses, NOW).every((w) => w.course!.id >= 9000));
    const later = NOW + 400 * DAY;
    assert.deepEqual(openWork([], setup(later).link, setup(later).courses, later), []);
  });
});

describe("assignments", () => {
  const { assignments } = data;
  const all = Object.values(assignments);
  const named = (courseId: number, title: string) => all.find((a) => a.courseId === courseId && a.title === title)!;
  const { courses, byId } = setup(NOW);
  const link = linker(Object.values(data.books), [], [], all);
  const draft = named(9003, "Proyecto: Encuesta estudiantil");
  const onBoard = task({ id: "p", title: "Mi proyecto", external_id: boardKey(data.books[9003], { cmid: draft.cmid, title: draft.title }, all), due_date: day(NOW + 24 * DAY) });
  const of = (a: typeof draft, tasks: Task[] = [], known = assignments) => workOf(a, tasks, link, byId, NOW, known);

  test("one is found on the board, in the gradebook or, if it has no grade, by itself", () => {
    assert.deepEqual([of(draft, [onBoard]).task?.id, of(draft, [onBoard]).title], ["p", "Mi proyecto"]);
    assert.deepEqual([of(draft).task, of(draft).item?.name], [null, draft.title]);
    const loose = { ...draft, cmid: 777, title: "Sin nota" };
    const w = of(loose, [onBoard], { ...assignments, 777: loose });
    assert.deepEqual([w.task, w.item, w.title, w.course?.id, w.points], [null, null, "Sin nota", 9003, null]);
  });

  test("the ones without a grade also appear as work, once, while they can be done", () => {
    const loose = (over: object) => ({ ...draft, cmid: 777, title: "Sin nota", ...over });
    const listed = (a: typeof draft, tasks: Task[] = []) => openWork(tasks, linker(Object.values(data.books), [], [], [...all, a]), courses, NOW, { ...assignments, [a.cmid]: a }).filter((w) => w.cmid === a.cmid).length;
    assert.equal(listed(loose({})), 1);
    assert.equal(listed(loose({}), [task({ id: "s", title: "Sin nota", external_id: `moodle:${data.books[9003].code}:sin nota` })]), 1, "already a task: not twice");
    assert.equal(listed(loose({ submission: { ...draft.submission!, status: "submitted" } })), 0);
    assert.equal(listed(loose({ courseId: 8001 })), 0, "its course is over");
    assert.equal(openWork([], link, courses, NOW, assignments).filter((w) => w.cmid === draft.cmid).length, 1, "graded ones come from the gradebook only");
  });

  test("looking by status", () => {
    const stages = (w: ReturnType<typeof of>) => STAGES.filter((x: Stage) => isAt(x, w));
    assert.deepEqual(stages(of(draft)), ["todo", "action", "draft"]);
    assert.deepEqual(stages(of(named(9002, "Reporte 3: Interferencia"))), ["submitted"]);
    assert.deepEqual(stages(of(named(9004, "Práctica 4: Archivos"))), ["graded"]);
    assert.deepEqual(stages(of(named(9001, "Taller 3: Integración por partes"))), ["todo"]);
    const late = { ...named(9001, "Taller 3: Integración por partes"), dueAt: NOW - DAY };
    assert.deepEqual(stages(of(late, [], { ...assignments, [late.cmid]: late })), ["todo", "action"]);
    assert.deepEqual(stages(describeTask(task({ title: "Comprar hojas" }), null, byId, NOW, assignments)), [], "personal tasks have no status in Moodle");
  });
});
