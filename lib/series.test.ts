import assert from "node:assert/strict";
import { test } from "node:test";
import { finishEpisode, isLink, newSeries, parsePosition, positionOf, readSeries, undoFinish } from "./series.ts";

test("the place in an episode reads and writes the same way", () => {
  for (const [typed, shown] of [["35", "35:00"], ["35:25", "35:25"], ["1:05:25", "1:05:25"], ["75:10", "1:15:10"], ["", "0:00"], [" 7:05 ", "7:05"]]) {
    const p = parsePosition(typed);
    assert.ok(p, typed);
    assert.equal(positionOf({ season: 1, episode: 1, url: "", ...p }), shown);
  }
  for (const bad of ["abc", "35:61", "1:75:00", "1:2:3:4", "-5", "35:"]) assert.equal(parsePosition(bad), null, bad);
});

test("finishing an episode moves on and can be undone", () => {
  const s = { ...newSeries("a", "Uno", "anime"), current: { season: 2, episode: 7, hours: 0, minutes: 21, seconds: 3, url: "https://x.test/2x7" } };
  const next = finishEpisode(s, new Date("2026-12-24T12:00:00Z"));
  assert.deepEqual(next.current, { season: 2, episode: 8, hours: 0, minutes: 0, seconds: 0, url: "" });
  assert.equal(next.finished.length, 1);
  assert.deepEqual(undoFinish(next), s);
  assert.equal(undoFinish(s), s);
});

test("a list from the first version is read as it is; a broken one is never taken for empty", () => {
  const old = [{ id: "w", title: "W", category: "live-action", current: { season: 1, episode: 4, hours: 0, minutes: 0, url: "" }, finished: [] }];
  assert.deepEqual(readSeries(JSON.stringify(old)), old);
  assert.deepEqual(readSeries(null), []);
  assert.equal(readSeries("{oops"), null);
  assert.equal(readSeries(JSON.stringify([{ id: 1 }])), null);
});

test("links are web links or nothing", () => {
  assert.ok(isLink("") && isLink("https://a.test/x"));
  assert.ok(!isLink("javascript:alert(1)") && !isLink("x"));
});
