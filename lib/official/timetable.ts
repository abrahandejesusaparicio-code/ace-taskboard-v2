// Comparing what the university publishes now with what the board had. The university doesn't say which
// term it is showing, so that is worked out from the dates of the Moodle courses.
//
// Three rules hold everywhere: an answer that is empty or cut never erases anything, what the student
// added or changed by hand stays until the university changes that same thing, and a term that ends is
// put away, not deleted.

import { courseName } from "../grades/moodle.ts";
import type { Gradebook } from "../grades/types.ts";
import { parseISODate } from "../dateRange.ts";
import type { Course, DayOfWeek, ScheduleEntry } from "../scheduleTypes.ts";
import type { ClassChange, ClassChangeKind, CourseLink, Kept, OfficialClass, OfficialReading, OfficialRecord } from "./types.ts";

type Book = Pick<Gradebook, "courseId" | "code" | "name" | "term" | "startsAt" | "endsAt">;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** A class that isn't in the answer is believed gone when a later look, at least this far, says the same. */
const SURE = HOUR;
const CHANGES = 60;
const TERMS = 8;

const plain = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
const codeKey = (s: string) => plain(s).replace(/ /g, "");
const nameKey = (s: string) => plain(courseName(s));

export const isRecord = (v: unknown): v is OfficialRecord => typeof v === "object" && v !== null && (v as OfficialRecord).kind === "official" && Array.isArray((v as OfficialRecord).classes);

// ───────────────────────────────────────────────────────────── ids

/** Four numbers out of a text. Two devices that add the same class at once give it the same id, so there is only one. */
function numbers(text: string): number[] {
  return [0x9e3779b9, 0x85ebca6b, 0xc2b2ae35, 0x27d4eb2f].map((seed) => {
    let h = seed;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) ^ (h >>> 13);
    return (h ^ (h >>> 16)) >>> 0;
  });
}
const hex = (text: string) => numbers(text).map((n) => n.toString(16).padStart(8, "0")).join("");

const uuid = (text: string) => hex(text).replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12})$/, "$1-$2-8$3-a$4-$5");

/** `whose`: the board can be shared by people who take the same class, and each one has their own rows. */
function idFor(whose: string, c: OfficialClass, taken: Set<string>): string {
  for (let n = 0; ; n++) {
    const id = uuid(`${whose}|${codeKey(c.code)}|${c.group}|${c.day}|${c.start}|${n}`);
    if (!taken.has(id)) return taken.add(id), id;
  }
}

// ───────────────────────────────────────────────────────────── the term

/** The dates most courses of a term share: now and then one is off by a whole year. */
function datesOf(book: Book, books: Book[]): { startsAt: number | null; endsAt: number | null } {
  const same = book.term ? books.filter((b) => b.term === book.term) : [book];
  const middle = (list: (number | null)[]) => {
    const known = list.filter((x): x is number => !!x).sort((a, b) => a - b);
    return known.length ? known[Math.floor(known.length / 2)] : null;
  };
  return { startsAt: middle(same.map((b) => b.startsAt)), endsAt: middle(same.map((b) => b.endsAt)) };
}

const ended = (l: { endsAt: number | null }, now: number) => l.endsAt != null && l.endsAt < now;
const codesOf = (classes: OfficialClass[]) => [...new Map(classes.map((c) => [c.code, c])).values()];

/** Several courses that could be a subject, and nothing to tell which. */
export interface Doubt {
  code: string;
  options: Book[];
}

