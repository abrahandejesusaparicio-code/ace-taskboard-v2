// Gradebook + what the student told us → a tree where every component has a weight, a
// state and a provenance.
//
// The hard part is that Moodle only weighs what is already graded: halfway through a
// term, "Talleres 40 %, Parciales 60 %" can really be 20 and 30 with a final exam worth
// 50 still to come. So Moodle's numbers are read as *proportions* between graded
// components, and the missing share is asked for, never made up.

import { DEFAULT_POLICY, policyFor } from "./policy.ts";
import type {
  Assumption,
  CourseOverrides,
  Gradebook,
  GradeCategory,
  GradeItem,
  GradePolicy,
  Issue,
  ItemState,
  Phase,
  ResolvedCategory,
  ResolvedCourse,
  ResolvedItem,
  ResolvedNode,
  WeightSource,
} from "./types.ts";
import { awaitsGrade } from "./exam.ts";

const DAY = 86_400_000;
const TOL = 0.005; // half a percent: syllabus weights are whole numbers, Moodle rounds to 5 decimals
/** Grades keep arriving for a while after the last day of class. */
const CLOSING_DAYS = 30;

export function phaseOf(book: Gradebook, now: number): Phase {
  if (!book.endsAt || now <= book.endsAt) return "active";
  const waiting = book.items.some((i) => i.score == null && (i.submitted === true || i.hidden || awaitsGrade(i.name, { dueAt: i.dueAt, closesAt: i.closesAt, takes: i.online }, now)));
  return waiting && now - book.endsAt < CLOSING_DAYS * DAY ? "closing" : "ended";
}

export function stateOf(item: GradeItem, overrides: CourseOverrides, phase: Phase, now: number): ItemState {
  const said = overrides.states?.[item.id];
  if (said === "excluded" || item.weightStatus === "excluded" || item.max <= item.min) return "excluded";
  if (item.score != null) return "graded";
  // An ended course has already been added up: what has no grade was not counted.
  if (phase === "ended") return "excluded";
  if (said) return said;
  if (item.hidden || item.submitted === true) return "submitted";
  if (item.opensAt && item.opensAt > now) return "upcoming";
  if (awaitsGrade(item.name, { dueAt: item.dueAt, closesAt: item.closesAt, takes: item.online }, now)) return "submitted";
  if (item.module === "quiz") {
    if (!item.closesAt || item.closesAt >= now) return "open";
    return item.submitted === false ? "closed" : "unknown";
  }
  if (item.module === "assign" && item.online) {
    if (!item.dueAt || item.dueAt >= now) return "open";
    if (item.submitted == null) return "unknown";
    return !item.closesAt || item.closesAt > now ? "late" : "closed";
  }
  // Exams in class, columns typed by the teacher, attendance: no hand-in to look at.
  return item.dueAt && item.dueAt >= now ? "upcoming" : "unknown";
}

/** Scores that keep moving until the course ends. */
const RUNNING = new Set(["attendance"]);

function retakeTo(item: GradeItem, now: number, phase: Phase): number | null {
  const a = item.attempts;
  if (phase === "ended" || !a || item.score == null || a.method === "first") return null;
  if (item.closesAt && item.closesAt < now) return null;
  if (a.allowed !== 0 && (a.used == null || a.used >= a.allowed)) return null;
  if (a.method !== "average") return item.score < 100 ? 100 : null;
  if (a.allowed === 0 || !a.used) return 100;
  const left = a.allowed - a.used;
  return (item.score * a.used + 100 * left) / (a.used + left);
}

// ───────────────────────────────────────────────────────────── weights

interface Part {
  id: string;
  /** Moodle's proportion among graded siblings. */
  ratio: number | null;
  /** Counted in Moodle's current total. */
  graded: boolean;
  max: number;
  manual: number | null;
  /** An activity hanging directly from the course, next to the categories. */
  loose: boolean;
}

interface Split {
  weights: Map<string, { value: number | null; source: WeightSource }>;
  issues: Issue[];
  assumptions: Assumption[];
}

