import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { analyze, evaluate } from "./analyze.ts";
import { courseName, normalizeScore, toGradebook } from "./moodle.ts";
import { applyRounding, DEFAULT_POLICY, reaches } from "./policy.ts";
import { flatten, resolveCourse, weightOptions } from "./resolve.ts";
import { compareTerms, termFrom, termLabel, termWeek } from "./term.ts";
import { book, inDays, NOW, planOf, weightsOf, type FakeCategory } from "./testkit.ts";
import type { CourseOverrides, GradePolicy } from "./types.ts";

const run = (cats: FakeCategory[], ov: CourseOverrides = planOf(cats), opts: Parameters<typeof book>[1] = {}, policy: Partial<GradePolicy> = {}, goal?: number) =>
  analyze(resolveCourse(book(cats, opts), ov, { ...DEFAULT_POLICY, ...policy }, NOW), goal);
const close = (a: number | null, b: number, msg?: string) => assert.ok(a != null && Math.abs(a - b) < 1e-6, `${msg ?? ""} expected ${b}, got ${a}`);
const codes = (xs: { code: string }[]) => xs.map((x) => x.code);

// 60 % concluded at 70 → 42 points in; a 25 % exam and a 15 % project to come.
const EXAMPLE: FakeCategory[] = [
  { name: "Parciales", pct: 60, items: [{ grade: 70 }, { grade: 70 }] },
  { name: "Examen final", pct: 25, items: [{ due: inDays(20) }] },
  { name: "Proyecto", pct: 15, items: [{ due: inDays(10) }] },
];

describe("the plan's worked example", () => {
  test("42 points in, 40 % left: at most 82, and 72.5 on average to pass", () => {
    const a = run(EXAMPLE);
    close(a.earned, 42);
    close(a.remaining, 40);
    close(a.best, 82);
    close(a.worst, 42);
    close(a.required, 72.5);
    assert.equal(a.confidence, "exact");
  });

  test("an 80 on the exam leaves the project needing 60, which lands on exactly 71", () => {
    const c = resolveCourse(book(EXAMPLE), planOf(EXAMPLE), DEFAULT_POLICY, NOW);
    const [exam, project] = flatten(c.roots).filter((l) => l.score == null);
    const final = evaluate(c, (i) => (i.id === exam.id ? 80 : i.id === project.id ? 60 : NaN));
    close(final, 71);
    assert.ok(reaches(final, 71));
  });
});

describe("the 71 line", () => {
  const done = (g: number): FakeCategory[] => [{ name: "Todo", pct: 100, items: [{ grade: g }] }];

  test("71 exactly passes, 70.99 doesn't", () => {
    assert.equal(run(done(71), {}, { ended: true }).status, "secured");
    assert.equal(run(done(70.99), {}, { ended: true }).status, "retake_only");
  });

  test("binary noise doesn't fail a 71", () => {
    // Seven equal activities with a 71 each add up to 70.99999999999999.
    const sevenths = Array.from({ length: 7 }, () => 71 / 7).reduce((a, b) => a + b, 0);
    assert.ok(sevenths < 71);
    assert.ok(reaches(sevenths, 71));
    assert.equal(run([{ name: "Quices", pct: 100, items: Array.from({ length: 7 }, () => ({ grade: 71 })) }]).status, "secured");
  });

  test("a 71 that Moodle stored as 70.99999 passes; 70.999 is really below", () => {
    assert.ok(reaches(70.99999, 71));
    assert.ok(!reaches(70.999, 71));
    assert.equal(run([{ name: "A", pct: 100, items: [{ grade: 71 }] }], {}, { ended: true, totalPct: 70.99999 }).status, "secured");
  });

  test("without a confirmed rounding rule, 70.6 is flagged and not passed", () => {
    const a = run(done(70.6), {}, { ended: true });
    assert.equal(a.status, "retake_only");
    assert.equal(a.borderline, true);
    assert.equal(run(done(70.4), {}, { ended: true }).borderline, false);
    assert.equal(run(done(70.6), {}, { ended: true }, { rounding: "integer" }).status, "secured");
  });

  test("the reválida band starts at 61 and can be turned off", () => {
    assert.equal(run(done(61), {}, { ended: true }).status, "retake_only");
    assert.equal(run(done(60.99), {}, { ended: true }).status, "unrecoverable");
    assert.equal(run(done(65), {}, { ended: true }, { retakeOffered: false }).status, "unrecoverable");
  });

  test("rounding lowers what is needed", () => {
    close(run(EXAMPLE, planOf(EXAMPLE), {}, { rounding: "integer" }).required, 71.25);
    assert.equal(applyRounding(70.5, "integer"), 71);
    assert.equal(applyRounding(70.49, "integer"), 70);
  });
});

