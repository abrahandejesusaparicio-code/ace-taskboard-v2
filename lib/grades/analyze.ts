// The numbers and the verdict for one course: what is earned, what is still possible, what
// it takes. Everything goes through evaluate(), so dropped scores and extra credit follow
// the same path as a plain weighted sum.

import { EPS, isBorderline, reaches, threshold } from "./policy.ts";
import { flatten } from "./resolve.ts";
import type { Assumption, Confidence, CourseStatus, Issue, ItemState, ResolvedCategory, ResolvedCourse, ResolvedItem, ResolvedNode } from "./types.ts";

export type ScoreOf = (item: ResolvedItem) => number;

/** Still able to change the final grade. */
const OPEN_STATES = new Set<ItemState>(["open", "upcoming", "planned", "late", "unknown"]);
export const isOpportunity = (i: ResolvedItem) => OPEN_STATES.has(i.state);
export const isAwaiting = (i: ResolvedItem) => i.state === "submitted";
/** No known result: the simulator and the bounds need a value for it. */
export const isPending = (i: ResolvedItem) => isOpportunity(i) || isAwaiting(i);

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : null);

function combine(children: ResolvedNode[], dropLowest: number, value: (n: ResolvedNode) => number): number {
  let base = children.filter((c) => (c.local ?? 0) > 0 && !(c.kind === "item" && c.extra));
  if (dropLowest > 0 && base.length > dropLowest) {
    base = [...base].sort((a, b) => value(b) - value(a)).slice(0, base.length - dropLowest);
    const kept = sum(base.map((c) => c.local!));
    return cap(children, sum(base.map((c) => (c.local! / kept) * value(c))), value);
  }
  return cap(children, sum(base.map((c) => c.local! * value(c))), value);
}

/** Extra credit adds on top, up to the parent's maximum. */
function cap(children: ResolvedNode[], base: number, value: (n: ResolvedNode) => number): number {
  const extra = children.filter((c): c is ResolvedItem => c.kind === "item" && c.extra && (c.local ?? 0) > 0);
  return extra.length ? Math.max(base, Math.min(100, base + sum(extra.map((c) => c.local! * value(c))))) : base;
}

/** The final grade, 0–100, if every pending item ends with the given score. */
export function evaluate(course: ResolvedCourse, scoreOf: ScoreOf): number {
  const value = (n: ResolvedNode): number => (n.kind === "item" ? (n.score ?? scoreOf(n)) : combine(n.children, n.dropLowest, value));
  return combine(course.roots, 0, value);
}

/** Like evaluate(), but the given function also replaces known grades ("what if I had…"). */
export function evaluateWith(course: ResolvedCourse, scoreOf: ScoreOf): number {
  const value = (n: ResolvedNode): number => (n.kind === "item" ? scoreOf(n) : combine(n.children, n.dropLowest, value));
  return combine(course.roots, 0, value);
}

/** What only counts graded work, re-based: the "grade so far" Moodle shows. */
export function currentAverage(nodes: ResolvedNode[]): number | null {
  const parts: { w: number; s: number }[] = [];
  for (const n of nodes) {
    if (n.kind === "item") {
      // Without absolute weights, Moodle's own proportions still give the average so far.
      if (n.state === "graded" && !n.dropped && !n.extra) parts.push({ w: n.local ?? n.item?.weight ?? 0, s: n.score! });
      continue;
    }
    const s = currentAverage(n.children) ?? n.category.score;
    if (s != null) parts.push({ w: n.local ?? n.category.weight ?? 0, s });
  }
  const w = sum(parts.map((p) => p.w));
  return parts.length && w > 0 ? sum(parts.map((p) => p.w * p.s)) / w : null;
}

/** x in [lo, hi] where f crosses `target`, for a non-decreasing f; null if it never does. */
function solve(f: (x: number) => number, target: number, lo = 0, hi = 100): number | null {
  if (f(hi) < target - 1e-9) return null;
  if (f(lo) >= target) return lo;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) >= target) hi = mid;
    else lo = mid;
  }
  return hi;
}

