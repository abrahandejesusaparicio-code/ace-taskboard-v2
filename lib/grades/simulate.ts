// "What if": hypothetical scores on top of the real ones. Nothing here touches the
// gradebook, and nothing here ever reaches Moodle.

import { evaluateWith, isPending, projector } from "./analyze.ts";
import { threshold } from "./policy.ts";
import { flatten, resolveCourse } from "./resolve.ts";
import type { CourseOverrides, Gradebook, GradePolicy, ResolvedCourse, ResolvedItem } from "./types.ts";

export interface CourseSim {
  /** Item id → hypothetical score, 0–100. */
  scores: Record<string, number>;
  /** Kept as they are when a preset or "solve" fills in the rest. */
  locked: string[];
  /** Graded items being replayed ("what if I had…"). */
  reopened: string[];
  /** Pretend every component weighs the same, only here, when the weights are unknown. */
  equalWeights?: boolean;
}

export interface Scenario {
  id: string;
  name: string;
  target: number;
  /** Course id → its hypothetical scores. */
  courses: Record<string, CourseSim>;
  createdAt: number;
  updatedAt: number;
}

export const emptySim = (): CourseSim => ({ scores: {}, locked: [], reopened: [] });

export type Origin = "real" | "set" | "expected" | "none";

export interface SimResult {
  /** Items the student can move: pending ones, and graded ones they reopened. */
  adjustable: ResolvedItem[];
  /** Final-grade points from real grades alone. */
  real: number;
  /** Estimated final; null while something has no value and no projection. */
  final: number | null;
  gap: number | null;
  best: number;
  worst: number;
  /** Average needed across what is not set yet. Not clamped. null = nothing left to set. */
  required: number | null;
  valueOf: (item: ResolvedItem) => { value: number | null; origin: Origin };
}

export const canSimulate = (course: ResolvedCourse) => !course.issues.some((i) => i.blocking);

/** The same course with equal weights for every component: a labelled what-if, not a guess. */
export function withEqualWeights(book: Gradebook, overrides: CourseOverrides, policy: GradePolicy, now = Date.now()): ResolvedCourse {
  const parts = resolveCourse(book, overrides, policy, now).roots.filter((r) => r.kind === "category");
  const each = 100 / Math.max(1, parts.length);
  return resolveCourse(book, { ...overrides, weights: Object.fromEntries(parts.map((p) => [p.id, each])) }, policy, now);
}

export function simulate(course: ResolvedCourse, sim: CourseSim, target: number): SimResult {
  const line = threshold(target, course.policy.rounding);
  const reopened = new Set(sim.reopened);
  const leaves = flatten(course.roots).filter((l) => (l.weight ?? 0) > 0);
  const free = (i: ResolvedItem) => isPending(i) || reopened.has(i.id);
  const adjustable = leaves.filter(free);
  const project = projector(course);

  const valueOf: SimResult["valueOf"] = (item) => {
    if (!free(item)) return { value: item.score, origin: "real" };
    const set = sim.scores[item.id];
    if (set != null) return { value: set, origin: "set" };
    if (reopened.has(item.id) && item.score != null) return { value: item.score, origin: "real" };
    return project ? { value: project(item), origin: "expected" } : { value: null, origin: "none" };
  };
  const isSet = (i: ResolvedItem) => !free(i) || sim.scores[i.id] != null;
  const at = (x: number) => evaluateWith(course, (i) => (isSet(i) ? (valueOf(i).value ?? 0) : x));

  const complete = adjustable.every((i) => valueOf(i).value != null);
  const final = complete ? evaluateWith(course, (i) => valueOf(i).value ?? 0) : null;
  const worst = at(0);
  const best = at(100);
  return {
    real: evaluateWith(course, (i) => (free(i) ? 0 : (i.score ?? 0))),
    adjustable, final, gap: final == null ? null : final - line, worst, best,
    required: best - worst < 1e-9 ? null : course.linear ? ((line - worst) / (best - worst)) * 100 : bisect(at, line, worst, best),
    valueOf,
  };
}

function bisect(f: (x: number) => number, target: number, at0: number, at100: number): number {
  if (target > at100) return 100 + ((target - at100) / (at100 - at0)) * 100;
  if (target < at0) return -((at0 - target) / (at100 - at0)) * 100;
  let lo = 0;
  let hi = 100;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) >= target) hi = mid;
    else lo = mid;
  }
  return hi;
}

/** The score this one item needs with everything else as it stands. Not clamped. */
export function solveFor(course: ResolvedCourse, sim: CourseSim, itemId: string, target: number): number | null {
  const { valueOf } = simulate(course, sim, target);
  const at = (x: number) => evaluateWith(course, (i) => (i.id === itemId ? x : (valueOf(i).value ?? 0)));
  const zero = at(0);
  const full = at(100);
  if (full - zero < 1e-9) return null;
  const line = threshold(target, course.policy.rounding);
  return course.linear ? ((line - zero) / (full - zero)) * 100 : bisect(at, line, zero, full);
}

export type Preset = "minimum" | "expected" | "perfect" | "zero";

/** Rounds up to one decimal, so a "minimum to pass" really passes. */
export const roundUp = (x: number, digits = 1) => Math.ceil(x * 10 ** digits - 1e-6) / 10 ** digits;

/** Fills every unlocked item. null when the preset has nothing to stand on. */
export function applyPreset(course: ResolvedCourse, sim: CourseSim, preset: Preset, target: number): CourseSim | null {
  const { adjustable } = simulate(course, sim, target);
  const locked = new Set(sim.locked);
  const open = adjustable.filter((i) => !locked.has(i.id));
  const kept = Object.fromEntries(Object.entries(sim.scores).filter(([id]) => locked.has(id)));
  let value: (i: ResolvedItem) => number;
  if (preset === "minimum") {
    // Reopened items must be free here too, not fall back to the grade they had.
    const held: CourseSim = { ...sim, scores: { ...kept, ...Object.fromEntries(adjustable.filter((i) => locked.has(i.id) && kept[i.id] == null && i.score != null).map((i) => [i.id, i.score!])) } };
    const need = simulate(course, held, target).required;
    if (need == null) return null;
    value = () => Math.min(100, Math.max(0, roundUp(need)));
  } else if (preset === "expected") {
    const project = projector(course);
    if (!project) return null;
    value = (i) => Math.round(project(i) * 10) / 10;
  } else value = () => (preset === "perfect" ? 100 : 0);
  return { ...sim, scores: { ...kept, ...Object.fromEntries(open.map((i) => [i.id, value(i)])) } };
}
