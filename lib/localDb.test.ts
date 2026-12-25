import assert from "node:assert/strict";
import { test } from "node:test";

const kept = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) } });
const { deviceDb } = await import("./localDb.ts");

// Without an account the board hears of its own changes from here, and lib/live.ts reads what they say.
test("a change tells whoever follows that table, in the shape the server uses", async () => {
  const db = deviceDb("test.tables");
  const said: unknown[] = [];
  const channel = db.channel().on("postgres_changes", { table: "tasks" }, (c) => said.push([c.eventType, c.old.id])).subscribe();
  await db.from("tasks").insert({ title: "a" });
  await db.from("subjects").insert({ name: "b" });
  await db.from("tasks").delete().not("id", "is", null);
  await new Promise((done) => setTimeout(done, 5));
  assert.deepEqual(said, [["*", undefined], ["*", undefined]]);
  await db.removeChannel(channel);
});
