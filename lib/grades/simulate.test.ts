import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { analyze } from "./analyze.ts";
import { termAverage } from "./average.ts";
import { headline, needed, possible } from "./describe.ts";
import { diffBooks, diffCourse, timeline } from "./history.ts";
import { DEFAULT_POLICY } from "./policy.ts";
import { prioritize } from "./priority.ts";
import { flatten, resolveCourse } from "./resolve.ts";
import { applyPreset, canSimulate, emptySim, simulate, solveFor, withEqualWeights } from "./simulate.ts";
import { book, inDays, NOW, planOf, type FakeCategory } from "./testkit.ts";
import type { CourseOverrides } from "./types.ts";

const close = (a: number | null, b: number, msg?: string) => assert.ok(a != null && Math.abs(a - b) < 1e-6, `${msg ?? ""} expected ${b}, got ${a}`);
const solved = (cats: FakeCategory[], ov: CourseOverrides = planOf(cats), opts: Parameters<typeof book>[1] = {}) => resolveCourse(book(cats, opts), ov, DEFAULT_POLICY, NOW);

const CATS: FakeCategory[] = [
  { name: "Parciales", pct: 60, items: [{ grade: 70 }, { grade: 70 }] },
  { name: "Examen final", pct: 25, items: [{ due: inDays(20) }] },
  { name: "Proyecto", pct: 15, items: [{ due: inDays(10) }] },
];
const ids = (c: ReturnType<typeof solved>) => flatten(c.roots).map((l) => l.id);

describe("simulator", () => {
  test("untouched, it is the projection", () => {
    const c = solved(CATS);
    const r = simulate(c, emptySim(), 71);
    close(r.final, 70);
    close(r.final, analyze(c).projection!);
    close(r.required, 72.5);
    assert.deepEqual(r.adjustable.map((i) => r.valueOf(i).origin), ["expected", "expected"]);
  });

  test("setting one score moves the final and what the rest needs", () => {
    const c = solved(CATS);
    const [, , exam] = ids(c);
    const r = simulate(c, { ...emptySim(), scores: { [exam]: 80 } }, 71);
    close(r.required, 60);
    close(r.worst, 62);
    close(r.best, 77);
    close(r.final, 42 + 20 + 10.5);
  });

  test("solve for one item, and say so when it can't be done", () => {
    const c = solved(CATS);
    const [, , exam, project] = ids(c);
    close(solveFor(c, { ...emptySim(), scores: { [exam]: 80 } }, project, 71), 60);
    close(solveFor(c, { ...emptySim(), scores: { [exam]: 40 } }, project, 71), (71 - 52) / 0.15);
  });

  test("presets respect locked values and really reach the goal", () => {
    const c = solved(CATS);
    const [, , exam, project] = ids(c);
    const sim = { ...emptySim(), scores: { [exam]: 90 }, locked: [exam] };
    const min = applyPreset(c, sim, "minimum", 71)!;
    assert.equal(min.scores[exam], 90);
    assert.equal(min.scores[project], 43.4); // (71 − 42 − 22.5) / 0.15 = 43.33…
    assert.ok(simulate(c, min, 71).final! >= 71);
    close(simulate(c, applyPreset(c, emptySim(), "perfect", 71)!, 71).final, 82);
    close(simulate(c, applyPreset(c, emptySim(), "zero", 71)!, 71).final, 42);
  });

  test("replaying a past grade never changes the real one", () => {
    const c = solved([{ name: "A", pct: 100, items: [{ grade: 0 }, { grade: 90 }] }], {}, { ended: true });
    const [zero] = ids(c);
    const before = JSON.stringify(c.book);
    const r = simulate(c, { ...emptySim(), reopened: [zero], scores: { [zero]: 80 } }, 71);
    close(r.final, 85);
    assert.equal(JSON.stringify(c.book), before);
    close(analyze(c).final!.value, 45);
    close(solveFor(c, { ...emptySim(), reopened: [zero] }, zero, 71), 52);
  });

  test("work waiting for a grade is a hypothesis, not a zero", () => {
    const c = solved([{ name: "A", pct: 50, items: [{ grade: 80 }] }, { name: "B", pct: 50, items: [{ submitted: true, due: inDays(-1) }] }]);
    const r = simulate(c, emptySim(), 71);
    assert.equal(r.adjustable.length, 1);
    close(r.final, 80);
  });

  test("no grades: no invented projection", () => {
    const r = simulate(solved([{ name: "A", pct: 100, items: [{}] }]), emptySim(), 71);
    assert.equal(r.final, null);
    close(r.required, 71);
  });

  test("unknown weights can be explored only under a stated equal split", () => {
    const cats: FakeCategory[] = [{ name: "A", pct: 80, items: [{ grade: 100 }] }, { name: "B", pct: 20, items: [{ grade: 50 }] }];
    const b = book(cats, { hidden: true });
    assert.equal(canSimulate(resolveCourse(b, {}, DEFAULT_POLICY, NOW)), false);
    const c = withEqualWeights(b, {}, DEFAULT_POLICY, NOW);
    assert.equal(canSimulate(c), true);
    close(simulate(c, emptySim(), 71).final, 75);
  });
});