export interface Opportunity {
  item: ResolvedItem;
  /** Final-grade points it can still add; null when its weight is unknown. */
  points: number | null;
  /** Score needed here to reach the aim if everything else lands on the projection. Not clamped. */
  needed: number | null;
  /** Scoring 0 here still reaches the aim if everything else lands on the projection. */
  skippable: boolean;
}

export interface Retake {
  item: ResolvedItem;
  points: number;
}

export interface Analysis {
  course: ResolvedCourse;
  status: CourseStatus;
  confidence: Confidence;
  target: number;
  /** Points already in: Σ weight × score of concluded work. */
  earned: number | null;
  /** Weight still to be decided by work that can be done, in points. */
  remaining: number | null;
  /** Weight handed in and waiting for a grade, in points. */
  awaiting: number | null;
  /** Points that can no longer be had. */
  lost: number | null;
  best: number | null;
  worst: number | null;
  /** Average of what is graded so far. */
  current: number | null;
  /** Realistic final: pending work lands on the student's own averages. */
  projection: number | null;
  /** Average needed in everything pending. Not clamped: over 100 means it can't be done. */
  required: number | null;
  /** What is still worth aiming for: the target, or the reválida once the target is gone. */
  aim: { target: number; required: number | null };
  /** Points that can still be lost before the target is out of reach. */
  margin: number | null;
  /** Set once the course is over. */
  final: { value: number; source: "official" | "moodle" | "calculated" } | null;
  /**
   * What the bounds already say, but only if Moodle publishes nothing else. A course can't
   * be called secured or lost until its plan is confirmed.
   */
  ifComplete: "secured" | "retake_only" | "unrecoverable" | null;
  borderline: boolean;
  opportunities: Opportunity[];
  retakes: Retake[];
  /** Points that retaking graded quizzes could add. */
  retakeGain: number;
  issues: Issue[];
  assumptions: Assumption[];
}

/** An assumed split only bends the bounds when it separates known results from pending ones. */
function restsOnGuess(nodes: ResolvedNode[]): boolean {
  const concluded = (n: ResolvedNode): boolean => (n.kind === "item" ? !isPending(n) && n.state !== "excluded" : n.children.some(concluded));
  const pending = (n: ResolvedNode): boolean => (n.kind === "item" ? isPending(n) : n.children.some(pending));
  const guessed = nodes.filter((n) => n.source === "assumed" && (n.local ?? 0) > 0);
  if (guessed.some(concluded) && guessed.some(pending)) return true;
  return nodes.some((n) => n.kind === "category" && (n.weight ?? 1) > 0 && restsOnGuess(n.children));
}

/** Expected score per pending item, from the student's own results. */
export function projector(course: ResolvedCourse): ScoreOf | null {
  const leaves = flatten(course.roots);
  const graded = leaves.filter((l) => l.state === "graded" && !l.extra);
  if (!graded.length) return null;
  const overall = currentAverage(course.roots) ?? mean(graded.map((g) => g.score!))!;
  if (course.policy.projection === "overall") return () => overall;
  if (course.policy.projection === "recent") {
    const last = [...graded].sort((a, b) => (b.item?.gradedAt ?? 0) - (a.item?.gradedAt ?? 0)).slice(0, 3);
    const recent = mean(last.map((g) => g.score!))!;
    return () => recent;
  }
  const byItem = new Map<string, number>();
  const walk = (node: ResolvedCategory, inherited: number) => {
    const own = currentAverage(node.children) ?? inherited;
    for (const c of node.children) c.kind === "item" ? byItem.set(c.id, own) : walk(c, own);
  };
  for (const r of course.roots) if (r.kind === "category") walk(r, overall);
  return (item) => byItem.get(item.id) ?? overall;
}