describe("weights", () => {
  test("Moodle's halfway weights are proportions, not course weights", () => {
    const a = run(EXAMPLE, {});
    assert.equal(a.status, "insufficient");
    assert.ok(codes(a.issues).includes("weights_missing"));
    assert.equal(a.best, null);
    assert.equal(a.required, null);
    close(a.current, 70, "the average so far is still known");
    close(a.projection, 70, "and so is where it leads");
  });

  const HALF: FakeCategory[] = [
    { name: "Talleres", pct: 20, items: [{ grade: 90 }] },
    { name: "Parciales", pct: 30, items: [{ grade: 60 }] },
    { name: "Final", pct: 50, items: [{}] },
  ];

  test("typing the one pending weight fixes the rest from Moodle's proportions", () => {
    const c = resolveCourse(book(HALF), { weights: { "12": 50 } }, DEFAULT_POLICY, NOW);
    assert.deepEqual(c.roots.map((r) => [Math.round(r.weight! * 100), r.source]), [[20, "inferred"], [30, "inferred"], [50, "manual"]]);
  });

  test("typing one graded weight fixes the scale, and the remainder", () => {
    const c = resolveCourse(book(HALF), { weights: { "10": 20 } }, DEFAULT_POLICY, NOW);
    assert.deepEqual(c.roots.map((r) => [Math.round(r.weight! * 100), r.source]), [[20, "manual"], [30, "inferred"], [50, "inferred"]]);
  });

  test("two pending parts share a known remainder: bounds exact, split labelled", () => {
    const cats: FakeCategory[] = [...HALF.slice(0, 2), { name: "Final", pct: 30, items: [{}] }, { name: "Proyecto", pct: 20, items: [{}] }];
    const a = run(cats, { complete: true, weights: { "10": 20 } });
    close(a.worst, 36);
    close(a.best, 86);
    assert.ok(codes(a.assumptions).includes("pool_split"));
    assert.equal(a.confidence, "exact");
  });

  test("weights that don't add up stop the calculation", () => {
    const a = run(EXAMPLE, { weights: { "10": 60, "11": 25, "12": 5 } });
    assert.equal(a.status, "insufficient");
    const issue = a.issues.find((i) => i.code === "manual_sum")!;
    assert.equal(issue.values!.sum, 90);
  });

  test("typed weights that contradict Moodle's proportions are pointed out", () => {
    const a = run(HALF, { complete: true, weights: { "10": 40, "11": 10, "12": 50 } });
    assert.ok(codes(a.issues).includes("manual_vs_moodle"));
    assert.notEqual(a.best, null, "but the student's numbers are used");
  });

  test("a later change in Moodle's proportions is noticed, arriving grades aren't", () => {
    const cats = HALF;
    const seen = { "10": 0.4, "11": 0.6 };
    assert.ok(!codes(run(cats, { ...planOf(cats), seen }).issues).includes("moodle_changed"));
    assert.ok(codes(run(cats, { ...planOf(cats), seen: { "10": 0.7, "11": 0.3 } }).issues).includes("moodle_changed"));
    // Same proportions, rebased because the final got graded.
    const later: FakeCategory[] = [...HALF.slice(0, 2), { name: "Final", pct: 50, items: [{ grade: 80 }] }];
    assert.ok(!codes(run(later, { ...planOf(later), seen }).issues).includes("moodle_changed"));
  });

  test("hidden weights are unknown even with grades, and typing them is enough", () => {
    const cats: FakeCategory[] = [{ name: "Taller", pct: 40, items: [{ grade: 80 }] }, { name: "Examen", pct: 60, items: [{ grade: 50 }] }];
    const a = run(cats, {}, { hidden: true });
    assert.equal(a.status, "insufficient");
    assert.ok(codes(a.issues).includes("weights_hidden"));
    const b = run(cats, planOf(cats), { hidden: true });
    close(b.worst, 62);
    assert.equal(b.status, "retake_only");
  });

  test("a loose activity doesn't count once the typed weights make 100", () => {
    const cats: FakeCategory[] = [{ name: "Taller", pct: 40, items: [{ grade: 80 }] }, { name: "Examen", pct: 60, items: [{ grade: 75 }] }];
    const a = run(cats, planOf(cats), { hidden: true, loose: [{ name: "Diagnóstico" }] });
    close(a.best, 77);
    assert.equal(a.opportunities.length, 0);
  });

  test("suggestions keep Moodle's proportions in whole multiples of five", () => {
    const options = weightOptions(resolveCourse(book(HALF), {}, DEFAULT_POLICY, NOW));
    assert.ok(options.some((o) => o["10"] === 20 && o["11"] === 30 && o["12"] === 50));
    for (const o of options) assert.equal(o["10"] + o["11"] + o["12"], 100);
    assert.ok(options.every((o) => Math.abs(o["10"] / o["11"] - 2 / 3) < 1e-9));
  });
});

