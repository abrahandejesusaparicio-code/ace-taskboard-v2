import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readPlace, sortPeople, type Person } from "./people.ts";

describe("who is in", () => {
  it("reads the answer", () => {
    assert.deepEqual(readPlace({ status: "in", owner: true }, null), { status: "in", owner: true, door: true });
    assert.deepEqual(readPlace({ status: "blocked", owner: false }, null), { status: "blocked", owner: false, door: true });
  });
  it("a board without people.sql takes whoever has an account", () => assert.deepEqual(readPlace(null, { code: "PGRST202" }), { status: "in", owner: false, door: false }));
  it("without an answer it doesn't guess", () => {
    for (const [data, error] of [[null, { code: "no_session" }], [null, {}], [null, null], [{ status: "admin" }, null], [{}, null]] as const) assert.equal(readPlace(data, error), null);
  });
  it("the owner isn't in the list", () => {
    const p = (id: string, status: Person["status"], owner = false): Person => ({ id, status, owner, email: "", name: null, asked_at: "" });
    const { inside, blocked } = sortPeople([p("me", "in", true), p("friend", "in"), p("no", "blocked")]);
    assert.deepEqual([inside, blocked].map((x) => x.map((y) => y.id)), [["friend"], ["no"]]);
  });
});
