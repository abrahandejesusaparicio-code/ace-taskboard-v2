import assert from "node:assert/strict";
import { test } from "node:test";
import type { Course, ScheduleEntry } from "../scheduleTypes.ts";
import { heldOn, isNewTerm, linkCourses, relink, standingOf, take, unlinked, type Board, type Steps } from "./timetable.ts";
import type { OfficialClass, OfficialReading } from "./types.ts";

const at = (iso: string) => Date.parse(`${iso}T12:00:00-05:00`);
const HOUR = 3_600_000;
const c = (code: string, name: string, day: OfficialClass["day"], start: string, end: string, classroom = "A-1", more: Partial<OfficialClass> = {}): OfficialClass => ({ code, name, group: "1", day, start, end, classroom, professor: "Ana Ruiz", modality: "Presencial", status: "Matriculada", ...more });
const book = (courseId: number, code: string, name: string, term: string, from: string, to: string) => ({ courseId, code, name, term, startsAt: at(from), endsAt: at(to) });

const AUTUMN = [book(1, "MAT-1", "CÁLCULO I", "26-03", "2026-09-07", "2026-12-18"), book(2, "FIS-014A", "Física Aplicada II (*)", "26-03", "2026-09-07", "2026-12-16")];
const WINTER = [book(11, "MAT-2", "Cálculo II", "27-01", "2027-01-11", "2027-04-24"), book(12, "QUI-1", "Química", "27-01", "2027-01-11", "2027-04-24")];
const OLD = [c("MAT-1", "Cálculo I", "monday", "08:00", "09:40"), c("IIE-007", "Física Aplicada II", "thursday", "15:15", "17:30", "I-04"), c("IIE-007", "Física Aplicada II", "friday", "15:15", "17:30", "100")];
const NEW = [c("MAT-2", "Cálculo II", "monday", "08:00", "09:40", "B-2"), c("QUI-1", "Química", "tuesday", "10:00", "11:40", "Lab 1")];

const reading = (classes: OfficialClass[], unread = 0): OfficialReading => ({ classes, unread });
const empty: Board = { record: null, entries: [], courses: [], whose: "" };
/** What the database would hold after those steps. */
function after(board: Board, steps: Steps): Board {
  const stamp = { created_at: "", updated_at: "" };
  const entries = board.entries.filter((e) => !steps.entries.remove.includes(e.id)).map((e) => ({ ...e, ...steps.entries.change.find((x) => x.id === e.id)?.patch }));
  const courses = board.courses.filter((x) => !steps.courses.remove.includes(x.code)).map((x) => ({ ...x, ...steps.courses.change.find((y) => y.code === x.code)?.patch }));
  return {
    whose: board.whose,
    record: JSON.parse(JSON.stringify(steps.record)),
    entries: [...entries, ...steps.entries.add.map((e) => ({ ...e, ...stamp }) as ScheduleEntry)],
    courses: [...courses, ...steps.courses.add.map((x) => ({ ...x, ...stamp }) as Course)],
  };
}
const go = (board: Board, classes: OfficialClass[], now: number, books = AUTUMN, unread = 0) => {
  const steps = take(board, reading(classes, unread), books, now);
  assert.ok(steps);
  return { steps, board: after(board, steps) };
};
const mine = (over: Partial<ScheduleEntry> = {}) => ({ id: "gym", course_code: "ACT", course_name: "Gimnasio", professor: "", classroom: "—", day: "monday", start_time: "18:00", end_time: "19:00", course_group: "01", modality: "Activity", position: 0, is_custom: true, created_at: "", updated_at: "", ...over }) as ScheduleEntry;

test("a subject finds its Moodle course by its code, and by its name when the codes differ", () => {
  const { links, doubts } = linkCourses(OLD, AUTUMN, { now: at("2026-10-01") });
  assert.deepEqual([links["MAT-1"].courseId, links["MAT-1"].by, links["IIE-007"].courseId, links["IIE-007"].by], [1, "code", 2, "name"]);
  assert.equal(doubts.length, 0);
});

test("two courses that fit the same are left for the student", () => {
  const twins = [book(5, "X-1", "Química", "27-01", "2027-01-11", "2027-04-24"), book(6, "X-2", "Química", "27-01", "2027-01-11", "2027-04-24")];
  const { links, doubts } = linkCourses([NEW[1]], twins, { now: at("2027-02-01") });
  assert.equal(links["QUI-1"], undefined);
  assert.deepEqual(doubts[0].options.map((o) => o.courseId), [5, 6]);
});

test("the timetable of a term that ended isn't this one, even if it is read for the first time after the end", () => {
  const now = at("2026-12-25");
  const { board } = go(empty, OLD, now);
  assert.equal(standingOf(board.record!, now), "over");
  assert.equal(heldOn(board.record!, "MAT-1", new Date(2026, 11, 28)), false);
  assert.equal(heldOn(board.record!, "IIE-007", new Date(2026, 11, 28)), false);
  assert.equal(heldOn(board.record!, "MAT-1", new Date(2026, 9, 5)), true, "its own weeks still show it");
});

