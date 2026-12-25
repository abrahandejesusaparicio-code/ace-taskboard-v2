import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fromLink, GAVE_UP, LASTS, newTrip, readBack, readTrip } from "./trip.ts";
import { authText } from "./words.ts";

const es = (a: string) => a;

describe("the way to Google and back", () => {
  it("each trip is its own, and ends", () => {
    const [a, b] = [newTrip(1000), newTrip(1000)];
    assert.match(a.id, /^[0-9a-f]{32}$/);
    assert.notEqual(a.id, b.id);
    assert.deepEqual(readTrip(JSON.stringify(a), 2000), a);
    for (const late of [1000 + LASTS, 999]) assert.equal(readTrip(JSON.stringify(a), late), null);
    for (const no of [null, "", "{", "3", '{"at":1000}', '{"id":"","at":1000}']) assert.equal(readTrip(no, 1000), null);
  });
  it("only takes the link of its own trip", () => {
    const trip = newTrip(0);
    assert.equal(fromLink(`com.ace.taskboard.v2://entrar/${trip.id}?code=x&a=1#`, trip), "code=x&a=1");
    for (const no of ["", `com.ace.taskboard.v2://entrar/${trip.id}`, "com.ace.taskboard.v2://entrar/otro?code=x", `com.ace.taskboard.v2://otro/${trip.id}?code=x`]) assert.equal(fromLink(no, trip), null);
  });
  it("tells a code from a no, and says why", () => {
    assert.equal(readBack("code=abc"), "abc");
    assert.throws(() => readBack("error=access_denied&error_description=The+user+denied"), { code: GAVE_UP });
    const closed = { code: "signup_disabled", message: "Signups not allowed for this instance" };
    assert.throws(() => readBack("error=access_denied&error_code=signup_disabled&error_description=Signups+not+allowed+for+this+instance"), closed);
    assert.equal(authText(closed, es), "Este tablero no acepta cuentas nuevas.");
    assert.throws(() => readBack(""), { code: undefined });
  });
});
