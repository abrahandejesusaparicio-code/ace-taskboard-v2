import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { analyze } from "../grades/analyze.ts";
import { resolveCourse } from "../grades/resolve.ts";
import type { Task } from "../types.ts";
import { demoData } from "./demo.ts";
import { linker } from "./link.ts";
import { describeTask, isSettled, openWork } from "./work.ts";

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