const near = (a: number, b: number, tol = TOL) => Math.abs(a - b) <= tol;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Shares of one parent among its counted children. `level` says how much may be assumed. */
export function split(input: Part[], level: "course" | "category", ended: boolean, target?: string): Split {
  // Proportions among what is counted here: they stop adding up to 1 as soon as the
  // student leaves a component out.
  const reported = sum(input.map((p) => p.ratio ?? 0));
  const parts = reported > 0 ? input.map((p) => (p.ratio == null ? p : { ...p, ratio: p.ratio / reported })) : input;
  const weights: Split["weights"] = new Map(parts.map((p) => [p.id, { value: null, source: "unknown" as WeightSource }]));
  const issues: Issue[] = [];
  const assumptions: Assumption[] = [];
  const set = (id: string, value: number | null, source: WeightSource) => weights.set(id, { value, source });
  const out = () => ({ weights, issues, assumptions });
  if (!parts.length) return out();
  if (parts.length === 1 && parts[0].manual == null) {
    // Whatever its rule is, a parent with one component is that component.
    set(parts[0].id, 1, parts[0].graded || level === "category" ? "moodle" : "inferred");
    return out();
  }

  const typed = parts.filter((p) => p.manual != null);
  const graded = parts.filter((p) => p.graded);
  const pending = parts.filter((p) => !p.graded);
  const ratios = graded.filter((p) => p.ratio != null);
  const hasRatios = graded.length > 0 && ratios.length === graded.length && sum(ratios.map((p) => p.ratio!)) > 0;

  // ── 1. the student typed something
  if (typed.length) {
    const total = sum(typed.map((p) => p.manual!)) / 100;
    for (const p of typed) set(p.id, p.manual! / 100, "manual");
    let rest = parts.filter((p) => p.manual == null);
    // Typed weights that already make 100 % leave nothing for a loose ungraded activity.
    if (rest.length && near(total, 1) && rest.every((p) => !p.graded || p.loose || !p.ratio)) {
      for (const p of rest) set(p.id, 0, "inferred");
      rest = [];
    }
    if (!rest.length) {
      if (!near(total, 1)) issues.push({ code: "manual_sum", blocking: true, target, values: { sum: Math.round(total * 1000) / 10 } });
    } else if (hasRatios) {
      // One typed weight on a graded component fixes the scale of all the graded ones…
      const anchors = typed.filter((p) => p.graded && (p.ratio ?? 0) > 0);
      const pendingUntyped = pending.filter((p) => p.manual == null);
      let scale: number | null = null;
      if (anchors.length) scale = sum(anchors.map((p) => p.manual! / 100)) / sum(anchors.map((p) => p.ratio!));
      // …and typing every pending one leaves the rest for them.
      else if (!pendingUntyped.length) scale = 1 - sum(pending.map((p) => p.manual! / 100));
      if (scale != null) for (const p of rest.filter((p) => p.graded)) set(p.id, p.ratio! * scale, "inferred");
      if (scale != null) spread(pendingUntyped);
      else issues.push({ code: "weights_missing", blocking: true, target, values: { count: pendingUntyped.length } });
    } else if (rest.length === 1) spread(rest);
    else issues.push({ code: graded.length ? "weights_hidden" : "weights_missing", blocking: true, target, values: { count: rest.length } });

    if (hasRatios && typed.filter((p) => p.graded).length > 1) {
      const both = typed.filter((p) => p.graded && p.ratio != null);
      const m = sum(both.map((p) => p.manual!));
      const r = sum(both.map((p) => p.ratio!));
      if (m > 0 && r > 0 && both.some((p) => !near(p.manual! / m, p.ratio! / r, 0.02))) issues.push({ code: "manual_vs_moodle", blocking: false, target });
    }
    return out();
  }

  // ── 2. Moodle weighed everything: nothing is pending, or blanks already count as zeros
  const blanksCount = pending.some((p) => (p.ratio ?? 0) > 0);
  if (hasRatios && (!pending.length || blanksCount || ended)) {
    for (const p of parts) set(p.id, p.ratio ?? 0, "moodle");
    return out();
  }

  // ── 3. the course level is never guessed
  if (level === "course") {
    issues.push(
      hasRatios
        ? { code: "weights_missing", blocking: true, values: { count: pending.length } }
        : { code: graded.length ? "weights_hidden" : "weights_missing", blocking: true, values: { count: parts.length } },
    );
    return out();
  }

  // ── 4. inside a category: read the teacher's rule from the graded ones
  const equal = hasRatios && ratios.every((p) => near(p.ratio!, 1 / ratios.length, 1e-3));
  const maxima = sum(ratios.map((p) => p.max));
  const natural = hasRatios && ratios.length > 1 && !equal && ratios.every((p) => near(p.ratio!, p.max / maxima, 1e-3));
  if (natural) {
    const all = sum(parts.map((p) => p.max));
    for (const p of parts) set(p.id, p.max / all, "inferred");
    assumptions.push({ code: "natural_split", target });
  } else if (!hasRatios || equal) {
    // Two equal grades with the same maximum fit both rules unless the rest differs too.
    const backed = ratios.length > 1 && (new Set(ratios.map((p) => p.max)).size > 1 || parts.every((p) => p.max === ratios[0].max));
    for (const p of parts) set(p.id, 1 / parts.length, backed ? "inferred" : "assumed");
    if (graded.length) assumptions.push({ code: backed ? "equal_split" : "equal_split_guess", target });
  } else issues.push({ code: "inner_unknown", blocking: true, target });
  return out();

  /** What is left of the parent, for components we know nothing about. */
  function spread(ids: Part[]) {
    if (!ids.length) {
      const total = sum([...weights.values()].map((w) => w.value ?? 0));
      if (!near(total, 1, 0.011)) issues.push({ code: "manual_sum", blocking: true, target, values: { sum: Math.round(total * 1000) / 10 } });
      return;
    }
    const known = sum(parts.filter((p) => !ids.includes(p)).map((p) => weights.get(p.id)!.value ?? 0));
    const left = 1 - known;
    if (left < -0.011) {
      issues.push({ code: "manual_sum", blocking: true, target, values: { sum: Math.round(known * 1000) / 10 } });
      return;
    }
    // The total they share is exact even if the way they split it isn't.
    for (const p of ids) set(p.id, Math.max(0, left) / ids.length, ids.length === 1 ? "inferred" : "assumed");
    if (ids.length > 1 && left > TOL) assumptions.push({ code: "pool_split", target, count: ids.length });
  }
}

