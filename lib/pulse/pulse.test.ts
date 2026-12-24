import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { analyze } from "../grades/analyze.ts";
import { timeline } from "../grades/history.ts";
import { resolveCourse } from "../grades/resolve.ts";
import { externalId } from "../sorter/moodle.ts";
import { demoData, demoTables } from "./demo.ts";
import { sessionOf } from "./session.ts";
import { emptyData, loadData, makeBackup, mergeBackup, saveData, type KeyValue } from "./storage.ts";

const NOW = Date.parse("2026-11-01T12:00:00-05:00");

function memory(): KeyValue & { map: Map<string, string>; writes: string[] } {
  const map = new Map<string, string>();
  const writes: string[] = [];
  return { map, writes, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void (writes.push(k), map.set(k, v)) };
}

describe("the demo term", () => {
  const data = demoData(NOW);
  const status = Object.fromEntries(Object.values(data.books).map((b) => [b.courseId, analyze(resolveCourse(b, data.overrides[b.courseId], data.policy, NOW))]));

  test("shows one course in each situation", () => {
    assert.deepEqual([9001, 9002, 9003, 9004, 9005, 9006].map((id) => status[id].status), ["recoverable", "critical", "on_track", "secured", "retake_only", "insufficient"]);
    for (const id of [8001, 8002, 8003]) assert.equal(status[id].final?.source, "moodle");
  });

  test("is consistent with itself: no mismatches, and the news carries the right points", () => {
    for (const a of Object.values(status)) assert.ok(!a.issues.some((i) => ["total_mismatch", "total_scale", "manual_sum", "manual_vs_moodle", "plan_outgrown"].includes(i.code)), a.course.book.name);
    for (const c of data.changes.filter((c) => c.itemId)) {
      const a = status[c.courseId];
      const leaf = a.course.roots.flatMap((r) => (r.kind === "category" ? r.children : [r])).find((l) => l.id === c.itemId)!;
      assert.ok(Math.abs(leaf.weight! * Number(c.to) - c.points!) < 0.06, `${c.itemName}: ${leaf.weight! * Number(c.to)} vs ${c.points}`);
    }
    assert.ok(timeline(status[9001].course).length > 4);
  });

  test("is still halfway on any date", () => {
    for (const day of ["2027-01-01", "2027-06-15", "2028-02-29"]) {
      const at = Date.parse(`${day}T09:00:00-05:00`);
      const d = demoData(at);
      const a = analyze(resolveCourse(d.books[9002], d.overrides[9002], d.policy, at));
      assert.equal(a.status, "critical", day);
    }
  });

  test("its tasks point at its grade items", () => {
    const keys = new Set(Object.values(data.books).flatMap((b) => b.items.map((i) => externalId({ code: b.code }, i.name))));
    const linked = demoTables(NOW).tasks.filter((t) => t.external_id);
    assert.ok(linked.length > 8);
    for (const t of linked) assert.ok(keys.has(String(t.external_id)), String(t.external_id));
  });
});