test("a new term waits until somebody knows when it starts", () => {
  const now = at("2026-12-28");
  const first = go(empty, OLD, at("2026-12-25")).board;
  const { steps, board } = go(first, NEW, now);
  assert.deepEqual(steps.news.map((n) => n.kind), ["term"]);
  assert.equal(standingOf(board.record!, now), "next");
  assert.equal(heldOn(board.record!, "MAT-2", new Date(2026, 11, 28)), false);
  assert.equal(board.record!.past[0].term, "26-03");
  assert.equal(board.record!.past[0].classes.length, 3);
  assert.deepEqual(board.entries.map((e) => e.course_code), ["MAT-2", "QUI-1"]);
  // Moodle opens the courses, with their dates.
  const open = relink(board.record!, [...AUTUMN, ...WINTER], now);
  assert.equal(standingOf(open, now), "next");
  assert.equal(heldOn(open, "MAT-2", new Date(2027, 0, 4)), false);
  assert.equal(heldOn(open, "MAT-2", new Date(2027, 0, 11)), true);
  assert.equal(standingOf(open, at("2027-01-12")), "now");
  // Or the student says when.
  const said = { ...board.record!, from: "2027-01-04" };
  assert.equal(heldOn(said, "QUI-1", new Date(2027, 0, 5)), true);
  assert.equal(heldOn(said, "QUI-1", new Date(2026, 11, 29)), false);
});

test("a subject taken again isn't last time's course", () => {
  const first = go(empty, OLD, at("2026-12-20")).board;
  const again = [...NEW, c("MAT-1", "Cálculo I", "friday", "08:00", "09:40", "A-1", { group: "7" })];
  const { board } = go(first, again, at("2027-01-20"), [...AUTUMN, ...WINTER]);
  assert.equal(board.record!.links["MAT-1"], undefined);
  assert.equal(heldOn(board.record!, "MAT-1", new Date(2027, 0, 22)), true, "it goes by the dates of the others");
  assert.deepEqual(unlinked(board.record!, [...AUTUMN, ...WINTER], at("2027-01-20")).map((u) => u.code), ["MAT-1"]);
});

test("the same subjects after the end, all in other groups, are another term", () => {
  const r = go(empty, OLD, at("2026-10-01")).board.record!;
  const moved = OLD.map((x) => ({ ...x, group: "9" }));
  assert.equal(isNewTerm(r, moved, at("2026-10-02")), false);
  assert.equal(isNewTerm(r, moved, at("2027-01-12")), true);
});

test("a new classroom changes only that, and says both", () => {
  const { board } = go({ ...empty, entries: [mine()] }, OLD, at("2026-10-01"));
  const { steps, board: next } = go(board, [OLD[0], { ...OLD[1], classroom: "B-9" }, OLD[2]], at("2026-10-02"));
  assert.deepEqual(steps.news.map((n) => [n.kind, n.code, n.from, n.to]), [["room", "IIE-007", "I-04", "B-9"]]);
  assert.equal(steps.entries.change.length, 1);
  assert.deepEqual(steps.entries.change[0].patch, { classroom: "B-9" });
  assert.deepEqual([steps.entries.add, steps.entries.remove], [[], []]);
  assert.ok(next.entries.some((e) => e.id === "gym"), "what was added by hand stays");
  // Looked at again, there is nothing to say.
  const again = go(next, [OLD[0], { ...OLD[1], classroom: "B-9" }, OLD[2]], at("2026-10-03"));
  assert.deepEqual([again.steps.news, again.steps.entries.change, again.steps.record.rev], [[], [], next.record!.rev]);
});

test("a class that moves to another day or hour is the same class", () => {
  const { board } = go(empty, OLD, at("2026-10-01"));
  const { steps } = go(board, [OLD[0], { ...OLD[1], day: "wednesday" }, { ...OLD[2], start: "16:00", end: "18:15" }], at("2026-10-02"));
  assert.deepEqual(steps.news.map((n) => [n.kind, n.from, n.to]).sort(), [["when", "friday 15:15-17:30", "friday 16:00-18:15"], ["when", "thursday 15:15-17:30", "wednesday 15:15-17:30"]]);
  assert.equal(steps.entries.add.length + steps.entries.remove.length, 0);
});