// ───────────────────────────────────────────────────────────── the tree

export function resolveCourse(book: Gradebook, overrides: CourseOverrides = {}, base: GradePolicy = DEFAULT_POLICY, now = Date.now()): ResolvedCourse {
  const policy = policyFor(base, overrides.policy);
  const phase = phaseOf(book, now);
  const ended = phase === "ended";
  const issues: Issue[] = [];
  const assumptions: Assumption[] = [];
  let linear = true;
  let outgrown = false;

  const leaf = (item: GradeItem): ResolvedItem => {
    const state = stateOf(item, overrides, phase, now);
    return {
      kind: "item",
      id: item.id,
      name: item.name,
      state,
      score: state === "graded" ? item.score : state === "closed" ? 0 : null,
      zeroAssumed: state === "closed",
      local: null,
      weight: null,
      source: "unknown",
      extra: item.weightStatus === "extra",
      dropped: item.weightStatus === "dropped",
      running: state === "graded" && !ended && RUNNING.has(item.module),
      dueAt: item.dueAt ?? item.closesAt,
      item,
      retakeTo: state === "graded" ? retakeTo(item, now, phase) : null,
    };
  };

  const planned = (id: string, name: string, dueAt: number | null = null): ResolvedItem => ({
    kind: "item", id, name, state: "planned", score: null, zeroAssumed: false, local: null, weight: null, source: "unknown",
    extra: false, dropped: false, running: false, dueAt, item: null, retakeTo: null,
  });

  const build = (category: GradeCategory): ResolvedCategory => {
    const children: ResolvedNode[] = [
      ...book.categories.filter((c) => c.parentId === category.id).map(build),
      ...book.items.filter((i) => i.categoryId === category.id).map(leaf),
    ];
    if (!ended) {
      for (const p of overrides.planned ?? []) if (p.categoryId === category.id) children.push(planned(p.id, p.name, p.dueAt));
      // The plan counts every activity the category has, also the ones that end up excluded.
      const present = children.length;
      const expected = overrides.expected?.[category.id] ?? 0;
      for (let i = present + 1; i <= Math.min(expected, present + 40); i++) children.push(planned(`${category.id}:next:${i}`, `${category.name} #${i}`));
      if (children.every((c) => c.kind === "item" && c.state === "excluded")) children.push(planned(`${category.id}:next:1`, category.name));
      if (overrides.complete && expected && present > expected) {
        outgrown = true;
        issues.push({ code: "plan_outgrown", blocking: false, target: category.id, values: { planned: expected, published: present } });
      }
    }

    const base = children.filter((c) => c.kind === "category" || (c.state !== "excluded" && !c.extra));
    const dropLowest = base.filter((c) => c.kind === "item" && c.dropped).length;
    const parts = base.map((c) => part(c, c.kind === "item" ? overrides.itemWeights?.[c.id] : overrides.weights?.[c.id]));
    const kept = dropLowest
      ? // With a dropped score the shares depend on the result: start from equal ones.
        { weights: new Map(parts.map((p) => [p.id, { value: 1 / parts.length, source: "inferred" as WeightSource }])), issues: [], assumptions: [{ code: "drop_lowest" as const, target: category.id, count: dropLowest }] }
      : split(parts, "category", ended, category.id);
    issues.push(...kept.issues);
    assumptions.push(...kept.assumptions);
    for (const c of children) {
      const w = kept.weights.get(c.id);
      if (w) Object.assign(c, { local: w.value, source: w.source });
      else if (c.kind === "item" && c.extra) {
        Object.assign(c, { local: c.item?.weight ?? null, source: c.item?.weight != null ? "moodle" : "unknown" });
        linear = false;
        assumptions.push({ code: "extra_credit", target: c.id });
      } else Object.assign(c, { local: 0, source: "moodle" });
    }
    if (dropLowest) linear = false;
    return { kind: "category", id: category.id, name: category.name, local: null, weight: null, source: "unknown", children, dropLowest, category };
  };

  /** A component as the weight solver sees it. */
  function part(node: ResolvedNode, typed?: number): Part {
    const manual = typeof typed === "number" && Number.isFinite(typed) ? typed : null;
    if (node.kind === "item") {
      return { id: node.id, ratio: node.item?.weight ?? null, graded: node.item?.score != null, max: node.item ? node.item.max - node.item.min : 100, manual, loose: true };
    }
    return { id: node.id, ratio: node.category.weight, graded: node.category.score != null || hasGrade(node), max: 100, manual, loose: false };
  }

  const roots: ResolvedNode[] = [
    ...book.categories.filter((c) => c.parentId == null).map(build),
    ...book.items.filter((i) => i.categoryId == null).map(leaf),
    ...(ended ? [] : (overrides.planned ?? []).filter((p) => p.categoryId == null).map((p) => planned(p.id, p.name, p.dueAt))),
  ];

  // Once a course is over, a category nobody was graded in never counted.
  const counted = roots.filter((r) => (r.kind === "category" ? !ended || hasGrade(r) || r.category.score != null : r.state !== "excluded" && !r.extra));
  const plannedWeight = new Map((overrides.planned ?? []).map((p) => [p.id, p.weight]));
  // A gradebook without categories follows the same rules as the inside of one.
  const level = book.categories.length ? "course" : "category";
  const top = split(counted.map((r) => part(r, overrides.weights?.[r.id] ?? plannedWeight.get(r.id) ?? undefined)), level, ended);
  issues.push(...top.issues);
  assumptions.push(...top.assumptions);
  for (const r of roots) {
    const w = top.weights.get(r.id);
    if (w) Object.assign(r, { local: w.value, source: w.source });
    else if (r.kind === "item" && r.extra) {
      Object.assign(r, { local: r.item?.weight ?? null, source: r.item?.weight != null ? "moodle" : "unknown" });
      linear = false;
      assumptions.push({ code: "extra_credit", target: r.id });
    } else Object.assign(r, { local: 0, source: "moodle" });
    spreadDown(r, r.local);
  }

  if (!counted.length) issues.push({ code: "empty", blocking: true });

  if (proportionsMoved(book, overrides.seen)) issues.push({ code: "moodle_changed", blocking: false });

  const leaves = flatten(roots);
  const closed = leaves.filter((l) => l.state === "closed" && (l.weight ?? 1) > 0).length;
  if (closed) assumptions.push({ code: "closed_zero", count: closed });
  const undated = leaves.filter((l) => l.state === "unknown" && (l.weight ?? 1) > 0).length;
  if (undated) assumptions.push({ code: "undated", count: undated });
  if (leaves.some((l) => l.running)) assumptions.push({ code: "running" });
  const complete = phase !== "active" || (overrides.complete === true && !outgrown);
  if (!complete) assumptions.push({ code: "no_more_items" });

  return { courseId: book.courseId, book, overrides, policy, phase, roots, issues, assumptions, linear, complete };
}

