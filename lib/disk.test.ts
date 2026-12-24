import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Disk, nativeDisk, type NativeDisk } from "./disk.ts";

/** Behaves like Disk.kt across Android's bridge. */
const phone = (files = new Map<string, string>(), room = Infinity) => ({
  files,
  native: {
    getItem: (k) => files.get(k),
    setItem: (k, v) => files.size < room || files.has(k) ? (files.set(k, v), true) : false,
    removeItem: (k) => void files.delete(k),
    keys: () => JSON.stringify([...files.keys()]),
  } satisfies NativeDisk,
});
const web = (values: Record<string, string> = {}): Disk => ({
  getItem: (k) => values[k] ?? null,
  setItem: (k, v) => void (values[k] = v),
  removeItem: (k) => void delete values[k],
  keys: () => Object.keys(values),
});

describe("what the Android app saves", () => {
  it("is read back, listed and removed", () => {
    const d = nativeDisk(phone().native, web());
    assert.equal(d.getItem("a"), null);
    d.setItem("a", "1");
    d.setItem("b", "");
    assert.equal(d.getItem("a"), "1");
    assert.equal(d.getItem("b"), "");
    assert.deepEqual(d.keys(), ["a", "b"]);
    d.removeItem("a");
    assert.equal(d.getItem("a"), null);
  });

  it("says when there is no room", () => {
    const d = nativeDisk(phone(new Map([["disk.moved", "1"]]), 1).native, web());
    assert.throws(() => d.setItem("a", "1"));
  });

  it("takes over what the first version had, once, and never over something newer", () => {
    const { files, native } = phone(new Map([["theme", "dark"]]));
    const old = web({ theme: "light", series: "[1]" });
    const d = nativeDisk(native, old);
    assert.equal(d.getItem("series"), "[1]");
    assert.equal(d.getItem("theme"), "dark");
    d.removeItem("series");
    assert.equal(nativeDisk(native, old).getItem("series"), null);
    assert.equal(files.size, 2);
  });

  it("tries again later if the move didn't fit", () => {
    const files = new Map<string, string>();
    const old = web({ a: "1", b: "2" });
    nativeDisk(phone(files, 1).native, old);
    assert.equal(files.has("disk.moved"), false);
    assert.deepEqual(nativeDisk(phone(files).native, old).keys(), ["a", "b"]);
  });
});