test("what the student changed stays until the university changes that same thing", () => {
  const { board } = go(empty, OLD, at("2026-10-01"));
  const id = board.record!.classes.find((x) => x.classroom === "I-04")!.id;
  const edited = { ...board, entries: board.entries.map((e) => (e.id === id ? { ...e, classroom: "Biblioteca", start_time: "15:30" } : e)) };
  const same = go(edited, OLD, at("2026-10-02"));
  assert.equal(same.board.entries.find((e) => e.id === id)!.classroom, "Biblioteca");
  const moved = go(same.board, OLD.map((x) => (x.classroom === "I-04" ? { ...x, classroom: "I-05" } : x)), at("2026-10-03"));
  const row = moved.board.entries.find((e) => e.id === id)!;
  assert.deepEqual([row.classroom, row.start_time], ["I-05", "15:30"]);
});

test("a class the student took off doesn't come back, nor is it told about", () => {
  const { board } = go(empty, OLD, at("2026-10-01"));
  const id = board.record!.classes.find((x) => x.classroom === "I-04")!.id;
  const without = { ...board, entries: board.entries.filter((e) => e.id !== id) };
  const { steps, board: next } = go(without, OLD.map((x) => (x.classroom === "I-04" ? { ...x, classroom: "Z-1" } : x)), at("2026-10-02"));
  assert.deepEqual(steps.news, []);
  assert.equal(next.entries.length, 2);
});

test("an empty or cut answer erases nothing", () => {
  const { board } = go(empty, OLD, at("2026-10-01"));
  assert.equal(take(board, reading([]), AUTUMN, at("2026-10-02")), null);
  // Half an answer that would look like another term.
  assert.equal(take(board, reading([NEW[0]], 2), AUTUMN, at("2026-10-02")), null);
  const cut = go(board, OLD.slice(0, 2), at("2026-10-02"), AUTUMN, 1);
  assert.deepEqual([cut.steps.news, cut.steps.entries.remove, cut.steps.record.classes.length, cut.steps.record.classes.some((x) => x.missing)], [[], [], 3, false]);
});

test("a class is gone only when a later look says so too", () => {
  const now = at("2026-10-02");
  const { board } = go(empty, OLD, at("2026-10-01"));
  const once = go(board, OLD.slice(0, 2), now);
  assert.deepEqual([once.steps.news, once.steps.entries.remove], [[], []]);
  const soon = go(once.board, OLD.slice(0, 2), now + 60_000);
  assert.deepEqual(soon.steps.entries.remove, []);
  const later = go(soon.board, OLD.slice(0, 2), now + 2 * HOUR);
  assert.deepEqual(later.steps.news.map((n) => n.kind), ["removed"]);
  assert.equal(later.board.entries.length, 2);
  // And one that came back was never gone.
  const back = go(once.board, OLD, now + 2 * HOUR);
  assert.deepEqual([back.steps.news, back.steps.entries.add, back.steps.record.classes.some((x) => x.missing)], [[], [], false]);
});

test("a classroom that disappears is believed the second time", () => {
  const now = at("2026-10-02");
  const { board } = go(empty, OLD, at("2026-10-01"));
  const blank = OLD.map((x) => (x.classroom === "I-04" ? { ...x, classroom: "" } : x));
  const once = go(board, blank, now);
  assert.deepEqual([once.steps.news, once.steps.entries.change], [[], []]);
  const later = go(once.board, blank, now + 3 * HOUR);
  assert.deepEqual(later.steps.news.map((n) => [n.kind, n.from, n.to]), [["room", "I-04", ""]]);
  assert.equal(later.board.entries.find((e) => e.day === "thursday")!.classroom, "—");
});

