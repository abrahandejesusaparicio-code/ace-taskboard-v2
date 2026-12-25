import assert from "node:assert/strict";
import { test } from "node:test";
import { dueToLook, nextHeld, notice, sayChange } from "./often.ts";
import type { ClassChange } from "./types.ts";

const MIN = 60_000;
const change = (over: Partial<ClassChange>): ClassChange => ({ id: "1", at: 0, kind: "room", code: "FIS-1", name: "Física", entry: "e", day: "thursday", start: "15:15", from: "I-04", to: "B-9", ...over });
/** Thursday, October 1, 2026, at 2 p. m. */
const NOW = new Date(2026, 9, 1, 14, 0).getTime();

test("it looks as often as it was told, and waits longer after each failure", () => {
  const due = (every: number, ago: number | null, failures = 0) => dueToLook({ every, tried: ago == null ? null : NOW - ago * MIN, failures }, NOW);
  assert.deepEqual([due(120, null), due(120, 119), due(120, 120)], [true, false, true]);
  assert.deepEqual([due(30, 59, 1), due(30, 60, 1), due(30, 719, 9), due(30, 720, 9)], [false, true, false, true]);
  assert.deepEqual([due(1440, 1439, 3), due(1440, 1440, 3)], [false, true]);
  assert.equal(due(0, null), false, "by hand is by hand");
  assert.equal(due(120, -500), true, "a clock that was put back doesn't stop it");
});

test("the next time a class is held", () => {
  assert.equal(nextHeld("thursday", "15:15", NOW), new Date(2026, 9, 1, 15, 15).getTime());
  assert.equal(nextHeld("thursday", "08:00", NOW), new Date(2026, 9, 8, 8, 0).getTime());
  assert.equal(nextHeld("monday", "08:00", NOW), new Date(2026, 9, 5, 8, 0).getTime());
});

test("one change is told whole, several together with the nearest class first", () => {
  assert.deepEqual(notice([change({})], "es", NOW), { title: "Cambió el salón de Física", body: "B-9, antes I-04 · jueves, 3:15 PM" });
  const two = notice([change({ day: "monday", start: "08:00", name: "Química" }), change({}), change({ kind: "professor", from: "A", to: "B" })], "es", NOW)!;
  assert.equal(two.title, "Tu horario tiene 2 cambios");
  assert.match(two.body.split("\n")[0], /Física/);
  assert.equal(notice([change({ kind: "professor" }), change({ kind: "modality" })], "es", NOW), null, "what doesn't move the student isn't worth interrupting for");
});

test("every change can be said in both languages", () => {
  for (const kind of ["room", "when", "professor", "modality", "status", "added", "removed", "term"] as const) {
    for (const lang of ["es", "en"] as const) {
      const said = sayChange(change({ kind, from: "monday 08:00-09:40", to: "tuesday 08:00-09:40" }), lang);
      assert.ok(said.title && said.detail && !/undefined|null/.test(said.title + said.detail), `${kind} ${lang}`);
    }
  }
  assert.equal(sayChange(change({ kind: "when", from: "monday 08:00-09:40", to: "tuesday 10:00-11:40" }), "es").detail, "Ahora martes, 10:00 AM – 11:40 AM. Antes lunes, 8:00 AM – 9:40 AM");
  assert.equal(sayChange(change({ to: "" }), "es").detail, "sin decir, antes I-04 · jueves, 3:15 PM");
});

test("when only saving it failed, it's tried again in minutes, but not for ever", () => {
  const due = (failures: number, minutes: number, kind = "board") => dueToLook({ every: 120, tried: NOW - minutes * 60_000, failures, trouble: { kind, message: "" } }, NOW);
  assert.deepEqual([due(1, 4), due(1, 5), due(3, 5), due(4, 5), due(1, 5, "down")], [false, true, true, false, false]);
});