describe("history", () => {
  const grown = (first: number | null, second: number | null): FakeCategory[] => [
    { name: "A", pct: 60, items: [{ name: "Parcial 1", grade: first }, { name: "Parcial 2", grade: second }] },
    { name: "B", pct: 40, items: [{ name: "Final", grade: 80 }] },
  ];

  test("new, changed and removed grades are told apart", () => {
    const kinds = (a: FakeCategory[], b: FakeCategory[]) => diffBooks(book(a), book(b), NOW).filter((c) => c.kind !== "weights_changed").map((c) => c.kind);
    assert.deepEqual(kinds(grown(null, null), grown(70, null)), ["graded"]);
    assert.deepEqual(kinds(grown(70, null), grown(85, null)), ["regraded"]);
    assert.deepEqual(kinds(grown(70, null), grown(null, null)), ["ungraded"]);
    assert.deepEqual(kinds(grown(70, 80), grown(70, 80)), []);
    assert.deepEqual(kinds(grown(70, null), grown(0, null)), ["regraded"], "a zero is a grade");
  });

  test("a change carries its points, and says when the verdict moves", () => {
    const a = grown(60, null);
    const b = grown(60, 100);
    const d = diffCourse(book(a), book(b), { ...planOf(b), weights: planOf(b).weights }, DEFAULT_POLICY, NOW);
    close(d.changes.find((c) => c.kind === "graded")!.points!, 30);
    assert.deepEqual(d.status, { from: "recoverable", to: "secured" });
    assert.equal(d.changes.at(-1)!.kind, "status_changed");
  });

  test("the cone starts wide open and closes on the final grade", () => {
    const c = solved(CATS.map((x) => ({ ...x, items: x.items.map((i, k) => ({ ...i, grade: 70 + k })) })), {}, { ended: true });
    const leaves = flatten(c.roots);
    leaves.forEach((l, i) => (l.item!.gradedAt = inDays(-50 + i * 10)));
    const t = timeline(c);
    assert.deepEqual([t[0].worst, t[0].best], [0, 100]);
    for (let i = 1; i < t.length; i++) {
      assert.ok(t[i].worst >= t[i - 1].worst - 1e-9 && t[i].best <= t[i - 1].best + 1e-9);
    }
    close(t.at(-1)!.worst, analyze(c).final!.value);
    close(t.at(-1)!.best, analyze(c).final!.value);
  });

  test("a grade seen earlier than Moodle's last edit keeps its real place", () => {
    const c = solved([{ name: "A", pct: 100, items: [{ grade: 70 }, { grade: 80 }] }], {}, { ended: true });
    const [a, b] = flatten(c.roots);
    assert.equal(timeline(c).length, 2, "both saved the same day");
    const t = timeline(c, { [a.id]: inDays(-40) });
    assert.deepEqual(t.slice(1).map((p) => p.items.map((i) => i.id)), [[a.id], [b.id]]);
  });
});

describe("priority", () => {
  test("points, closeness and risk all push up, and it says which one", () => {
    const at = (days: number, points: number | null, status: Parameters<typeof prioritize>[0]["status"] = "on_track") => prioritize({ dueAt: inDays(days), points, status }, NOW);
    assert.ok(at(2, 20).score > at(2, 5).score);
    assert.ok(at(1, 10).score > at(9, 10).score);
    assert.ok(at(5, 7.5).score > at(33, 30).score, "this week's report before next month's exam");
    assert.ok(at(5, 10, "critical").score > at(5, 10, "secured").score);
    assert.equal(at(-1, 10).because, "overdue");
    assert.equal(at(1, 3).because, "due");
    assert.equal(at(12, 25).because, "points");
    assert.equal(at(12, 5, "critical").because, "risk");
  });

  test("unknown weight: ranked by date, without inventing points", () => {
    const soon = prioritize({ dueAt: inDays(1), points: null, status: null }, NOW);
    assert.ok(soon.score > prioritize({ dueAt: inDays(20), points: 5, status: "on_track" }, NOW).score);
    assert.ok(soon.score < prioritize({ dueAt: inDays(2), points: 25, status: "on_track" }, NOW).score);
  });
});

describe("term average", () => {
  const course = (g: number | null, credits?: number) => analyze(solved([{ name: "A", pct: 100, items: [{ grade: g }] }], credits ? { credits } : {}, { ended: true }));
  test("simple unless every counted course has credits", () => {
    const simple = termAverage([course(90), course(70, 4)]);
    assert.equal(simple.method, "simple");
    close(simple.value, 80);
    const weighted = termAverage([course(90, 1), course(70, 3)]);
    assert.equal(weighted.method, "credits");
    close(weighted.value, 75);
  });
  test("courses without a grade are left out and counted as missing, not as zeros", () => {
    const a = termAverage([course(90), course(null)]);
    close(a.value, 90);
    assert.equal(a.missing, 1);
    assert.equal(termAverage([]).value, null);
  });
});

describe("wording", () => {
  test("rounding never flatters", () => {
    assert.equal(needed(72.43), "72.5");
    assert.equal(needed(72.5), "72.5");
    assert.equal(possible(70.96), "70.9");
    assert.equal(possible(82), "82");
  });
  test("the headline is the plan's own example", () => {
    assert.equal(headline(analyze(solved(CATS)), "es"), "Necesitas 72.5 de promedio en lo que falta para llegar a 71.");
    assert.equal(headline(analyze(solved(CATS)), "en"), "You need an average of 72.5 on what's left to reach 71.");
  });
});