test("two devices that see the same thing at once end up with one", () => {
  const { board } = go(empty, OLD, at("2026-10-01"));
  const is = [...OLD, c("MAT-1", "Cálculo I", "saturday", "08:00", "09:40")];
  const [a, b] = [go(board, is, at("2026-10-02")).steps, go(board, is, at("2026-10-02") + 900).steps];
  assert.deepEqual(a.entries.add.map((e) => e.id), b.entries.add.map((e) => e.id));
  assert.deepEqual(a.news.map((n) => n.id), b.news.map((n) => n.id));
  assert.match(a.entries.add[0].id, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("ids never repeat, even for a class that takes the place another one left", () => {
  const { board } = go(empty, OLD, at("2026-10-01"));
  const moved = go(board, [{ ...OLD[0], day: "tuesday" }, OLD[1], OLD[2]], at("2026-10-02")).board;
  const { steps } = go(moved, [{ ...OLD[0], day: "tuesday" }, OLD[0], OLD[1], OLD[2]], at("2026-10-03"));
  assert.equal(steps.entries.add.length, 1);
  assert.ok(!moved.entries.some((e) => e.id === steps.entries.add[0].id));
});

test("a schedule that came from a PDF gives way, and is put away", () => {
  const pdf = mine({ id: "pdf", is_custom: false, course_code: "MAT-1", course_name: "Cálculo I", classroom: "—" });
  const { steps, board } = go({ record: null, entries: [pdf, mine()], courses: [{ id: "x", code: "MAT-1", name: "Cálculo I", course_group: "", modality: "", professor: "", status: "", position: 0, created_at: "", updated_at: "" }], whose: "" }, OLD, at("2026-10-01"));
  assert.deepEqual(steps.entries.remove, ["pdf"]);
  assert.equal(board.record!.past[0].classes[0].classroom, "");
  assert.ok(board.entries.some((e) => e.id === "gym"));
  assert.deepEqual(board.courses.map((x) => x.code).sort(), ["IIE-007", "MAT-1"]);
});

test("a course chosen by hand stays chosen, and one said to be apart stays apart", () => {
  const now = at("2026-10-01");
  const r = go(empty, OLD, now).board.record!;
  const chosen = relink({ ...r, links: { ...r.links, "MAT-1": { ...r.links["MAT-1"], courseId: 2, by: "hand" } } }, AUTUMN, now);
  assert.deepEqual([chosen.links["MAT-1"].courseId, chosen.links["MAT-1"].by], [2, "hand"]);
  const { "MAT-1": _was, ...links } = r.links;
  const apart = relink({ ...r, links, apart: ["MAT-1"] }, AUTUMN, now);
  assert.equal(apart.links["MAT-1"], undefined);
  assert.deepEqual(unlinked(apart, AUTUMN, now), []);
  assert.equal(relink(r, AUTUMN, now), r, "nothing moved: the same record");
});

test("without Moodle there is nothing to compare with, so the classes show", () => {
  const { board } = go(empty, OLD, at("2026-10-01"), []);
  assert.equal(standingOf(board.record!, at("2026-10-01")), "unknown");
  assert.equal(heldOn(board.record!, "MAT-1", new Date(2026, 9, 5)), true);
});

test("two devices of one student add the same rows, and two students never do", () => {
  const ids = (whose: string) => {
    const { steps } = go({ ...empty, whose }, OLD, at("2026-10-01"));
    return [...steps.entries.add, ...steps.courses.add].map((x) => x.id);
  };
  assert.deepEqual(ids("ana"), ids("ana"));
  assert.ok(ids("ana").every((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/.test(id)));
  assert.equal(new Set([...ids("ana"), ...ids("beto")]).size, 2 * new Set(ids("ana")).size);
});

test("cut at any point, no class is missing, and the next look ends the same as if it hadn't been", () => {
  const pdf = mine({ id: "pdf", course_code: "OLD-1", course_name: "Lógica", is_custom: false });
  const start: Board = { ...empty, whose: "ana", entries: [pdf, mine()] };
  const autumn = go(start, OLD, at("2026-10-01")).board;
  const moved = [{ ...OLD[0], classroom: "C-9" }, OLD[1], OLD[2], c("ING-9", "Inglés", "saturday", "08:00", "09:40")];
  const cases: [string, Board, OfficialClass[], string][] = [["the first time", start, OLD, "2026-10-01"], ["a change", autumn, moved, "2026-10-08"], ["another term", autumn, NEW, "2026-12-28"]];
  const seen = (b: Board) => ({ entries: b.entries.map(({ created_at: _, updated_at: __, ...e }) => e).sort((x, y) => x.id.localeCompare(y.id)), classes: b.record!.classes.map((x) => x.id), past: b.record!.past.map((p) => p.classes.map((x) => x.code)), told: b.record!.changes.map((x) => x.kind + x.code) });
  for (const [what, board, classes, day] of cases) {
    const whole = go(board, classes, at(day));
    const there = (b: Board) => b.entries.map((e) => e.course_code);
    for (let step = 0; step <= whole.steps.entries.add.length; step++) {
      // Only some of the new rows arrived. Then all of them, and the record, but nothing was erased.
      const some = { ...whole.steps, record: board.record!, entries: { add: whole.steps.entries.add.slice(0, step), change: [], remove: [] }, courses: { add: [], change: [], remove: [] } };
      const cut = { ...after(board, some), record: board.record };
      for (const code of there(board)) assert.ok(there(cut).includes(code), `${what}: ${code} is still there`);
      assert.deepEqual(seen(go(cut, classes, at(day) + 5 * 60_000).board), seen(whole.board), `${what}, cut after ${step}`);
    }
    const unerased = after(board, { ...whole.steps, entries: { ...whole.steps.entries, remove: [] } });
    const stamped = { ...unerased, entries: unerased.entries.map((e) => ({ ...e, created_at: new Date(at(day)).toISOString() })) };
    assert.equal(go(stamped, classes, at(day) + HOUR / 2).steps.entries.remove.length, 0, "another device may be at it");
    assert.deepEqual(seen(go(stamped, classes, at(day) + 2 * HOUR).board).entries, seen(whole.board).entries, `${what}, nothing erased`);
  }
});
