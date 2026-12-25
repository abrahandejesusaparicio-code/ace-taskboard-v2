import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readPlace, sortPeople, type Person } from "./people.ts";

describe("whether they were let in", () => {
  it("reads the answer", () => {
    assert.deepEqual(readPlace({ status: "waiting", owner: false, waiting: 0 }, null), { status: "waiting", owner: false, waiting: 0, door: true });
    assert.deepEqual(readPlace({ status: "in", owner: true, waiting: 2 }, null), { status: "in", owner: true, waiting: 2, door: true });
  });
  it("a board without a door takes whoever has an account", () => assert.deepEqual(readPlace(null, { code: "PGRST202" }), { status: "in", owner: false, waiting: 0, door: false }));
  it("without an answer it doesn't guess", () => {
    for (const [data, error] of [[null, { code: "no_session" }], [null, {}], [null, null], [{ status: "admin" }, null], [{}, null]] as const) assert.equal(readPlace(data, error), null);
  });
  it("the first to ask is the first in line, and the owner isn't in it", () => {
    const p = (id: string, status: Person["status"], owner = false): Person => ({ id, status, owner, email: "", name: null, asked_at: "" });
    const { waiting, inside, blocked } = sortPeople([p("new", "waiting"), p("old", "waiting"), p("me", "in", true), p("friend", "in"), p("no", "blocked")]);
    assert.deepEqual([waiting, inside, blocked].map((x) => x.map((y) => y.id)), [["old", "new"], ["friend"], ["no"]]);
  });
});
