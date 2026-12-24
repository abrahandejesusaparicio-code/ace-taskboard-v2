// Ties the three descriptions of the same thing together: the board's task, Moodle's
// grade item and the subject. The board already names its Moodle tasks by course code and
// title, so nothing has to be typed twice.

import { courseName } from "../grades/moodle.ts";
import { externalId, normalizeTitle } from "../sorter/moodle.ts";
import type { Gradebook } from "../grades/types.ts";

export interface ItemLink {
  courseId: number;
  /** null when the course is known but none of its graded activities has that title. */
  itemId: string | null;
}

interface TaskLike {
  title: string;
  external_id?: string | null;
  subject_id: string | null;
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

/** A course taken twice has the same code both times: the latest one wins. */
const oldestFirst = (books: Gradebook[]) => [...books].sort((a, b) => (a.startsAt ?? 0) - (b.startsAt ?? 0));

export function linker(books: Gradebook[], subjects: Named[], schedule: Scheduled[]): (task: TaskLike) => ItemLink | null {
  const byKey = new Map<string, ItemLink>();
  const bySubject = new Map<string, ItemLink | null>();
  /** The course alone, by its code and by its subject. */
  const courseOf = new Map<string, ItemLink>();
  for (const book of oldestFirst(books)) {
    const subject = subjectFor(book, subjects, schedule);
    const whole = { courseId: book.courseId, itemId: null };
    courseOf.set(book.code, whole);
    if (subject) courseOf.set(subject.id, whole);
    for (const item of book.items) {
      const link = { courseId: book.courseId, itemId: item.id };
      byKey.set(externalId({ code: book.code }, item.name), link);
      if (!subject) continue;
      // Two activities with the same name in one course can't be told apart by title.
      const key = `${subject.id} ${normalizeTitle(item.name)}`;
      const other = bySubject.get(key);
      bySubject.set(key, other && other.courseId === book.courseId ? null : link);
    }
  }
  return (task) => {
    const code = task.external_id?.split(":")[1];
    return (
      (task.external_id && byKey.get(task.external_id)) ||
      (task.subject_id && !task.external_id && bySubject.get(`${task.subject_id} ${normalizeTitle(task.title)}`)) ||
      (code && courseOf.get(code)) ||
      (task.subject_id && courseOf.get(task.subject_id)) ||
      null
    );
  };
}