export function analyze(course: ResolvedCourse, goal?: number): Analysis {
  const { policy, book, overrides, phase } = course;
  const target = goal ?? policy.passing;
  const line = threshold(target, policy.rounding);
  const issues = [...course.issues];
  const assumptions = [...course.assumptions];
  const leaves = flatten(course.roots);
  const graded = leaves.filter((l) => l.state === "graded");
  if (!graded.length) issues.push({ code: "no_grades", blocking: false });

  const known = !issues.some((i) => i.blocking);
  const current = currentAverage(course.roots) ?? book.total.score;
  const project = projector(course);

  const calculated = known ? evaluate(course, () => 0) : null;
  const total = checkTotal(course, current, issues);
  const final = finalOf();

  const base: Analysis = {
    course, target, status: "insufficient", confidence: "insufficient",
    earned: null, remaining: null, awaiting: null, lost: null, best: null, worst: null,
    current: total ?? current, projection: null, required: null, aim: { target, required: null }, margin: null, final,
    ifComplete: null, borderline: false, opportunities: [], retakes: [], retakeGain: 0, issues, assumptions,
  };

  // ── over: the official number decides, whatever we can or can't calculate
  if (final) {
    const passed = reaches(final.value, target, policy.rounding);
    const retake = policy.retakeOffered && reaches(final.value, policy.retakeFrom, policy.rounding);
    return {
      ...base,
      status: passed ? "secured" : retake ? "retake_only" : "unrecoverable",
      confidence: final.source === "calculated" && !known ? "estimated" : "exact",
      earned: final.value, remaining: 0, awaiting: 0, lost: Math.max(0, 100 - final.value),
      best: final.value, worst: final.value, projection: final.value,
      margin: final.value - line,
      borderline: isBorderline(final.value, target, policy.rounding),
    };
  }

  // Pending work at your own average is a fair projection even without absolute weights:
  // the unknown share multiplies the same average on both sides.
  const projection = known && project ? evaluate(course, project) : project ? current : null;
  if (!known) {
    return { ...base, projection, opportunities: opportunities(null) };
  }

  const pending = leaves.filter((l) => isPending(l) && (l.weight ?? 0) > 0);
  const worst = calculated!;
  const best = evaluate(course, () => 100);
  const points = (xs: ResolvedItem[]) => sum(xs.map((x) => x.weight! * 100));
  const share = pending.length ? best - worst : 0;
  const weightAll = points(pending);
  const awaiting = weightAll ? (points(pending.filter(isAwaiting)) / weightAll) * share : 0;
  const remaining = share - awaiting;

  const averageFor = (goalLine: number) => (!pending.length ? null : course.linear ? ((goalLine - worst) / share) * 100 : solveOpen((x) => evaluate(course, () => x), goalLine, worst, best));
  const required = averageFor(line);

  const retakes = leaves
    .filter((l) => l.retakeTo != null && (l.weight ?? 0) > 0 && l.retakeTo > (l.score ?? 0))
    .map((item) => ({ item, points: item.weight! * (item.retakeTo! - item.score!) }))
    .sort((a, b) => b.points - a.points);
  const retakeGain = sum(retakes.map((r) => r.points));

  const guessed = restsOnGuess(course.roots);
  const doubtful = guessed || issues.some((i) => i.code === "total_mismatch");
  const confidence: Confidence = !graded.length ? "insufficient" : doubtful || !course.linear || !course.complete ? "estimated" : "exact";

  // "Secured" has to survive everything we are not sure about.
  const strict = worst - sum(leaves.filter((l) => l.running).map((l) => (l.weight ?? 0) * (l.score ?? 0)));
  const ceiling = best + retakeGain;
  const verdict: Analysis["ifComplete"] =
    reaches(strict, target, policy.rounding) && !doubtful ? "secured"
    : reaches(ceiling, target, policy.rounding) || doubtful ? null
    : policy.retakeOffered && reaches(ceiling, policy.retakeFrom, policy.rounding) ? "retake_only"
    : "unrecoverable";

  const status: CourseStatus =
    !graded.length && !leaves.some((l) => l.state === "closed") ? "insufficient"
    : verdict && course.complete ? verdict
    : (required ?? 0) > policy.criticalAt || !reaches(best, target, policy.rounding) ? "critical"
    : projection != null && reaches(projection, target, policy.rounding) ? "on_track"
    : "recoverable";

  const aimAt = status === "retake_only" ? policy.retakeFrom : target;
  const aimLine = threshold(aimAt, policy.rounding);
  return {
    ...base, status, confidence, aim: { target: aimAt, required: averageFor(aimLine) },
    earned: worst, remaining, awaiting, lost: Math.max(0, 100 - best), best, worst, projection, required,
    margin: best - line,
    ifComplete: course.complete ? null : verdict,
    borderline: !pending.length && isBorderline(worst, target, policy.rounding),
    opportunities: opportunities(aimLine), retakes, retakeGain,
  };

  function opportunities(goalLine: number | null): Opportunity[] {
    return leaves
      .filter((l) => isOpportunity(l) && l.weight !== 0)
      .map((item) => {
        const w = item.weight;
        if (goalLine == null || w == null || !project) return { item, points: w == null ? null : w * 100, needed: null, skippable: false };
        const at = (x: number) => evaluate(course, (i) => (i.id === item.id ? x : project(i)));
        const zero = at(0);
        const full = at(100);
        const needed = course.linear ? (full === zero ? null : ((goalLine - zero) / (full - zero)) * 100) : solveOpen(at, goalLine, zero, full);
        return { item, points: full - zero, needed, skippable: zero >= goalLine - EPS };
      })
      .sort((a, b) => (b.points ?? -1) - (a.points ?? -1));
  }

  function finalOf(): Analysis["final"] {
    if (overrides.official != null) return { value: overrides.official, source: "official" };
    if (phase !== "ended") return null;
    if (total != null) return { value: total, source: "moodle" };
    return calculated != null && graded.length ? { value: calculated, source: "calculated" } : null;
  }
}