describe("inside a category", () => {
  const inner = (items: FakeCategory["items"]): FakeCategory[] => [{ name: "Foros", pct: 100, items }];

  test("equal weights with different maxima mean every activity counts the same", () => {
    const c = resolveCourse(book(inner([{ grade: 30, max: 30 }, { grade: 45, max: 45 }, { max: 100 }])), {}, DEFAULT_POLICY, NOW);
    const leaves = flatten(c.roots);
    leaves.forEach((l) => close(l.weight, 1 / 3));
    assert.deepEqual(leaves.map((l) => l.source), ["inferred", "inferred", "inferred"]);
  });

  test("weights that follow the maxima mean points are added up", () => {
    const c = resolveCourse(book(inner([{ grade: 20, max: 20, weight: 0.4 }, { grade: 30, max: 30, weight: 0.6 }, { max: 50 }])), {}, DEFAULT_POLICY, NOW);
    assert.deepEqual(flatten(c.roots).map((l) => Math.round(l.weight! * 100)), [20, 30, 50]);
    assert.ok(codes(c.assumptions).includes("natural_split"));
  });

  test("a rule that can't be read is an explicit unknown, not a guess", () => {
    const a = run(inner([{ grade: 80, weight: 0.7 }, { grade: 60, weight: 0.3 }, {}]), { complete: true });
    assert.equal(a.status, "insufficient");
    assert.ok(codes(a.issues).includes("inner_unknown"));
    close(a.current, 74, "Moodle's average so far still shows");
  });

  test("one single grade can't prove the rule: never secured on a guess", () => {
    const cats: FakeCategory[] = [{ name: "A", pct: 90, items: [{ grade: 100 }, {}] }, { name: "B", pct: 10, items: [{ grade: 100 }] }];
    const a = run(cats);
    assert.ok(codes(a.assumptions).includes("equal_split_guess"));
    assert.equal(a.confidence, "estimated");
    assert.notEqual(a.status, "secured");
  });

  test("scales that don't start at zero are normalized", () => {
    assert.equal(normalizeScore(85.5, 71, 100), 50);
    assert.equal(normalizeScore(null, 0, 100), null);
    assert.equal(normalizeScore(5, 0, 0), null);
  });
});

