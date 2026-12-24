// What changed between two syncs, and how a course got to where it is.

import { analyze, currentAverage, evaluate } from "./analyze.ts";
import { flatten, resolveCourse } from "./resolve.ts";
import type { CourseOverrides, CourseStatus, Gradebook, GradePolicy, ResolvedCourse, ResolvedNode } from "./types.ts";

export type ChangeKind =
  | "graded"
  | "regraded"
  | "ungraded"
  | "item_added"
  | "item_removed"
  | "due_changed"
  | "weights_changed"
  | "status_changed"
  | "course_added";

export interface Change {
  id: string;
  at: number;
  kind: ChangeKind;
  courseId: number;
  courseName: string;
  itemId?: string;
  itemName?: string;
  from?: number | string | null;
  to?: number | string | null;
  /** Final-grade points behind it, when the weight is known. */
  points?: number | null;
}

const moved = (a: number | null, b: number | null) => (a == null || b == null ? a !== b : Math.abs(a - b) > 0.005);

/**
 * Compares two successful reads of the same course. A failed read never gets here, so a
 * missing item means Moodle really stopped listing it (deleted or hidden), not an outage.
 */
export function diffBooks(before: Gradebook, after: Gradebook, at: number): Change[] {
  const out: Change[] = [];
  const add = (kind: ChangeKind, extra: Partial<Change> = {}) =>
    out.push({ id: `${after.courseId}:${kind}:${extra.itemId ?? ""}:${at}`, at, kind, courseId: after.courseId, courseName: after.name, ...extra });
  const old = new Map(before.items.map((i) => [i.id, i]));
  for (const item of after.items) {
    const was = old.get(item.id);
    old.delete(item.id);
    const base = { itemId: item.id, itemName: item.name };
    if (!was) {
      add("item_added", { ...base, to: item.dueAt });
      if (item.score != null) add("graded", { ...base, from: null, to: item.score });
      continue;
    }
    if (moved(was.score, item.score)) add(was.score == null ? "graded" : item.score == null ? "ungraded" : "regraded", { ...base, from: was.score, to: item.score });
    // Dates are only compared when both reads had them: a skipped activity read isn't a change.
    if (was.dueAt && item.dueAt && was.dueAt !== item.dueAt) add("due_changed", { ...base, from: was.dueAt, to: item.dueAt });
  }
  for (const gone of old.values()) add("item_removed", { itemId: gone.id, itemName: gone.name, from: gone.score });
  const both = after.categories.flatMap((c) => {
    const was = before.categories.find((x) => x.id === c.id);
    return was?.weight && c.weight ? [{ was: was.weight, is: c.weight }] : [];
  });
  const a = both.reduce((s, x) => s + x.was, 0);
  const b = both.reduce((s, x) => s + x.is, 0);
  if (both.length > 1 && both.some((x) => Math.abs(x.was / a - x.is / b) > 0.02)) add("weights_changed");
  return out;
}

export interface CourseDiff {
  changes: Change[];
  status: { from: CourseStatus; to: CourseStatus } | null;
}

/** diffBooks plus what it means: points per grade, and whether the verdict moved. */
export function diffCourse(before: Gradebook, after: Gradebook, overrides: CourseOverrides, policy: GradePolicy, at: number): CourseDiff {
  const resolved = resolveCourse(after, overrides, policy, at);
  const weight = new Map(flatten(resolved.roots).map((l) => [l.id, l.weight]));
  const changes = diffBooks(before, after, at).map((c) => {
    const w = c.itemId ? weight.get(c.itemId) : null;
    return (c.kind === "graded" || c.kind === "regraded") && w != null ? { ...c, points: w * (Number(c.to) - (c.kind === "regraded" ? Number(c.from) : 0)) } : c;
  });
  // Both sides are judged at the same moment, so time passing alone is not "news".
  const from = analyze(resolveCourse(before, overrides, policy, at)).status;
  const to = analyze(resolved).status;
  if (from === to) return { changes, status: null };
  if (changes.length) changes.push({ id: `${after.courseId}:status_changed::${at}`, at, kind: "status_changed", courseId: after.courseId, courseName: after.name, from, to });
  return { changes, status: { from, to } };
}

export interface TimelinePoint {
  at: number;
  worst: number;
  best: number;
  current: number | null;
  /** Grades that arrived at this point. */
  items: { id: string; name: string; score: number }[];
}

/**
 * Replays the course grade by grade: with nothing graded the final can be anything from 0
 * to 100, and every grade narrows it. Uses the dates Moodle keeps, or the first time we
 * saw the grade when that is earlier (teachers often re-save everything at the end).
 */
export function timeline(course: ResolvedCourse, seenAt: Record<string, number> = {}): TimelinePoint[] {
  if (course.issues.some((i) => i.blocking)) return [];
  const graded = flatten(course.roots).filter((l) => l.state === "graded" && l.item?.gradedAt && (l.weight ?? 0) > 0);
  if (!graded.length) return [];
  const when = (id: string, at: number) => Math.min(at, seenAt[id] ?? Infinity);
  const day = (at: number) => new Date(at - 5 * 3_600_000).toISOString().slice(0, 10);
  const groups = new Map<string, { at: number; items: typeof graded }>();
  for (const l of [...graded].sort((a, b) => when(a.id, a.item!.gradedAt!) - when(b.id, b.item!.gradedAt!))) {
    const at = when(l.id, l.item!.gradedAt!);
    const g = groups.get(day(at)) ?? { at, items: [] };
    groups.set(day(at), { at: Math.max(g.at, at), items: [...g.items, l] });
  }
  const hiddenUntil = (nodes: ResolvedNode[], known: Set<string>): ResolvedNode[] =>
    nodes.map((n) => {
      if (n.kind === "category") return { ...n, category: { ...n.category, score: null }, children: hiddenUntil(n.children, known) };
      // Closed work was still open at some point; without its date, it counts from the start.
      return n.state === "graded" && !known.has(n.id) ? { ...n, state: "open", score: null } : n;
    });
  const known = new Set(flatten(course.roots).filter((l) => l.state === "graded" && !graded.includes(l)).map((l) => l.id));
  const first = [...groups.values()][0].at;
  const start = Math.min(course.book.startsAt ?? first, first - 86_400_000);
  const at0 = { ...course, roots: hiddenUntil(course.roots, known) };
  const out: TimelinePoint[] = [{ at: start, worst: evaluate(at0, () => 0), best: evaluate(at0, () => 100), current: null, items: [] }];
  for (const g of groups.values()) {
    for (const l of g.items) known.add(l.id);
    const c = { ...course, roots: hiddenUntil(course.roots, known) };
    out.push({
      at: g.at, worst: evaluate(c, () => 0), best: evaluate(c, () => 100), current: currentAverage(c.roots),
      items: g.items.map((l) => ({ id: l.id, name: l.name, score: l.score! })),
    });
  }
  return out;
}