/** The Moodle course of each subject, by its code and else by its name. Two that fit equally are left for the student. */
export function linkCourses(classes: OfficialClass[], books: Book[], { now, before, apart = [], not = [] }: { now: number; before?: Record<string, CourseLink>; apart?: string[]; not?: number[] }): { links: Record<string, CourseLink>; doubts: Doubt[] } {
  const links: Record<string, CourseLink> = {};
  const doubts: Doubt[] = [];
  const free = books.filter((b) => !not.includes(b.courseId));
  for (const c of codesOf(classes)) {
    if (apart.includes(c.code)) continue;
    const chosen = before?.[c.code]?.by === "hand" ? before[c.code] : null;
    if (chosen) {
      const book = books.find((b) => b.courseId === chosen.courseId);
      links[c.code] = book ? { ...chosen, term: book.term, ...datesOf(book, books) } : chosen;
      continue;
    }
    const newest = (list: Book[]) => {
      const start = (b: Book) => datesOf(b, books).startsAt ?? 0;
      const last = Math.max(...list.map(start));
      return list.filter((b) => start(b) === last);
    };
    const byCode = free.filter((b) => b.code && codeKey(b.code) === codeKey(c.code));
    const byName = free.filter((b) => nameKey(b.name) === nameKey(c.name));
    const found = newest(byCode.length ? byCode : byName);
    // The same code twice in one term is a course with two parts: the name tells them apart.
    const exact = found.length > 1 ? found.filter((b) => nameKey(b.name) === nameKey(c.name)) : found;
    if (exact.length === 1) links[c.code] = { courseId: exact[0].courseId, by: byCode.length ? "code" : "name", term: exact[0].term, ...datesOf(exact[0], books) };
    else if (found.length > 1) doubts.push({ code: c.code, options: found });
  }
  // A subject taken again: with the others already running, or not in Moodle yet, last time's course isn't this one.
  const all = Object.entries(links);
  const on = all.filter(([, l]) => !ended(l, now));
  const old = all.filter(([, l]) => l.by !== "hand" && ended(l, now));
  const alone = on.length ? old.filter(([, l]) => !on.some(([, o]) => o.term != null && o.term === l.term)) : old.length * 2 < codesOf(classes).length ? old : [];
  for (const [code] of alone) delete links[code];
  return { links, doubts };
}

/** now = its classes are being held; next = Moodle doesn't have these courses yet; over = that term ended; unknown = there was nothing to compare with. */
export type Standing = "now" | "next" | "over" | "unknown";

export function standingOf(r: Pick<OfficialRecord, "links" | "compared" | "from">, now: number): Standing {
  const links = Object.values(r.links);
  const on = links.filter((l) => !ended(l, now));
  if (on.length) return on.every((l) => l.startsAt != null && l.startsAt > now) ? "next" : "now";
  if (links.length) return "over";
  const from = r.from && parseISODate(r.from);
  if (from) return from.getTime() <= now ? "now" : "next";
  return r.compared ? "next" : "unknown";
}

const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);

/** Whether the classes of a subject are held on a date. A subject Moodle doesn't have goes by the dates of the others. */
export function heldOn(r: Pick<OfficialRecord, "links" | "compared" | "from">, code: string, date: Date): boolean {
  const day = midnight(date.getTime());
  const own = r.links[code];
  const others = Object.values(r.links);
  const newest = own ?? [...others].sort((a, b) => (b.startsAt ?? 0) - (a.startsAt ?? 0))[0];
  if (newest) return (newest.startsAt == null || day >= midnight(newest.startsAt)) && (newest.endsAt == null || day <= newest.endsAt);
  const from = r.from && parseISODate(r.from);
  if (from) return day >= from.getTime();
  // Nobody knows when it starts, so it doesn't fill the calendar with classes that may not exist.
  return !r.compared;
}

/** Whether what is published now is another term's timetable, and not this one with a change. */
export function isNewTerm(r: OfficialRecord, fresh: OfficialClass[], now: number): boolean {
  const was = new Map(codesOf(r.classes).map((c) => [c.code, c.group]));
  const is = new Map(codesOf(fresh).map((c) => [c.code, c.group]));
  const both = [...is.keys()].filter((code) => was.has(code));
  if (both.length * 2 < Math.max(was.size, is.size)) return true;
  // The same subjects again after the term ended, all of them in other groups.
  return standingOf(r, now) === "over" && both.every((code) => was.get(code) !== is.get(code));
}

// ───────────────────────────────────────────────────────────── what changed

/** Which published class each one was. What didn't move goes first, so only what did is left to guess. */
export function pair(was: Kept[], is: OfficialClass[]): { pairs: [Kept, OfficialClass][]; gone: Kept[]; added: OfficialClass[] } {
  const pairs: [Kept, OfficialClass][] = [];
  let old = [...was];
  let left = [...is];
  const alike: ((a: OfficialClass, b: OfficialClass) => boolean)[] = [
    (a, b) => a.day === b.day && a.start === b.start && a.end === b.end && a.classroom === b.classroom,
    (a, b) => a.day === b.day && a.start === b.start && a.end === b.end,
    (a, b) => a.day === b.day,
    (a, b) => a.start === b.start && a.end === b.end,
    () => true,
  ];
  for (const same of alike) {
    for (const a of [...old]) {
      const b = left.find((x) => x.code === a.code && same(a, x));
      if (!b) continue;
      pairs.push([a, b]);
      old = old.filter((x) => x !== a);
      left = left.filter((x) => x !== b);
    }
  }
  return { pairs, gone: old, added: left };
}

