import assert from "node:assert/strict";
import { test } from "node:test";

/** What a browser keeps: its keys are the object's own, like in localStorage. */
class Kept {
  [key: string]: unknown;
  getItem(key: string) {
    return this[key] ?? null;
  }
  setItem(key: string, value: string) {
    this[key] = value;
  }
  removeItem(key: string) {
    delete this[key];
  }
}

let page = 0;
/** Opens the page with this kept from before, and tells what is left. */
async function open(before: Record<string, string>) {
  const kept = Object.assign(new Kept(), before);
  Object.defineProperty(globalThis, "window", { value: {}, configurable: true });
  Object.defineProperty(globalThis, "localStorage", { value: kept, configurable: true });
  const { DEMO } = (await import(`./demoFlag.ts?page=${++page}`)) as typeof import("./demoFlag.ts");
  return { DEMO, kept: { ...kept } };
}

const real = { "pulse.v1.books": "mine", "ace-theme": "dark" };

test("an example left open by an earlier version is made again, and nothing real is touched", async () => {
  const { DEMO, kept } = await open({ ...real, "pulse.demo.on": "1", "pulse.demo.books": "old", "pulse.demo.tables": "old" });
  assert.equal(DEMO, true);
  assert.deepEqual(kept, { ...real, "pulse.demo.on": "2" });
});

test("one made by this version stays as it was left", async () => {
  const before = { ...real, "pulse.demo.on": "2", "pulse.demo.books": "with what was tried" };
  assert.deepEqual(await open(before), { DEMO: true, kept: before });
});

test("without the example, nothing changes", async () => {
  assert.deepEqual(await open(real), { DEMO: false, kept: real });
});
