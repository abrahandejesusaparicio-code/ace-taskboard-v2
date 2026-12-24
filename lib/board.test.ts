import assert from "node:assert/strict";
import { test } from "node:test";
import { bucketOf, place, sorter } from "./board.ts";
import type { Priority, Task } from "./types.ts";

const task = (id: string, priority: Priority, position: number, extra: Partial<Task> = {}): Task => ({
  id, title: id, priority, position, completed: false, deadline: null, subject_id: null, due_date: null, due_time: null, created_at: `2026-01-01T00:00:0${position}`, updated_at: "", ...extra,
});
/** The columns after applying the updates, as "a b c". */
const after = (tasks: Task[], updates: ReturnType<typeof place>, column: Priority) =>
  tasks.map((t) => ({ ...t, ...updates.find((u) => u.id === t.id) })).filter((t) => t.priority === column).sort((a, b) => a.position - b.position).map((t) => t.id).join(" ");

const BOARD = [task("a", "high", 0), task("b", "high", 1), task("c", "high", 2), task("d", "low", 0)];

test("a card lands exactly where it is dropped", () => {
  assert.equal(after(BOARD, place(BOARD, "c", "high", "a"), "high"), "c a b");
  assert.equal(after(BOARD, place(BOARD, "a", "high", null), "high"), "b c a");
  const across = place(BOARD, "d", "high", "b");
  assert.equal(after(BOARD, across, "high"), "a d b c");
  assert.equal(after(BOARD, across, "low"), "");
});

test("cards hidden by a filter keep their place", () => {
  // Only a and c are on screen; c is dropped before a. b was between them and stays after a.
  assert.equal(after(BOARD, place(BOARD, "c", "high", "a"), "high"), "c a b");
  // a goes after c: b, never seen, stays before c.
  assert.equal(after(BOARD, place(BOARD, "a", "high", null), "high"), "b c a");
});

test("only what moved is written", () => {
  assert.deepEqual(place(BOARD, "b", "high", "c"), []);
  assert.deepEqual(place(BOARD, "zzz", "high", null), []);
  assert.deepEqual(place(BOARD, "c", "low", null), [{ id: "c", priority: "low", position: 1 }]);
});

test("unknown weights go last, never in the middle", () => {
  const known: Record<string, number | null> = { a: null, b: 5, c: 25, d: null };
  const order = [...BOARD].sort(sorter("weight", (t) => ({ points: known[t.id], score: 0 }))).map((t) => t.id);
  assert.deepEqual(order.slice(0, 2), ["c", "b"]);
});

test("by date, undated at the end", () => {
  const list = [task("x", "low", 0), task("y", "low", 1, { due_date: "2026-12-30" }), task("z", "low", 2, { due_date: "2026-12-26" })];
  assert.deepEqual(list.sort(sorter("due", () => ({ points: null, score: 0 }))).map((t) => t.id), ["z", "y", "x"]);
});

test("buckets follow calendar days", () => {
  const now = new Date("2026-12-24T22:00:00").getTime();
  const at = (s: string) => bucketOf(new Date(s).getTime(), now);
  assert.deepEqual([at("2026-12-24T21:00:00"), at("2026-12-25T23:59:00"), at("2026-12-26T00:01:00"), at("2026-12-30T23:59:00"), at("2026-12-31T00:01:00"), bucketOf(null, now)], ["late", "soon", "week", "week", "later", "undated"]);
});