export const whenText = (c: Pick<OfficialClass, "day" | "start" | "end">) => `${c.day} ${c.start}-${c.end}`;

type EntryRow = Pick<ScheduleEntry, "id" | "course_code" | "course_name" | "professor" | "classroom" | "day" | "start_time" | "end_time" | "course_group" | "modality" | "position" | "is_custom">;
type CourseRow = Pick<Course, "code" | "name" | "course_group" | "modality" | "professor" | "status" | "position">;
export const NO_ROOM = "—";

export interface Steps {
  record: OfficialRecord;
  /** What is new since the last look, for telling it. */
  news: ClassChange[];
  entries: { add: EntryRow[]; change: { id: string; patch: Partial<EntryRow> }[]; remove: string[] };
  courses: { add: (CourseRow & { id: string })[]; change: { code: string; patch: Partial<CourseRow> }[]; remove: string[] };
}

export interface Board {
  record: OfficialRecord | null;
  entries: ScheduleEntry[];
  courses: Course[];
  /** The account, or "" without one. */
  whose: string;
}

/** Rows to put on the board. One that is already there with that id is this very class, from a time that was cut halfway or from another device: it's only brought up to date. */
function rows(wanted: EntryRow[], entries: ScheduleEntry[]): Pick<Steps["entries"], "add" | "change"> {
  const there = new Map(entries.map((e) => [e.id, e]));
  return {
    add: wanted.filter((row) => !there.has(row.id)),
    change: wanted.flatMap((row) => {
      const old = there.get(row.id);
      const patch = old ? Object.fromEntries(Object.entries(row).filter(([k, v]) => old[k as keyof EntryRow] !== v)) : {};
      return Object.keys(patch).length ? [{ id: row.id, patch }] : [];
    }),
  };
}

const rowOf = (c: OfficialClass, id: string, position: number): EntryRow => ({
  id, course_code: c.code, course_name: c.name, professor: c.professor, classroom: c.classroom || NO_ROOM, day: c.day, start_time: c.start, end_time: c.end,
  course_group: c.group, modality: c.modality, position, is_custom: false,
});
const courseRowOf = (c: OfficialClass, position: number): CourseRow => ({ code: c.code, name: c.name, course_group: c.group, modality: c.modality, professor: c.professor, status: c.status, position });

/** What to do on the board with what the university just answered. null: it says nothing to go by, so all stays. */
export function take(board: Board, reading: OfficialReading, books: Book[], now: number): Steps | null {
  const fresh = [...new Map(reading.classes.map((c) => [`${c.code}|${c.group}|${whenText(c)}|${c.classroom}`, c])).values()];
  if (!fresh.length) return null;
  const { record: was } = board;
  const another = !was || isNewTerm(was, fresh, now);
  // Half an answer can be missing the very subjects that would say it is the same term.
  if (another && was && reading.unread) return null;
  return another ? begin(board, fresh, books, now) : compare(board, was, fresh, reading.unread === 0, books, now);
}

