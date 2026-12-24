// What there is to do, from both sides at once: the board's tasks and the gradebook's
// opportunities, joined where they are the same thing.

import type { Analysis } from "../grades/analyze.ts";
import { prioritize, type Priority as Rank } from "../grades/priority.ts";
import type { ItemState, ResolvedItem } from "../grades/types.ts";
import type { Task } from "../types.ts";
import { taskDue } from "../when.ts";
import type { ItemLink } from "./link.ts";

export interface CourseLike {
  id: number;
  a: Analysis;
}

export interface Work<C extends CourseLike = CourseLike> {
  key: string;
  title: string;
  task: Task | null;
  course: C | null;
  item: ResolvedItem | null;
  state: ItemState | null;
  dueAt: number | null;
  /** Final-grade points it can still add. null when it isn't graded or its weight is unknown. */
  points: number | null;
  /** Score needed here if the rest goes as projected. */
  needed: number | null;
  skippable: boolean;
  /** Moodle's work from a course that ended: there is no longer anywhere to hand it in. */
  over: boolean;
  rank: Rank;
}

/** Nothing left to do about it: done on the board, already in Moodle, or its course is over. */
export const isSettled = (w: Work) => !!w.task?.completed || w.over || w.state === "submitted" || w.state === "graded" || w.state === "excluded";

const ended = (c: CourseLike) => c.a.final != null || c.a.course.phase === "ended";

/** Everything about one task that its course knows. */
export function describeTask<C extends CourseLike>(task: Task, link: ItemLink | null, courses: Map<number, C>, now: number): Work<C> {
  const course = link ? (courses.get(link.courseId) ?? null) : null;
  const chance = course?.a.opportunities.find((o) => o.item.id === link!.itemId) ?? null;
  const item = chance?.item ?? (course && link!.itemId ? findItem(course, link!.itemId) : null);
  const dueAt = taskDue(task) ?? item?.dueAt ?? null;
  const closed = !!course && ended(course);
  const points = chance?.points ?? null;
  return {
    key: task.id, title: task.title, task, course, item, state: item?.state ?? null, dueAt, points,
    needed: chance?.needed ?? null, skippable: chance?.skippable ?? false,
    // A make-up exam can still be due after the course closed.
    over: closed && !!(task.external_id || item) && !(dueAt != null && dueAt > now),
    rank: prioritize({ dueAt, points, status: closed ? null : (course?.a.status ?? null) }, now),
  };
}

function findItem(course: CourseLike, id: string): ResolvedItem | null {
  const walk = (nodes: Analysis["course"]["roots"]): ResolvedItem | null => {
    for (const n of nodes) {
      const hit = n.kind === "item" ? (n.id === id ? n : null) : walk(n.children);
      if (hit) return hit;
    }
    return null;
  };
  return walk(course.a.course.roots);
}

/**
 * Open work, most worthwhile first. Work Moodle lists without a task on the board (an exam
 * in class, for example) is included; what isn't published yet is not something to do.
 */
export function openWork<C extends CourseLike>(tasks: Task[], link: (t: Task) => ItemLink | null, courses: C[], now: number): Work<C>[] {
  const byId = new Map(courses.map((c) => [c.id, c]));
  const out: Work<C>[] = [];
  const covered = new Set<string>();
  for (const task of tasks) {
    const l = link(task);
    if (l?.itemId) covered.add(`${l.courseId} ${l.itemId}`);
    const work = describeTask(task, l, byId, now);
    if (!isSettled(work)) out.push(work);
  }
  for (const course of courses) {
    if (ended(course)) continue;
    for (const o of course.a.opportunities) {
      const { item } = o;
      if (covered.has(`${course.id} ${item.id}`) || !["open", "upcoming", "late"].includes(item.state)) continue;
      out.push({
        key: `item:${item.id}`, title: item.name, task: null, course, item, state: item.state, dueAt: item.dueAt, points: o.points, needed: o.needed, skippable: o.skippable, over: false,
        rank: prioritize({ dueAt: item.dueAt, points: o.points, status: course.a.status }, now),
      });
    }
  }
  return out.sort((a, b) => b.rank.score - a.rank.score);
}