describe("states", () => {
  const one = (item: FakeCategory["items"][number]) => {
    const cats: FakeCategory[] = [{ name: "A", pct: 50, items: [{ grade: 80 }] }, { name: "B", pct: 50, items: [item] }];
    const a = run(cats);
    return { a, leaf: flatten(a.course.roots)[1] };
  };

  test("blank, pending, zero, late and closed are five different things", () => {
    assert.equal(one({ due: inDays(3) }).leaf.state, "open");
    assert.equal(one({ submitted: true, due: inDays(-1) }).leaf.state, "submitted");
    assert.equal(one({ grade: 0 }).leaf.state, "graded");
    assert.equal(one({ due: inDays(-2) }).leaf.state, "late");
    assert.equal(one({ due: inDays(-2), cutoff: inDays(-1) }).leaf.state, "closed");
    assert.equal(one({ opens: inDays(5) }).leaf.state, "upcoming");
    assert.equal(one({ status: "excluded", grade: 10 }).leaf.state, "excluded");
    assert.equal(one({ module: "manual" }).leaf.state, "unknown");
    assert.equal(one({ due: inDays(-2), submitted: null }).leaf.state, "unknown", "a failed check is not a missed hand-in");
  });

  test("an exam that closed with nothing handed in waits for its grade: it isn't a zero", () => {
    const exam = one({ name: "Parcial 2", due: inDays(-9), cutoff: inDays(-8) });
    assert.equal(exam.leaf.state, "submitted");
    assert.equal(exam.leaf.zeroAssumed, false);
    close(exam.a.best, 90);
    assert.equal(exam.a.opportunities.length, 0, "nothing to do about it");
    assert.equal(one({ name: "Parcial 2", due: inDays(-1) }).leaf.state, "late", "Moodle still takes files");
    assert.equal(one({ name: "Parcial 2", due: inDays(-9), grade: 55 }).leaf.state, "graded");
  });

  test("a blank is never a zero: it stays possible", () => {
    const { a } = one({ due: inDays(3) });
    close(a.worst, 40);
    close(a.best, 90);
  });

  test("a confirmed zero is lost, and so is closed work, which says it is an assumption", () => {
    close(one({ grade: 0 }).a.best, 40);
    const closed = one({ due: inDays(-9), cutoff: inDays(-8) });
    close(closed.a.best, 40);
    assert.equal(closed.leaf.zeroAssumed, true);
    assert.ok(codes(closed.a.assumptions).includes("closed_zero"));
    assert.equal(closed.a.opportunities.length, 0);
  });

  test("work waiting for a grade counts as uncertain, not as an opportunity", () => {
    const { a } = one({ submitted: true, due: inDays(-1) });
    close(a.awaiting, 50);
    close(a.remaining, 0);
    assert.equal(a.opportunities.length, 0);
    close(a.required, 62);
  });

  test("late work that Moodle still takes is an opportunity", () => {
    const { a } = one({ due: inDays(-1) });
    assert.equal(a.opportunities.length, 1);
    close(a.remaining, 50);
  });

  test("the student can correct a state", () => {
    const cats: FakeCategory[] = [{ name: "A", pct: 50, items: [{ grade: 80 }] }, { name: "B", pct: 50, items: [{ module: "manual" }] }];
    const a = run(cats, { ...planOf(cats), states: { "1002": "submitted" } });
    close(a.awaiting, 50);
  });

  test("leaving a graded item out re-bases its category", () => {
    const cats: FakeCategory[] = [{ name: "A", pct: 100, items: [{ grade: 100 }, { grade: 50 }] }];
    close(run(cats, { ...planOf(cats), states: { "1002": "excluded" } }).worst, 100);
  });
});