/** The first timetable, or another term's. What was there is put away. */
function begin({ record: was, entries, courses, whose }: Board, fresh: OfficialClass[], books: Book[], now: number): Steps {
  const old = entries.filter((e) => !e.is_custom);
  const taken = new Set(entries.filter((e) => e.is_custom).map((e) => e.id));
  const kept: Kept[] = order(fresh).map((c) => ({ ...c, id: idFor(whose, c, taken) }));
  const again = new Set(kept.map((c) => c.id));
  const left = old.filter((e) => !again.has(e.id));
  const before: OfficialClass[] = was ? was.classes : left.map((e) => ({ code: e.course_code, name: e.course_name, group: e.course_group, day: e.day, start: e.start_time, end: e.end_time, classroom: e.classroom === NO_ROOM ? "" : e.classroom, professor: e.professor, modality: e.modality, status: "" }));
  const of = Object.values(was?.links ?? (before.length ? linkCourses(before, books, { now }).links : {}));
  const last = of.sort((a, b) => (b.endsAt ?? 0) - (a.endsAt ?? 0))[0];
  const past = before.length ? [{ term: last?.term ?? null, startsAt: last?.startsAt ?? null, endsAt: last?.endsAt ?? null, until: now, classes: before.map(bare) }, ...(was?.past ?? [])].slice(0, TERMS) : (was?.past ?? []);
  const rev = (was?.rev ?? 0) + 1;
  const news: ClassChange[] = was ? [{ id: hex(`${rev}|term`), at: now, kind: "term", code: "", name: "", entry: null, day: null, start: null, from: last?.term ?? "", to: String(codesOf(kept).length) }] : [];
  const record = relink({ kind: "official", version: 1, rev, readAt: now, classes: kept, links: {}, apart: [], compared: false, from: null, changes: [...news, ...(was?.changes ?? [])].slice(0, CHANGES), past }, books, now);
  const codes = codesOf(kept);
  // A subject the student uses for something of their own keeps its place in the list.
  const own = new Set(entries.filter((e) => e.is_custom).map((e) => e.course_code));
  const there = new Map(courses.map((c) => [c.code, c]));
  return {
    record, news,
    entries: { ...rows(kept.map((c, i) => rowOf(c, c.id, i)), old), remove: left.map((e) => e.id) },
    courses: {
      add: codes.filter((c) => !there.has(c.code)).map((c) => ({ id: uuid(`${whose}|course|${c.code}`), ...courseRowOf(c, codes.indexOf(c)) })),
      change: codes.filter((c) => there.has(c.code)).map((c) => ({ code: c.code, patch: courseRowOf(c, codes.indexOf(c)) })),
      remove: courses.filter((c) => !codes.some((x) => x.code === c.code) && !own.has(c.code)).map((c) => c.code),
    },
  };
}

const bare = ({ code, name, group, day, start, end, classroom, professor, modality, status }: OfficialClass): OfficialClass => ({ code, name, group, day, start, end, classroom, professor, modality, status });
const ORDER: DayOfWeek[] = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const order = <C extends OfficialClass>(list: C[]) => [...list].sort((a, b) => ORDER.indexOf(a.day) - ORDER.indexOf(b.day) || a.start.localeCompare(b.start) || a.code.localeCompare(b.code));

/** The same term, looked at again. */
function compare({ entries, courses, whose }: Board, was: OfficialRecord, fresh: OfficialClass[], whole: boolean, books: Book[], now: number): Steps {
  const news: ClassChange[] = [];
  const change = new Map<string, Partial<EntryRow>>();
  const remove: string[] = [];
  const rev = was.rev + 1;
  const here = new Set(entries.map((e) => e.id));
  const told = (kind: ClassChangeKind, c: OfficialClass, id: string | null, from: string, to: string) =>
    news.push({ id: hex(`${rev}|${kind}|${id ?? whenText(c)}|${c.code}|${from}|${to}`), at: now, kind, code: c.code, name: c.name, entry: id, day: c.day, start: c.start, from, to });
  const { pairs, gone, added } = pair(was.classes, fresh);

  const kept: Kept[] = pairs.map(([a, b]) => {
    const next: Kept = { ...b, id: a.id };
    const patch: Partial<EntryRow> = {};
    // A class the student took off the board stays off it, and there is nothing to say about it.
    const say = (kind: ClassChangeKind, from: string, to: string) => void (here.has(a.id) && told(kind, b, a.id, from, to));
    if (whenText(a) !== whenText(b)) {
      Object.assign(patch, { day: b.day, start_time: b.start, end_time: b.end });
      say("when", whenText(a), whenText(b));
    }
    if (b.classroom !== a.classroom) {
      // A classroom that disappears may be an answer half made: it is believed the second time.
      if (!b.classroom && !(a.roomless && now - a.roomless >= SURE)) Object.assign(next, { classroom: a.classroom, roomless: a.roomless ?? now });
      else {
        patch.classroom = b.classroom || NO_ROOM;
        say("room", a.classroom, b.classroom);
      }
    }
    for (const [field, column] of [["professor", "professor"], ["modality", "modality"], ["status", null]] as const) {
      if (b[field] === a[field]) continue;
      if (!b[field]) {
        next[field] = a[field];
        continue;
      }
      if (column) patch[column] = b[field];
      // The first time it is said isn't a change.
      if (a[field]) say(field, a[field], b[field]);
    }
    if (b.group !== a.group) patch.course_group = b.group;
    if (b.name !== a.name) patch.course_name = b.name;
    if (here.has(a.id) && Object.keys(patch).length) change.set(a.id, patch);
    return next;
  });

  for (const a of gone) {
    if (whole && a.missing && now - a.missing >= SURE) {
      if (here.has(a.id)) {
        remove.push(a.id);
        told("removed", a, null, whenText(a), "");
      }
    } else kept.push(whole ? { ...a, missing: a.missing ?? now } : a);
  }
  const taken = new Set([...entries.filter((e) => e.is_custom), ...was.classes].map((e) => e.id));
  const arrived = added.map((c) => {
    const id = idFor(whose, c, taken);
    kept.push({ ...c, id });
    told("added", c, id, "", whenText(c));
    return rowOf(c, id, 0);
  });

  const classes = order(kept);
  arrived.forEach((row) => (row.position = classes.findIndex((c) => c.id === row.id)));
  const { add, change: finished } = rows(arrived, entries);
  // Rows put away or taken out by a look that didn't get to erase them. A recent one may be another device's, still at it.
  const known = new Set([...was.classes, ...classes].map((c) => c.id));
  for (const e of entries) if (!e.is_custom && !known.has(e.id) && now - Date.parse(e.created_at) > SURE) remove.push(e.id);
  // The list of subjects follows, but only in what the university changed.
  const [oldCourses, newCourses] = [codesOf(was.classes), codesOf(classes)];
  const own = new Set(entries.filter((e) => e.is_custom).map((e) => e.course_code));
  const courseChanges = newCourses.flatMap((c) => {
    const a = oldCourses.find((x) => x.code === c.code);
    if (!a || !courses.some((x) => x.code === c.code)) return [];
    const [x, y] = [courseRowOf(a, 0), courseRowOf(c, 0)];
    const patch = Object.fromEntries(Object.entries(y).filter(([k, v]) => x[k as keyof CourseRow] !== v)) as Partial<CourseRow>;
    return Object.keys(patch).length ? [{ code: c.code, patch }] : [];
  });
  const next = relink({ ...was, readAt: now, classes, rev: news.length ? rev : was.rev, changes: [...news, ...was.changes].slice(0, CHANGES) }, books, now);
  return {
    record: next, news,
    entries: { add, change: [...[...change].map(([id, patch]) => ({ id, patch })), ...finished], remove },
    courses: {
      add: newCourses.filter((c) => !oldCourses.some((x) => x.code === c.code) && !courses.some((x) => x.code === c.code)).map((c) => ({ id: uuid(`${whose}|course|${c.code}`), ...courseRowOf(c, courses.length + newCourses.indexOf(c)) })),
      change: courseChanges,
      remove: oldCourses.filter((c) => !newCourses.some((x) => x.code === c.code) && !own.has(c.code)).map((c) => c.code),
    },
  };
}

