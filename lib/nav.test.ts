import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isUsual, MENU, menuOrder, moved } from "./nav.ts";
import { parseRoute } from "./route.ts";

describe("the menu's order", () => {
  it("is the usual one until somebody changes it", () => {
    for (const nothing of [undefined, null, "tasks", {}, []]) assert.deepEqual(menuOrder(nothing), MENU);
    assert.ok(isUsual(menuOrder(undefined)));
  });
  it("forgets what was removed or repeated, and never loses a screen", () => {
    assert.deepEqual(menuOrder(["calendar", "series", "calendar", 3, "home"]), ["calendar", "home", "tasks", "subjects", "simulator", "settings"]);
  });
  it("moves one and keeps the rest in order", () => {
    const order = moved([...MENU], 4, 1);
    assert.deepEqual(order, ["home", "calendar", "tasks", "subjects", "simulator", "settings"]);
    assert.equal(isUsual(order), false);
    assert.deepEqual(moved(order, 0, -1), order);
    assert.deepEqual(moved(order, 5, 6), order);
  });
  it("a bookmark to the removed Series screen lands on Home", () => assert.equal(parseRoute("#/series").view, "home"));
});