describe("verdicts", () => {
  const make = (first: number, pct = 60): FakeCategory[] => [
    { name: "A", pct, items: [{ grade: first }, { grade: first }] },
    { name: "B", pct: 100 - pct, items: [{ due: inDays(9) }] },
  ];

  test("each status, from its bounds", () => {
    assert.equal(run(make(100, 80)).status, "secured"); // 80 in
    assert.equal(run(make(80)).status, "on_track"); // 48 in, needs 57.5
    assert.equal(run(make(65)).status, "recoverable"); // 39 in, needs 80
    assert.equal(run(make(55)).status, "critical"); // 33 in, needs 95
    const short = run(make(40));
    assert.equal(short.status, "retake_only"); // 24 in, tops out at 64
    assert.equal(short.aim.target, 61); // so the advice is about the reválida: 37 of 40 points left
    close(short.aim.required, 92.5);
    close(short.opportunities[0].needed, 92.5);
    assert.equal(run(make(20)).status, "unrecoverable"); // tops out at 52
  });

  test("impossible requirements aren't clamped", () => {
    close(run(make(40)).required, ((71 - 24) / 40) * 100);
    assert.ok(run(make(40)).required! > 100);
    assert.ok(run(make(100, 80)).required! < 0);
  });

  test("nothing is secured or lost until the plan is confirmed", () => {
    const won = make(100, 80);
    const a = run(won, { weights: weightsOf(won) });
    assert.equal(a.status, "on_track");
    assert.equal(a.ifComplete, "secured");
    assert.equal(a.confidence, "estimated");
    const lost = make(20);
    const b = run(lost, { weights: weightsOf(lost) });
    assert.equal(b.status, "critical");
    assert.equal(b.ifComplete, "unrecoverable");
  });

  test("activities that aren't published yet keep their share", () => {
    const cats: FakeCategory[] = [{ name: "Parciales", pct: 100, items: [{ grade: 60 }, { grade: 60 }] }];
    const seen = run(cats, { weights: { "10": 100 } });
    close(seen.best, 60);
    const told = run(cats, { complete: true, weights: { "10": 100 }, expected: { "10": 4 } });
    close(told.best, 80);
    close(told.required, 82);
    assert.equal(told.opportunities.length, 2);
  });

  test("a plan Moodle has outgrown stops being confirmed", () => {
    const cats: FakeCategory[] = [{ name: "A", pct: 100, items: [{ grade: 90 }, { grade: 90 }, { grade: 90 }] }];
    const a = run(cats, { complete: true, weights: { "10": 100 }, expected: { "10": 2 } });
    assert.ok(codes(a.issues).includes("plan_outgrown"));
    assert.equal(a.status, "on_track");
    assert.equal(a.ifComplete, "secured");
  });

  test("no remaining weight: a result, not a division by zero", () => {
    const cats: FakeCategory[] = [{ name: "A", pct: 100, items: [{ grade: 88 }] }];
    const a = run(cats);
    assert.equal(a.required, null);
    close(a.best, 88);
    assert.equal(a.status, "secured");
  });

  test("no grades yet: not enough to judge, but the goal is known", () => {
    const cats: FakeCategory[] = [{ name: "A", pct: 40, items: [{}] }, { name: "B", pct: 60, items: [{}] }];
    const a = run(cats);
    assert.equal(a.status, "insufficient");
    assert.equal(a.projection, null);
    assert.equal(a.current, null);
    close(a.required, 71);
  });

  test("attendance may still drop, so it can't be what secures a course", () => {
    const cats: FakeCategory[] = [{ name: "Asistencia", pct: 10, items: [{ grade: 100, module: "attendance" }] }, { name: "B", pct: 65, items: [{ grade: 100 }] }, { name: "C", pct: 25, items: [{}] }];
    const a = run(cats);
    close(a.worst, 75);
    assert.equal(a.status, "on_track");
  });

  test("another goal moves the line", () => {
    close(run(EXAMPLE, planOf(EXAMPLE), {}, {}, 80).required, 95);
    assert.equal(run(EXAMPLE, planOf(EXAMPLE), {}, {}, 80).status, "critical");
    close(run(EXAMPLE, planOf(EXAMPLE), {}, {}, 90).required, 120);
  });
});

