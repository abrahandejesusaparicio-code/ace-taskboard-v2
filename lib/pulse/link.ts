// Ties the three descriptions of the same thing together: the board's task, Moodle's
// activity and the subject. The board already names its Moodle tasks by course code and
// title, so nothing has to be typed twice.

import { courseName } from "../grades/moodle.ts";
import type { Gradebook } from "../grades/types.ts";
import { deadlines, type Assignment } from "../moodle/assignments.ts";
import { cmidOf, externalId, externalIds, normalizeTitle } from "../sorter/moodle.ts";
import { panamaDue } from "../sorter/moodleSource.ts";

export interface ItemLink {
  courseId: number;
  /** null when the course is known but this isn't one of its graded activities. */
  itemId: string | null;
  /** The activity's number in Moodle, when it is known. */
  cmid: number | null;
}

interface TaskLike {
  title: string;
  external_id?: string | null;
  subject_id: string | null;
  due_date?: string | null;
  due_time?: string | null;
}
interface Named {
  id: string;
  name: string;
}
interface Scheduled {
  code: string;
  name: string;
}

export const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();

/** The board's subject for a gradebook: same name, or the name its code has in the schedule. */
export function subjectFor<S extends Named>(book: Pick<Gradebook, "name" | "code">, subjects: S[], schedule: Scheduled[]): S | null {
  const key = (name: string) => fold(courseName(name));
  const names = new Set([key(book.name), ...schedule.filter((c) => c.code === book.code).map((c) => key(c.name))]);
  return subjects.find((s) => names.has(key(s.name))) ?? null;
}

interface Entry extends ItemLink {
  title: string;
  dueAt: number | null;
  /** The sync puts these on the board; a forum or a grade typed by the teacher, no. */
  synced: boolean;
}

/** Everything a course has: what is in its gradebook and the assignments that aren't. */
function entries(book: Gradebook, assignments: Assignment[]): Entry[] {
  const { courseId } = book;
  const graded = new Set(book.items.map((i) => i.cmid));
  return [
    ...book.items.map((i) => ({ courseId, itemId: i.id, cmid: i.cmid, title: i.name, dueAt: i.dueAt, synced: i.module === "assign" || i.module === "quiz" })),
    ...assignments.filter((a) => a.courseId === courseId && !graded.has(a.cmid)).map((a) => ({ courseId, itemId: null, cmid: a.cmid, title: a.title, dueAt: deadlines(a).dueAt, synced: true })),
  ].sort((x, y) => Number(y.synced) - Number(x.synced) || (x.cmid ?? Infinity) - (y.cmid ?? Infinity));
}

/** What the sync calls this activity on the board. */
export function boardKey(book: Gradebook, { cmid, title }: { cmid: number | null; title: string }, assignments: Assignment[]): string {
  const course = { code: book.code };
  const known = entries(book, assignments).filter((e) => e.synced && e.cmid != null);
  return (cmid != null && externalIds(known.map((e) => ({ cmid: e.cmid!, title: e.title, course }))).get(cmid)) || externalId(course, title);
}

/** A course taken twice has the same code both times: the latest one goes first. */
const newestFirst = (books: Gradebook[]) => [...books].sort((a, b) => (b.startsAt ?? 0) - (a.startsAt ?? 0));

export function linker(books: Gradebook[], subjects: Named[], schedule: Scheduled[], assignments: Assignment[] = []): (task: TaskLike) => ItemLink | null {
  const byCmid = new Map<number, Entry>();
  const byKey = new Map<string, Entry[]>();
  const bySubject = new Map<string, Entry[]>();
  /** The course alone, by its code and by its subject. */
  const courseOf = new Map<string, ItemLink>();
  const add = (map: Map<string, Entry[]>, key: string, e: Entry) => map.set(key, [...(map.get(key) ?? []), e]);
  for (const book of newestFirst(books)) {
    const subject = subjectFor(book, subjects, schedule);
    for (const id of [book.code, subject?.id]) if (id && !courseOf.has(id)) courseOf.set(id, { courseId: book.courseId, itemId: null, cmid: null });
    for (const e of entries(book, assignments)) {
      if (e.cmid != null) byCmid.set(e.cmid, e);
      add(byKey, externalId({ code: book.code }, e.title), e);
      if (subject) add(bySubject, `${subject.id} ${normalizeTitle(e.title)}`, e);
    }
  }
  const onTime = (e: Entry, t: TaskLike) => {
    const due = e.dueAt == null ? null : panamaDue(e.dueAt / 1000);
    return !!due && due.date === t.due_date && (!t.due_time || due.time === t.due_time);
  };
  /** Typed by hand there is only the title: with two of them, only the date can tell. */
  const typed = (t: TaskLike) => {
    const all = bySubject.get(`${t.subject_id} ${normalizeTitle(t.title)}`) ?? [];
    const latest = all.filter((e) => e.courseId === all[0].courseId);
    const same = latest.length > 1 ? latest.filter((e) => onTime(e, t)) : latest;
    return same.length === 1 ? same[0] : undefined;
  };
  return (task) => {
    const [, code] = task.external_id?.split(":") ?? [];
    const cmid = cmidOf(task.external_id);
    const named = cmid != null || !task.external_id ? [] : (byKey.get(task.external_id) ?? []);
    const found =
      (cmid != null && byCmid.get(cmid)) ||
      (named.length > 1 && named.find((e) => onTime(e, task))) ||
      named[0] ||
      (task.subject_id && !task.external_id && typed(task)) ||
      (code && courseOf.get(code)) ||
      (task.subject_id && courseOf.get(task.subject_id)) ||
      null;
    return found && { courseId: found.courseId, itemId: found.itemId, cmid: found.cmid };
  };
}
