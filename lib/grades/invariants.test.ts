// Thousands of made-up gradebooks (seeded, so failures repeat) checked against rules that
// must hold for any of them.

import assert from "node:assert/strict";
import { test } from "node:test";
import { analyze, evaluate, isPending } from "./analyze.ts";
import { timeline } from "./history.ts";
import { DEFAULT_POLICY } from "./policy.ts";
import { flatten, resolveCourse } from "./resolve.ts";
import { applyPreset, emptySim, simulate, solveFor } from "./simulate.ts";
import { book, inDays, NOW, planOf, type FakeCategory, type FakeItem } from "./testkit.ts";

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomCourse(r: () => number, allGraded = false): FakeCategory[] {
  const n = 1 + Math.floor(r() * 5);
  const cuts = Array.from({ length: n }, () => 1 + Math.floor(r() * 8));
  const total = cuts.reduce((a, b) => a + b, 0);
  return cuts.map((c, k) => ({
    name: `Cat ${k}`,
    pct: (c / total) * 100,
    items: Array.from({ length: 1 + Math.floor(r() * 4) }, (): FakeItem => {
      const max = [100, 100, 30, 45, 20][Math.floor(r() * 5)];
      const grade = allGraded || r() < 0.55 ? Math.round(r() * max) : null;
      return { grade, max, due: inDays(Math.floor(r() * 40) - 15), cutoff: r() < 0.3 ? inDays(Math.floor(r() * 40) - 20) : undefined, submitted: r() < 0.2 };
    }),
  }));
}

test("bounds, projection, requirement and verdict agree on 4000 random courses", () => {
  const r = rng(71);
  for (let k = 0; k < 4000; k++) {
    const cats = randomCourse(r);
    const course = resolveCourse(book(cats), planOf(cats), DEFAULT_POLICY, NOW);
    const a = analyze(course);
    const tag = `course ${k}`;
    assert.ok(!course.issues.some((i) => i.blocking), `${tag}: ${JSON.stringify(course.issues)}`);
    const weights = flatten(course.roots).reduce((s, l) => s + (l.weight ?? 0), 0);
    assert.ok(Math.abs(weights - 1) < 1e-6, `${tag}: weights add up to ${weights}`);
    assert.ok(a.worst! <= a.best! + 1e-9 && a.worst! >= -1e-9 && a.best! <= 100 + 1e-9, tag);
    assert.ok(Math.abs(a.earned! + a.remaining! + a.awaiting! + a.lost! - 100) < 1e-6, `${tag}: the four parts make 100`);
    if (a.projection != null) assert.ok(a.projection >= a.worst! - 1e-6 && a.projection <= a.best! + 1e-6, `${tag}: projection outside its bounds`);
    if (a.required != null) assert.ok(Math.abs(evaluate(course, () => a.required!) - 71) < 1e-6, `${tag}: the required average doesn't land on 71`);
    if (a.status === "secured") assert.ok(a.worst! >= 71 - 1e-6, tag);
    if (a.status === "unrecoverable" || a.status === "retake_only") assert.ok(a.best! < 71, tag);
    assert.equal(a.aim.target, a.status === "retake_only" ? 61 : 71, `${tag}: the reválida is only the aim once 71 is gone`);
    if (a.aim.required != null) assert.ok(Math.abs(evaluate(course, () => a.aim.required!) - a.aim.target) < 1e-6, `${tag}: the average for the aim doesn't land on it`);
    if (a.status === "on_track") assert.ok(a.projection! >= 71 - 1e-6, tag);
    for (const o of a.opportunities) if (o.needed != null) {
      const s = solveFor(course, emptySim(), o.item.id, a.aim.target);
      assert.ok(Math.abs(s! - o.needed) < 1e-6, `${tag}: the plan and the simulator disagree`);
    }
  }
});

test("wherever a course stood, its real final was inside the bounds", () => {
  const r = rng(2026);
  for (let k = 0; k < 1500; k++) {
    const done = randomCourse(r, true);
    const course = resolveCourse(book(done, { ended: true }), {}, DEFAULT_POLICY, NOW);
    flatten(course.roots).forEach((l) => (l.item!.gradedAt = inDays(-Math.floor(r() * 50) - 1)));
    const final = analyze(course).final!.value;
    const points = timeline(course);
    for (const p of points) assert.ok(p.worst <= final + 1e-6 && p.best >= final - 1e-6, `course ${k}`);
    // And the same halfway course, as Moodle would have reported it back then.
    const half = done.map((c) => ({ ...c, items: c.items.map((i) => (r() < 0.5 ? { ...i, grade: null, due: inDays(5), cutoff: undefined, submitted: false } : i)) }));
    const then = analyze(resolveCourse(book(half), planOf(half), DEFAULT_POLICY, NOW));
    assert.ok(then.worst! <= final + 1e-6 && then.best! >= final - 1e-6, `halfway ${k}: ${then.worst} – ${final} – ${then.best}`);
  }
});

test("the minimum preset always passes when passing is possible", () => {
  const r = rng(9);
  for (let k = 0; k < 1500; k++) {
    const cats = randomCourse(r);
    const course = resolveCourse(book(cats), planOf(cats), DEFAULT_POLICY, NOW);
    if (!flatten(course.roots).some((l) => isPending(l) && l.weight! > 0)) continue;
    const start = simulate(course, emptySim(), 71);
    const min = applyPreset(course, emptySim(), "minimum", 71)!;
    const final = simulate(course, min, 71).final!;
    if (start.best >= 71) assert.ok(final >= 71 - 1e-6, `course ${k}: ${final}`);
    else assert.ok(final < 71, `course ${k} can't be passed`);
  }
});