describe("rules that aren't a plain sum", () => {
  test("dropping the lowest score", () => {
    const cats: FakeCategory[] = [{ name: "Quices", pct: 100, items: [{ grade: 90 }, { grade: 80 }, { grade: 20, status: "dropped" }, {}] }];
    const a = run(cats);
    // Three of four count. All zero: (90 + 80 + 20) / 3. Perfect: (100 + 90 + 80) / 3.
    close(a.worst, 190 / 3);
    close(a.best, 90);
    assert.ok(codes(a.assumptions).includes("drop_lowest"));
    assert.equal(a.confidence, "estimated");
    close(evaluate(a.course, () => a.required!), 71, "the requirement is solved through the rule");
  });

  test("extra credit adds without enlarging the base, up to the maximum", () => {
    const cats: FakeCategory[] = [{ name: "A", pct: 100, items: [{ grade: 80 }, { grade: 100, status: "extra", weight: 0.1 }] }];
    const extra = book(cats);
    // Moodle re-bases only the regular item.
    extra.items[0].weight = 1;
    extra.categories[0].score = 90;
    extra.total = { raw: 90, min: 0, max: 100, score: 90 };
    const a = analyze(resolveCourse(extra, planOf(cats), DEFAULT_POLICY, NOW));
    close(a.worst, 90);
    assert.ok(codes(a.assumptions).includes("extra_credit"));
    assert.ok(!codes(a.issues).includes("total_mismatch"));
  });

  test("quiz attempts add a chance to improve, never a second weight", () => {
    const quiz = (used: number, method: "highest" | "average" | "first" = "highest", cutoff = inDays(5)): FakeCategory[] => [
      { name: "Quiz", pct: 40, items: [{ grade: 50, module: "quiz", cutoff, attempts: { allowed: 2, used, method } }] },
      { name: "B", pct: 60, items: [{ grade: 80 }] },
    ];
    const a = run(quiz(1));
    close(a.worst, 68);
    close(a.best, 68, "the weight isn't counted twice");
    close(a.retakeGain, 20);
    assert.equal(a.status, "critical", "reachable only by retaking");
    close(run(quiz(1, "average")).retakeGain, 10);
    close(run(quiz(1, "first")).retakeGain, 0);
    close(run(quiz(2)).retakeGain, 0, "no attempts left");
    close(run(quiz(1, "highest", inDays(-1))).retakeGain, 0, "closed");
  });
});

describe("against Moodle's own total", () => {
  const cats: FakeCategory[] = [
    { name: "Asistencia", pct: 5, items: [{ grade: 92.3, module: "attendance" }] },
    { name: "Proyecto", pct: 15, items: [{ grade: 88 }] },
    { name: "Talleres", pct: 20, items: [{ grade: 100 }, { grade: 95 }, { grade: 70 }] },
    { name: "Parciales", pct: 30, items: [{ grade: 0 }, { grade: 90 }] },
    { name: "Final", pct: 30, items: [{ grade: 75 }] },
  ];
  const expected = 0.05 * 92.3 + 0.15 * 88 + 0.2 * (265 / 3) + 0.3 * 45 + 0.3 * 75;

  test("an ended course reproduces the total on Moodle's odd N × 100 scale", () => {
    const b = book(cats, { ended: true });
    assert.equal(b.total.max, 500);
    const c = resolveCourse(b, {}, DEFAULT_POLICY, NOW);
    close(evaluate(c, () => NaN), expected);
    const a = analyze(c);
    close(a.final!.value, expected);
    assert.equal(a.final!.source, "moodle");
    assert.equal(a.status, "secured");
    assert.deepEqual(a.issues, []);
  });

  test("a total on the wrong scale is read as the raw number, and said", () => {
    const a = run([{ name: "A", pct: 100, items: [{ grade: 90 }] }, { name: "B", pct: 0, items: [{ grade: 90 }] }, { name: "C", pct: 0, items: [{ grade: 90 }] }, { name: "D", pct: 0, items: [{ grade: 90 }] }], {}, { ended: true, totalRaw: 90 });
    close(a.final!.value, 90);
    assert.ok(codes(a.issues).includes("total_scale"));
  });

  test("any other gap means a rule we don't see: no certainty claimed", () => {
    const a = run([{ name: "A", pct: 50, items: [{ grade: 100 }] }, { name: "B", pct: 50, items: [{ grade: 100 }] }], undefined, { totalPct: 80 });
    assert.ok(codes(a.issues).includes("total_mismatch"));
    assert.notEqual(a.status, "secured");
    assert.equal(a.confidence, "estimated");
  });

  test("an ended course with a hidden total asks for the grade instead of inventing it", () => {
    const a = run([{ name: "A", pct: 50, items: [{ grade: 100 }] }, { name: "B", pct: 50, items: [{ grade: 60 }] }], {}, { ended: true, hidden: true });
    assert.equal(a.final, null);
    assert.equal(a.status, "insufficient");
    const told = run([{ name: "A", pct: 50, items: [{ grade: 100 }] }, { name: "B", pct: 50, items: [{ grade: 60 }] }], { official: 84 }, { ended: true, hidden: true });
    assert.deepEqual(told.final, { value: 84, source: "official" });
    assert.equal(told.status, "secured");
  });

  test("a category that weighs nothing stays at nothing", () => {
    const a = run([{ name: "A", pct: 100, items: [{ grade: 75 }] }, { name: "Extra", pct: 0, items: [{ grade: 100 }] }], {}, { ended: true });
    close(a.final!.value, 75);
  });
});

