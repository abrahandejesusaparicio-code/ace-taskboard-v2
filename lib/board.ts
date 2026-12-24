// The board's order and what dragging a card does to it. No React here, so it can be tested.

import type { ReorderUpdate } from "./useTasks.ts";
import type { Priority, Task } from "./types.ts";
import { taskDue } from "./when.ts";

/** mine = the order you drag them into; the rest are computed. */
export type Sort = "mine" | "due" | "weight" | "impact";
export const SORTS: Sort[] = ["mine", "due", "weight", "impact"];

export interface Standing {
  /** Final-grade points it can still add. */
  points: number | null;
  /** Urgency × weight × how much the course needs it. */
  score: number;
}

const byPosition = (a: Task, b: Task) => a.position - b.position || a.created_at.localeCompare(b.created_at);
const byDue = (a: Task, b: Task) => (taskDue(a) ?? Infinity) - (taskDue(b) ?? Infinity) || byPosition(a, b);

export function sorter(sort: Sort, standing: (t: Task) => Standing): (a: Task, b: Task) => number {
  if (sort === "due") return byDue;
  // Unknown weights go last: they are never treated as zero or as an average.
  if (sort === "weight") return (a, b) => (standing(b).points ?? -1) - (standing(a).points ?? -1) || byDue(a, b);
  if (sort === "impact") return (a, b) => standing(b).score - standing(a).score || byDue(a, b);
  return byPosition;
}

/**
 * Puts a task in a column, just before another one (or at the end), and returns the rows
 * that changed. It works on the whole column, so cards hidden by a filter keep their place.
 */
export function place(all: Task[], id: string, to: Priority, before: string | null): ReorderUpdate[] {
  const moved = all.find((t) => t.id === id);
  if (!moved) return [];
  const column = all.filter((t) => t.priority === to && t.id !== id).sort(byPosition);
  const at = before ? column.findIndex((t) => t.id === before) : -1;
  column.splice(at < 0 ? column.length : at, 0, moved);
  return column.flatMap((t, position) => (t.priority !== to || t.position !== position ? [{ id: t.id, priority: to, position }] : []));
}

export type Bucket = "late" | "soon" | "week" | "later" | "undated";
export const BUCKETS: Bucket[] = ["late", "soon", "week", "later", "undated"];

/** Late, today or tomorrow, within a week, later, no date. By calendar day. */
export function bucketOf(dueAt: number | null, now: number): Bucket {
  if (dueAt == null) return "undated";
  if (dueAt < now) return "late";
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const days = Math.floor((dueAt - midnight.getTime()) / 86_400_000);
  return days <= 1 ? "soon" : days < 7 ? "week" : "later";
}
