import assert from "node:assert/strict";
import { test } from "node:test";
import { ago as rawAgo, clock as rawClock, dueText as rawDue, relativeDay, taskDue } from "./when.ts";

// Dates use non-breaking spaces inside; the tests read better with plain ones.
const plain = <A extends unknown[]>(f: (...a: A) => string) => (...a: A) => f(...a).replace(/\u00a0/g, " ");
const [ago, clock, dueText] = [plain(rawAgo), plain(rawClock), plain(rawDue)];

const at = (s: string) => new Date(s).getTime();
const NOW = at("2026-12-24T10:00:00");

test("a 12-hour clock, with noon and midnight right", () => {
  assert.deepEqual(["00:05", "12:00", "13:30", "23:59"].map((x) => clock(at(`2026-12-24T${x}:00`))), ["12:05 AM", "12:00 PM", "1:30 PM", "11:59 PM"]);
});

test("days are calendar days, not blocks of 24 hours", () => {
  assert.equal(relativeDay(at("2026-12-25T00:01:00"), "es", NOW), "mañana");
  assert.equal(relativeDay(at("2026-12-24T23:59:00"), "es", NOW), "hoy");
  assert.equal(relativeDay(at("2026-12-23T23:59:00"), "en", NOW), "yesterday");
  assert.equal(relativeDay(at("2026-12-29T08:00:00"), "es", NOW), "el martes");
  assert.equal(relativeDay(at("2027-01-08T08:00:00"), "es", NOW), "en 15 días");
});

test("a due date says the day in words when it is near, and the year only when it could be mistaken", () => {
  assert.equal(dueText(at("2026-12-25T23:59:00"), "es", NOW), "mañana, 11:59 PM");
  assert.equal(dueText(at("2027-01-18T23:59:00"), "es", NOW), "18 ene, 11:59 PM");
  assert.match(dueText(at("2025-12-18T23:59:00"), "es", NOW), /^18 dic 2025, 11:59 PM$/);
  assert.match(dueText(at("2026-12-10T23:59:00"), "en", NOW), /Dec 10, 11:59 PM/);
});

test("how long ago", () => {
  assert.deepEqual([30_000, 12 * 60_000, 3 * 3_600_000].map((x) => ago(NOW - x, "es", NOW)), ["ahora mismo", "hace 12 min", "hace 3 h"]);
});

test("a task without a time is due at the end of its day", () => {
  assert.equal(taskDue({ due_date: "2026-12-24", due_time: null }), at("2026-12-24T23:59:00"));
  assert.equal(taskDue({ due_date: null, due_time: "10:00" }), null);
  assert.equal(taskDue({ due_date: "2026-02-31", due_time: null }), null);
});