/** Linear beyond the ends, so an impossible requirement reads "118", not "100". */
function solveOpen(f: (x: number) => number, target: number, at0: number, at100: number): number | null {
  if (at100 === at0) return null;
  if (target > at100) return 100 + ((target - at100) / (at100 - at0)) * 100;
  if (target < at0) return -((at0 - target) / (at100 - at0)) * 100;
  return solve(f, target);
}

/**
 * Moodle's total against ours. Some courses show it on the wrong scale (90 points of a
 * "400" total reads 22.5 %): then the raw number is the real grade. Any other gap means
 * there is a rule we don't see.
 */
function checkTotal(course: ResolvedCourse, ours: number | null, issues: Issue[]): number | null {
  for (const c of categoriesOf(course.roots)) {
    const mine = moodleScore(c.children);
    if (mine != null && c.category.score != null && Math.abs(mine - c.category.score) > 0.6) {
      issues.push({ code: "total_mismatch", blocking: false, target: c.id, values: { ours: mine, moodle: c.category.score } });
    }
  }
  const { raw, score } = course.book.total;
  if (score == null) return null;
  const mine = moodleScore(course.roots) ?? ours;
  if (mine == null || Math.abs(mine - score) <= 0.6) return score;
  if (raw != null && Math.abs(mine - raw) <= 0.6) {
    issues.push({ code: "total_scale", blocking: false, values: { shown: score, real: raw } });
    return raw;
  }
  issues.push({ code: "total_mismatch", blocking: false, values: { ours: mine, moodle: score } });
  return score;
}

const categoriesOf = (nodes: ResolvedNode[]): ResolvedCategory[] => nodes.flatMap((n) => (n.kind === "category" ? [n, ...categoriesOf(n.children)] : []));

/**
 * One level of the gradebook added up with nothing but Moodle's own weights and scores,
 * ignoring what the student typed: what Moodle should be showing if we read it right.
 */
function moodleScore(children: ResolvedNode[]): number | null {
  let weight = 0;
  let total = 0;
  let extra = 0;
  for (const n of children) {
    const source = n.kind === "category" ? n.category : n.item;
    if (!source || source.weight == null) {
      if (source && source.score != null) return null; // graded but unweighted: Moodle hides it
      continue;
    }
    // A blank with a weight is a blank Moodle already counts as zero.
    if (source.weightStatus === "extra") extra += source.weight * (source.score ?? 0);
    else {
      weight += source.weight;
      total += source.weight * (source.score ?? 0);
    }
  }
  return weight > 0 ? Math.min(Math.max(100, total / weight), total / weight + extra) : null;
}
