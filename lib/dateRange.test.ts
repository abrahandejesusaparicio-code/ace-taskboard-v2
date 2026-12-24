import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, mondayOf, monthWeeks, toISODate } from "./dateRange.ts";

const iso = (d: Date) => toISODate(d);

test("a week starts on Monday, Sundays included", () => {
  assert.equal(iso(mondayOf(new Date(2026, 11, 24))), "2026-12-21"); // a Thursday
  assert.equal(iso(mondayOf(new Date(2026, 11, 27))), "2026-12-21"); // a Sunday
  assert.equal(iso(mondayOf(new Date(2026, 11, 28))), "2026-12-28"); // a Monday
});

test("a month has only the weeks it needs, whole and in order", () => {
  for (let m = 0; m < 48; m++) {
    const [y, month] = [2026 + Math.floor(m / 12), m % 12];
    const weeks = monthWeeks(y, month);
    const days = weeks.flat();
    assert.ok(weeks.length >= 4 && weeks.length <= 6 && weeks.every((w) => w.length === 7 && w[0].getDay() === 1), `${y}-${month + 1}`);
    assert.equal(days.filter((d) => d.getMonth() === month).length, new Date(y, month + 1, 0).getDate());
    assert.ok(weeks[weeks.length - 1].some((d) => d.getMonth() === month) && weeks[0].some((d) => d.getMonth() === month));
    assert.ok(days.every((d, i) => i === 0 || iso(d) === iso(addDays(days[i - 1], 1))));
  }
  assert.equal(monthWeeks(2027, 1).length, 4); // February 2027 starts on a Monday
});
