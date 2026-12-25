import assert from "node:assert/strict";
import { test } from "node:test";
import { toISODate } from "./dateRange.ts";
import { nextClasses } from "./nextClasses.ts";

const week: Record<number, { id: string; end_time: string }[]> = { 1: [{ id: "a", end_time: "09:40" }, { id: "b", end_time: "11:40" }], 3: [{ id: "c", end_time: "09:40" }] };
const on = (d: Date) => week[d.getDay()] ?? [];
const said = (list: { day: Date; entry: { id: string } }[]) => list.map((x) => `${toISODate(x.day)} ${x.entry.id}`);

test("from the one being held now, and on to the next days", () => {
  assert.deepEqual(said(nextClasses(on, new Date(2026, 9, 5, 9, 39), 4)), ["2026-10-05 a", "2026-10-05 b", "2026-10-07 c", "2026-10-12 a"]);
  assert.deepEqual(said(nextClasses(on, new Date(2026, 9, 5, 9, 40), 2)), ["2026-10-05 b", "2026-10-07 c"]);
});
test("in the holidays, the first ones of the next term", () => {
  const from = new Date(2027, 0, 11);
  assert.deepEqual(said(nextClasses((d) => (d >= from ? on(d) : []), new Date(2026, 11, 25, 13), 3)), ["2027-01-11 a", "2027-01-11 b", "2027-01-13 c"]);
});
test("without any, it ends", () => assert.deepEqual(nextClasses(() => [], new Date(2026, 11, 25), 3), []));