describe("what stays on the device", () => {
  test("survives a round trip and writes only what changed", () => {
    const store = memory();
    const data = demoData(NOW);
    assert.equal(saveData("t", store, data, null), true);
    assert.deepEqual(loadData("t", store), data);
    store.writes.length = 0;
    saveData("t", store, { ...data, readUntil: 5 }, data);
    assert.deepEqual(store.writes, ["t.readUntil"]);
  });

  test("a damaged key costs that key, not everything", () => {
    const store = memory();
    saveData("t", store, demoData(NOW), null);
    store.map.set("t.scenarios", "{oops");
    store.map.set("t.changes", '"text"');
    const back = loadData("t", store);
    assert.deepEqual([back.scenarios, back.changes], [[], []]);
    assert.equal(Object.keys(back.books).length, 9);
  });

  test("a damaged record costs that record, and is kept aside", () => {
    const store = memory();
    const data = demoData(NOW);
    saveData("t", store, data, null);
    const books = structuredClone(data.books) as Record<string, unknown>;
    books[9001] = { courseId: 9001, name: "no items" };
    books[9002] = null;
    store.map.set("t.books", JSON.stringify(books));
    store.map.set("t.scenarios", '[{"id":"a","name":"b","target":71,"updatedAt":1,"courses":{}},{"id":"no name"}]');
    const back = loadData("t", store);
    assert.equal(Object.keys(back.books).length, 7);
    assert.deepEqual(back.scenarios.map((s) => s.id), ["a"]);
    assert.equal(store.map.get("t.books.unreadable"), JSON.stringify(books));
    assert.ok(!store.map.has("t.changes.unreadable"), "sound keys leave no copy");
  });

  test("a number saved as text doesn't get into the rules", () => {
    const store = memory();
    store.map.set("t.policy", '{"passing":"75","retakeFrom":60}');
    store.map.set("t.sync", '{"grades":null}');
    const back = loadData("t", store);
    assert.deepEqual([back.policy.passing, back.policy.retakeFrom, back.sync.grades.state], [71, 60, "never"]);
  });

  test("new policy fields get their default in old saves", () => {
    const store = memory();
    store.map.set("t.policy", '{"passing":75}');
    const p = loadData("t", store).policy;
    assert.deepEqual([p.passing, p.retakeFrom, p.projection], [75, 61, "category"]);
  });

  test("a full disk is reported, not thrown", () => {
    const store = { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); } };
    assert.equal(saveData("t", store, emptyData(), null), false);
  });
});

describe("backups", () => {
  test("move everything to another device, without the sync status", () => {
    const store = memory();
    store.map.set("ace-series-tracker-v1", '[{"id":"x"}]');
    store.map.set("ace-theme", "dark");
    const backup = makeBackup(demoData(NOW), store);
    assert.ok(!("sync" in backup.data));
    const { data, extras } = mergeBackup(emptyData(), JSON.stringify(backup));
    assert.equal(Object.keys(data.books).length, 9);
    assert.equal(data.sync.grades.state, "never");
    assert.deepEqual(extras, { "ace-series-tracker-v1": [{ id: "x" }], "ace-theme": "dark" });
  });

  test("never replace something newer here with something older there", () => {
    const old = demoData(NOW);
    const text = JSON.stringify(makeBackup(old, memory()));
    const here = structuredClone(old);
    here.books[9001].fetchedAt = NOW + 1000;
    here.books[9001].items[0].score = 99;
    here.overrides[9001] = { ...here.overrides[9001], official: 80, updatedAt: NOW };
    delete here.books[9002];
    const { data } = mergeBackup(here, text);
    assert.equal(data.books[9001].items[0].score, 99);
    assert.equal(data.overrides[9001].official, 80);
    assert.ok(data.books[9002], "and what was missing comes in");
  });

  test("refuse files that aren't one", () => {
    for (const bad of ["", "[]", '{"app":"other","data":{}}', '{"app":"ace-taskboard","version":9,"data":{}}']) assert.throws(() => mergeBackup(emptyData(), bad));
  });

  test("only bring back the keys this app knows", () => {
    const { extras } = mergeBackup(emptyData(), JSON.stringify({ app: "ace-taskboard", version: 1, data: {}, extras: { "ace-theme": "light", "some-other-site": "x" } }));
    assert.deepEqual(Object.keys(extras), ["ace-theme"]);
  });
});

test("never signed in, signed out and expired are three different things", () => {
  const grades = (at: number | null, auth = false) => ({ at, auth });
  assert.equal(sessionOf({ access: "app", connected: false, grades: grades(null) }), "never");
  assert.equal(sessionOf({ access: "app", connected: false, grades: grades(5) }), "off");
  assert.equal(sessionOf({ access: "app", connected: false, grades: grades(5, true) }), "expired");
  // The token is still in its file, but Moodle no longer takes it.
  assert.equal(sessionOf({ access: "app", connected: true, grades: grades(5, true) }), "expired");
  assert.equal(sessionOf({ access: "app", connected: true, grades: grades(null) }), "on");
  assert.equal(sessionOf({ access: "app", connected: null, grades: grades(null) }), "checking");
  assert.equal(sessionOf({ access: "none", connected: false, grades: grades(null) }), "none");
  assert.equal(sessionOf({ access: "demo", connected: true, grades: grades(null) }), "on");
});