/** Courses of a term that ended and was put away: a subject taken again isn't last time's course. */
const spent = (r: OfficialRecord, books: Book[], now: number) => books.filter((b) => r.past.some((p) => p.term != null && p.term === b.term && ended(p, now))).map((b) => b.courseId);

/** Moodle opened a course, or the student said which one it is. The same record when nothing moves. */
export function relink(r: OfficialRecord, books: Book[], now: number): OfficialRecord {
  if (!books.length) return r;
  const not = spent(r, books, now);
  const { links } = linkCourses(r.classes, books, { now, before: r.links, apart: r.apart, not });
  return r.compared && same(links, r.links) ? r : { ...r, links, compared: true };
}
const same = (a: Record<string, CourseLink>, b: Record<string, CourseLink>) => {
  const say = (x: Record<string, CourseLink>) => JSON.stringify(Object.keys(x).sort().map((k) => [k, x[k].courseId, x[k].by, x[k].term, x[k].startsAt, x[k].endsAt]));
  return say(a) === say(b);
};

/** Subjects without a Moodle course, and the ones it could be. */
export function unlinked(r: OfficialRecord, books: Book[], now: number): { code: string; name: string; options: Book[] }[] {
  if (!r.compared) return [];
  const { doubts } = linkCourses(r.classes, books, { now, before: r.links, apart: r.apart, not: spent(r, books, now) });
  const used = new Set(Object.values(r.links).map((l) => l.courseId));
  const open = books.filter((b) => !used.has(b.courseId) && !ended(datesOf(b, books), now));
  return codesOf(r.classes)
    .filter((c) => !r.links[c.code] && !r.apart.includes(c.code))
    .map((c) => ({ code: c.code, name: c.name, options: doubts.find((d) => d.code === c.code)?.options ?? open }));
}

/** Changes to a class that are still worth pointing at. */
export function recentChanges(r: OfficialRecord | null, now: number, days = 7): ClassChange[] {
  return (r?.changes ?? []).filter((c) => now - c.at < days * DAY);
}
