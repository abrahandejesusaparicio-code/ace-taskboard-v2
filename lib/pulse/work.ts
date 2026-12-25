// What there is to do, from both sides at once: the board's tasks and the gradebook's
// opportunities, joined where they are the same thing.

import type { Analysis } from "../grades/analyze.ts";
import { prioritize, type Priority as Rank } from "../grades/priority.ts";
import { isExam } from "../grades/exam.ts";
import type { ItemState, ResolvedItem } from "../grades/types.ts";
import { assignmentState, deadlines, type Assignment, type AssignmentState } from "../moodle/assignments.ts";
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
  /** The activity's number in Moodle, when it is known. */
  cmid: number | null;
  state: ItemState | null;
  /** How it stands as an assignment, which says more: a draft, for example. */
  handin: AssignmentState | null;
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

/** An exam already taken: nothing was handed in here, and only the grade is missing. */
export const onlyGrade = (w: Work) => w.state === "submitted" && (w.handin ? w.handin === "taken" : isExam(w.title));

/** An assignment says how it stands even when it isn't in the gradebook. */
const STANDS: Partial<Record<AssignmentState, ItemState>> = { soon: "upcoming", open: "open", draft: "open", reopened: "open", late: "late", submitted: "submitted", taken: "submitted", graded: "graded", closed: "closed" };
type Assignments = Record<string, Assignment>;
const handin = (cmid: number | null | undefined, item: ResolvedItem | null, assignments: Assignments, now: number) => {
  const a = cmid == null ? null : assignments[cmid];
  return a ? assignmentState(a, now, item?.state === "graded") : null;
};

const ended = (c: CourseLike) => c.a.final != null || c.a.course.phase === "ended";

/** Everything about one task that its course knows. */
export function describeTask<C extends CourseLike>(task: Task, link: ItemLink | null, courses: Map<number, C>, now: number, assignments: Assignments = {}): Work<C> {
  const course = link ? (courses.get(link.courseId) ?? null) : null;
  const chance = course?.a.opportunities.find((o) => o.item.id === link!.itemId) ?? null;
  const item = chance?.item ?? (course && link!.itemId ? findItem(course, (i) => i.id === link!.itemId) : null);
  const stands = handin(link?.cmid, item, assignments, now);
  const dueAt = taskDue(task) ?? item?.dueAt ?? null;
  const closed = !!course && ended(course);
  const points = chance?.points ?? null;
  return {
    key: task.id, title: task.title, task, course, item, cmid: link?.cmid ?? null, dueAt, points,
    state: item?.state ?? (stands && STANDS[stands]) ?? null, handin: stands,
    needed: chance?.needed ?? null, skippable: chance?.skippable ?? false,
    // A make-up exam can still be due after the course closed.
    over: closed && !!(task.external_id || item) && !(dueAt != null && dueAt > now),
    rank: prioritize({ dueAt, points, status: closed ? null : (course?.a.status ?? null) }, now),
  };
}

export function findItem(course: CourseLike, is: (i: ResolvedItem) => boolean): ResolvedItem | null {
  const walk = (nodes: Analysis["course"]["roots"]): ResolvedItem | null => {
    for (const n of nodes) {
      const hit = n.kind === "item" ? (is(n) ? n : null) : walk(n.children);
      if (hit) return hit;
    }
    return null;
  };
  return walk(course.a.course.roots);
}

/** The same for a graded activity that isn't on the board. */
export function describeItem<C extends CourseLike>(course: C, item: ResolvedItem, now: number, assignments: Assignments = {}): Work<C> {
  const chance = course.a.opportunities.find((o) => o.item.id === item.id);
  const { state, dueAt } = item;
  const points = chance?.points ?? null;
  const cmid = item.item?.cmid ?? null;
  return {
    key: `item:${item.id}`, title: item.name, task: null, course, item, cmid, state, handin: handin(cmid, item, assignments, now), dueAt, points, needed: chance?.needed ?? null, skippable: chance?.skippable ?? false, over: ended(course),
    rank: prioritize({ dueAt, points, status: ended(course) ? null : course.a.status }, now),
  };
}

/** The same for an assignment that is neither on the board nor in the gradebook. */
function describeAssignment<C extends CourseLike>(a: Assignment, course: C | null, now: number): Work<C> {
  const { dueAt } = deadlines(a);
  const over = !!course && ended(course);
  const stands = assignmentState(a, now);
  return {
    key: `cmid:${a.cmid}`, title: a.title, task: null, course, item: null, cmid: a.cmid, state: STANDS[stands] ?? null, handin: stands, dueAt, points: null, needed: null, skippable: false, over,
    rank: prioritize({ dueAt, points: null, status: over ? null : (course?.a.status ?? null) }, now),
  };
}

/** Everything known about one assignment, wherever it is. */
export function workOf<C extends CourseLike>(a: Assignment, tasks: Task[], link: (t: Task) => ItemLink | null, courses: Map<number, C>, now: number, assignments: Assignments): Work<C> {
  const task = tasks.find((t) => link(t)?.cmid === a.cmid);
  if (task) return describeTask(task, link(task), courses, now, assignments);
  const course = courses.get(a.courseId) ?? null;
  const item = course && findItem(course, (i) => i.item?.cmid === a.cmid);
  return course && item ? describeItem(course, item, now, assignments) : describeAssignment(a, course, now);
}

/** Ways to look for work by how it stands in Moodle. */
export const STAGES = ["todo", "action", "draft", "submitted", "graded", "closed"] as const;
export type Stage = (typeof STAGES)[number];

export function isAt(stage: Stage, w: Work): boolean {
  const stands = (w.handin && STANDS[w.handin]) ?? w.state;
  switch (stage) {
    case "todo": return !w.over && (stands === "open" || stands === "late" || stands === "upcoming");
    // Something is halfway, or its time already passed and it can still be done.
    case "action": return !w.over && (stands === "late" || w.handin === "draft" || w.handin === "reopened");
    case "draft": return w.handin === "draft";
    default: return stands === stage;
  }
}

/**
 * Open work, most worthwhile first. Work Moodle lists without a task on the board (an exam
 * in class, for example) is included; what isn't published yet is not something to do.
 */
export function openWork<C extends CourseLike>(tasks: Task[], link: (t: Task) => ItemLink | null, courses: C[], now: number, assignments: Assignments = {}): Work<C>[] {
  const byId = new Map(courses.map((c) => [c.id, c]));
  const out: Work<C>[] = [];
  const covered = new Set<string>();
  const onBoard = new Set<number>();
  for (const task of tasks) {
    const l = link(task);
    if (l?.itemId) covered.add(`${l.courseId} ${l.itemId}`);
    if (l?.cmid) onBoard.add(l.cmid);
    const work = describeTask(task, l, byId, now, assignments);
    if (!isSettled(work)) out.push(work);
  }
  for (const course of courses) {
    if (ended(course)) continue;
    for (const { item } of course.a.opportunities) {
      if (!covered.has(`${course.id} ${item.id}`) && ["open", "upcoming", "late"].includes(item.state)) out.push(describeItem(course, item, now, assignments));
    }
  }
  // Some assignments carry no grade, and without a date Moodle doesn't announce them either.
  for (const a of Object.values(assignments)) {
    const course = byId.get(a.courseId);
    if (!course || ended(course) || onBoard.has(a.cmid) || findItem(course, (i) => i.item?.cmid === a.cmid)) continue;
    const work = describeAssignment(a, course, now);
    if (work.state === "open" || work.state === "late" || work.state === "upcoming") out.push(work);
  }
  return out.sort((a, b) => b.rank.score - a.rank.score);
}
