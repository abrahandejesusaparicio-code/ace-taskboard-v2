import assert from "node:assert/strict";
import { test } from "node:test";
import { analyze } from "./analyze.ts";
import { grade } from "./describe.ts";
import { DEFAULT_POLICY } from "./policy.ts";
import { kindOf, recovery } from "./recovery.ts";
import { resolveCourse } from "./resolve.ts";
import { book, inDays, NOW, planOf, type FakeCategory } from "./testkit.ts";
import type { GradeItem } from "./types.ts";

const CATS: FakeCategory[] = [
  { name: "Parciales", pct: 40, items: [{ grade: 60 }] },
  { name: "Examen final", pct: 30, items: [{ name: "Examen final", due: inDays(30) }] },
  { name: "Talleres", pct: 30, items: [{ grade: 60 }, { name: "Taller 2", due: inDays(3) }] },
];
const course = () => analyze(resolveCourse(book(CATS), planOf(CATS), DEFAULT_POLICY, NOW));

test("every opportunity is a step, and together they are what is left to win", () => {
  const a = course();
  const r = recovery(a, {}, NOW);
  assert.deepEqual(r.steps.map((s) => s.item.name).sort(), ["Examen final", "Taller 2"]);
  assert.ok(Math.abs(r.points! - a.remaining!) < 1e-9);
  assert.equal(r.kinds.reduce((n, k) => n + k.count, 0), 2);
  assert.equal(r.kinds.find((k) => k.kind === "exam")!.points, 30);
});

test("what is due this week comes before a bigger exam next month", () => {
  assert.equal(recovery(course(), {}, NOW).steps[0].item.name, "Taller 2");
});

test("points per hour only compares things that have hours", () => {
  const a = course();
  const [exam, taller] = ["Examen final", "Taller 2"].map((n) => a.opportunities.find((o) => o.item.name === n)!.item.id);
  assert.ok(recovery(a, { [exam]: 10 }, NOW).steps.every((s) => !s.bestReturn));
  const both = recovery(a, { [exam]: 10, [taller]: 3 }, NOW).steps;
  assert.equal(both.find((s) => s.bestReturn)!.item.name, "Taller 2"); // 5 points an hour against 3
  assert.equal(recovery(a, { [exam]: 0, [taller]: -1 }, NOW).steps.filter((s) => s.hours != null).length, 0);
});

test("kinds follow Moodle first, then the name", () => {
  const of = (name: string, module: string) => kindOf({ name, item: { module } as GradeItem });
  assert.deepEqual(
    [of("Quiz 2", "quiz"), of("Primer Parcial", "manual"), of("Parcial 1", "quiz"), of("Reporte 4", "assign"), of("Quiz corto", "manual"), of("Asistencia", "attendance"), of("Bono", "manual")],
    ["quiz", "exam", "exam", "assignment", "quiz", "attendance", "other"],
  );
  // Activities that are still to come are named after their category, in plural.
  assert.deepEqual(["Talleres #4", "Parciales #3", "Quices #3", "Foros #2"].map((name) => kindOf({ name, item: null })), ["assignment", "exam", "quiz", "other"]);
});

test("a miss never reads as a hit, at any number of decimals", () => {
  assert.deepEqual([grade(70.96, 1, 71), grade(70.996, 2, 71), grade(70.94, 1, 71)], ["70.9", "70.99", "70.9"]);
  assert.deepEqual([grade(71, 1, 71), grade(70.99999, 1, 71), grade(71.04, 1, 71)], ["71", "71", "71"]); // Moodle's thirds and sevenths
  assert.deepEqual([grade(85.35, 1), grade(85.36, 1, 71), grade(70.96, 1)], ["85.3", "85.4", "71"]);
});