/**
 * Whether Moodle's proportions changed since the student typed their weights. The raw
 * numbers move by themselves as grades arrive, so only the ratio between components that
 * were weighed both times says anything.
 */
function proportionsMoved(book: Gradebook, seen?: Record<string, number>): boolean {
  const both = book.categories.filter((c) => (c.weight ?? 0) > 0 && (seen?.[c.id] ?? 0) > 0);
  if (both.length < 2) return false;
  const before = sum(both.map((c) => seen![c.id]));
  const now = sum(both.map((c) => c.weight!));
  return both.some((c) => !near(seen![c.id] / before, c.weight! / now, 0.02));
}

function hasGrade(node: ResolvedNode): boolean {
  return node.kind === "item" ? node.state === "graded" : node.children.some(hasGrade);
}

function spreadDown(node: ResolvedNode, weight: number | null) {
  node.weight = weight;
  if (node.kind !== "category") return;
  for (const c of node.children) spreadDown(c, weight == null || c.local == null ? null : weight * c.local);
}

export const flatten = (nodes: ResolvedNode[]): ResolvedItem[] => nodes.flatMap((n) => (n.kind === "item" ? [n] : flatten(n.children)));

/**
 * Whole-number weights that match Moodle's proportions, as a starting point the student
 * must confirm: 0.4 and 0.6 with one category to come → 20, 30 and 50, 30, 45 and 25…
 * Returns the options, most room for the pending part first.
 */
export function weightOptions(course: ResolvedCourse): Record<string, number>[] {
  const comps = course.roots.filter((r) => r.kind === "category" || r.state !== "excluded");
  const rated = comps.filter((r): r is ResolvedCategory => r.kind === "category" && (r.category.weight ?? 0) > 0);
  const pending = comps.filter((r) => !rated.includes(r as ResolvedCategory));
  if (!rated.length || pending.length !== 1) return [];
  const out: Record<string, number>[] = [];
  for (let left = 60; left >= 10; left -= 5) {
    const shares = rated.map((r) => r.category.weight! * (100 - left));
    if (shares.every((s) => Math.abs(s / 5 - Math.round(s / 5)) < 0.02 && s >= 5)) {
      out.push(Object.fromEntries([...rated.map((r, i) => [r.id, Math.round(shares[i])] as const), [pending[0].id, left] as const]));
    }
  }
  return out;
}