describe("opportunities", () => {
  test("ordered by what they can add, with what each one needs", () => {
    const a = run(EXAMPLE);
    assert.deepEqual(a.opportunities.map((o) => Math.round(o.points!)), [25, 15]);
    // Projection is 70: the project at 70 gives 10.5, so the exam needs 74.
    close(a.opportunities[0].needed, 74);
    assert.equal(a.opportunities[0].skippable, false);
  });

  test("what can be skipped is only true under the stated projection", () => {
    const cats: FakeCategory[] = [{ name: "A", pct: 70, items: [{ grade: 90 }, { grade: 90 }] }, { name: "B", pct: 25, items: [{}] }, { name: "C", pct: 5, items: [{}] }];
    const a = run(cats); // 63 in; without B, 67.5; without C, 85.5
    assert.deepEqual(a.opportunities.map((o) => o.skippable), [false, true]);
  });
});

describe("names", () => {
  test("what teachers type in capitals becomes readable, and still matches the board", () => {
    assert.equal(courseName("HISTORIA DE PANAMÁ"), "Historia de Panamá");
    assert.equal(courseName("Geografía de Panamá (*)"), "Geografía de Panamá");
    assert.equal(courseName("Programación II"), "Programación II");
    const book = toGradebook({ id: 1, fullname: "UDH-PMA-001-IMP-58-G1 - HISTORIA DE PANAMÁ" }, [
      { id: 5, itemtype: "mod", itemmodule: "assign", itemname: "TALLER LEY DE COULOMB", grademax: 100 },
      { id: 6, itemtype: "category", iteminstance: 9, itemname: "PARCIAL" },
    ] as never);
    assert.deepEqual([book.name, book.items[0].name, book.categories[0].name], ["Historia de Panamá", "Taller Ley de Coulomb", "Parcial"]);
  });
});

describe("terms", () => {
  test("the week counts from Monday and stays inside the term", () => {
    const at = (m: number, d: number) => new Date(2026, m - 1, d, 12).getTime();
    // Starts on a Wednesday: that week, short as it is, is the first one.
    const course = { startsAt: at(9, 2), endsAt: at(12, 18) };
    assert.deepEqual(termWeek([course], at(9, 6)), { week: 1, of: 16 });
    assert.deepEqual(termWeek([course], at(9, 7)), { week: 2, of: 16 });
    assert.deepEqual(termWeek([course, { startsAt: null, endsAt: null }], at(12, 18)), { week: 16, of: 16 });
    const typo = { startsAt: new Date(2025, 8, 2, 12).getTime(), endsAt: at(12, 18) };
    assert.deepEqual(termWeek([typo, course, course], at(9, 7)), { week: 2, of: 16 }, "one course a year off changes nothing");
    assert.equal(termWeek([course], at(12, 24)), null);
    assert.equal(termWeek([course], at(8, 1)), null);
    assert.equal(termWeek([], at(9, 7)), null);
  });

  test("read from the group, not from a look-alike in the course code", () => {
    assert.equal(termFrom("UDH-B1-001-FIS-014A-26-03-G2 - Física Aplicada II"), "26-03");
    assert.equal(termFrom("UDH-B1-001-IMP-02-26-01-G2 - Introducción"), "26-01");
    assert.equal(termFrom("Curso sin grupo"), null);
    assert.equal(termLabel("26-03"), "III cuatrimestre 2026");
    assert.deepEqual(["26-01", null, "26-03", "25-03"].sort(compareTerms), ["26-03", "26-01", "25-03", null]);
  });
});
