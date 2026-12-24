// node --test lib/sorter/
import { test } from "node:test";
import assert from "node:assert/strict";
import { createOps } from "../ace-ops/ops.ts";
import { MemoryStore, type Row, type Store } from "../ace-ops/store.ts";
import { LOCAL_SEED } from "../localSeed.ts";
import type { Activity, MoodleSource, Pending } from "./moodleApi.ts";
import { panamaDue } from "./moodleApi.ts";
import { syncMoodle } from "./moodleSync.ts";
import { NOTES } from "./plan.ts";

const seed: Store = {
  label: "semilla",
  all: async (t) => structuredClone((LOCAL_SEED[t] ?? []) as Row[]),
  insert: async () => [],
  update: async () => [],
  remove: async () => [],
};

const NOW = Date.parse("2026-10-18T15:00:00Z");
const FIS = { code: "FIS-014A", name: "Física Aplicada II" };
const CIRC = { code: "IMP-08", name: "Circuitos Eléctricos I" };

function fake(pending: Pending[], acts: Activity[] = [], submitted: number[] = []): MoodleSource & { asked: number[] } {
  const asked: number[] = [];
  return {
    asked,
    pending: async () => pending,
    activities: async () => acts,
    finished: async (a) => {
      asked.push(a.cmid);
      return submitted.includes(a.cmid);
    },
  };
}

const pend = (cmid: number, title: string, course: typeof FIS, date: string, time: string, overdue = false): Pending => ({
  cmid,
  module: "assign",
  title,
  course,
  due: { date, time },
  url: `https://moodle/x?id=${cmid}`,
  overdue,
});

async function run(src: MoodleSource) {
  const store = new MemoryStore(seed);
  const ops = createOps(store);
  const log = await syncMoodle(ops, src, NOW);
  const tasks = await ops.listTasks({ status: "todas" });
  return { log, tasks, ops, store };
}

test("Panama time is UTC−5", () => {
  assert.deepEqual(panamaDue(Date.parse("2026-12-10T05:00:00Z") / 1000), { date: "2026-12-10", time: "00:00" });
});

test("pending work becomes a task with subject, exact due date and priority", async () => {
  const { log, tasks } = await run(fake([pend(1, "TALLER 7", CIRC, "2026-10-19", "23:59")]));
  const t = tasks.find((x) => x.external_id === "moodle:IMP-08:taller 7");
  assert.ok(t, "created");
  assert.equal(t.title, "Taller 7");
  assert.equal(t.subject_id, "sub-circ1");
  assert.equal(t.due_date, "2026-10-19");
  assert.equal(t.due_time, "23:59");
  assert.equal(t.priority, "high");
  assert.equal(t.source, "moodle");
  assert.equal(log[0].action, "creada");
});

test("overdue and not submitted: high priority with the overdue note", async () => {
  const { tasks } = await run(fake([pend(2, "PRCIAL II", FIS, "2026-10-10", "00:00", true)]));
  const t = tasks.find((x) => x.external_id === "moodle:FIS-014A:prcial ii")!;
  assert.equal(t.priority, "high");
  assert.equal(t.status_note, NOTES.overdue);
});

test("running twice doesn't duplicate", async () => {
  const src = fake([pend(1, "Taller 7", CIRC, "2026-10-19", "23:59")]);
  const store = new MemoryStore(seed);
  const ops = createOps(store);
  await syncMoodle(ops, src, NOW);
  const log2 = await syncMoodle(ops, src, NOW);
  const all = await ops.listTasks({ status: "todas" });
  assert.equal(all.filter((t) => t.external_id === "moodle:IMP-08:taller 7").length, 1);
  assert.equal(log2[0].action, "sin cambios");
});

test("a task typed by hand is adopted instead of duplicated, and its date corrected", async () => {
  // seed has "Taller 6 (guía para el examen)" in Circuitos due 2026-10-16 00:00
  const { tasks, log } = await run(fake([pend(3, "Taller 6", CIRC, "2026-10-24", "23:59")]));
  const hits = tasks.filter((t) => /^Taller 6/.test(t.title));
  assert.equal(hits.length, 1);
  assert.equal(hits[0].external_id, "moodle:IMP-08:taller 6");
  assert.equal(hits[0].due_date, "2026-10-24");
  assert.equal(log[0].action, "actualizada");
});

test("only a confirmed submission completes a task Moodle stopped listing", async () => {
  const act = (cmid: number, title: string): Activity => ({ cmid, instance: cmid + 1000, module: "assign", title, course: CIRC, due: { date: "2026-10-17", time: "23:59" }, url: "" });
  // first run creates both; second run: Moodle lists neither, one was submitted
  const store = new MemoryStore(seed);
  const ops = createOps(store);
  await syncMoodle(ops, fake([pend(10, "Taller 8", CIRC, "2026-10-17", "23:59"), pend(11, "Taller 9", CIRC, "2026-10-17", "23:59")]), NOW - 2 * 86_400_000);
  const src = fake([], [act(10, "Taller 8"), act(11, "Taller 9")], [10]);
  const log = await syncMoodle(ops, src, NOW);
  const all = await ops.listTasks({ status: "todas" });
  const t8 = all.find((t) => t.title === "Taller 8")!;
  const t9 = all.find((t) => t.title === "Taller 9")!;
  assert.equal(t8.completed, true);
  assert.equal(t8.status_note, NOTES.submitted);
  assert.equal(t9.completed, false);
  assert.equal(t9.status_note, NOTES.overdue, "past due, not submitted");
  assert.deepEqual(src.asked.sort(), [10, 11]);
  assert.ok(log.some((l) => l.action === "completada"));
});

test("courses not in the current schedule are ignored", async () => {
  const { tasks, log } = await run(fake([pend(4, "Taller viejo", { code: "MAT-001", name: "Cálculo I" }, "2026-10-20", "12:00")]));
  assert.equal(tasks.filter((t) => t.title === "Taller viejo").length, 0);
  assert.equal(log[0].action, "ignorado");
});

test("a task you completed by hand is left alone", async () => {
  // seed: "Taller Potencial Eléctrico" (Física) is completed
  const { tasks } = await run(fake([pend(5, "Taller Potencial Eléctrico", FIS, "2026-10-16", "18:00")]));
  const t = tasks.find((x) => x.title === "Taller Potencial Eléctrico")!;
  assert.equal(t.completed, true);
});

test("roman numerals stay uppercase in shouted titles", async () => {
  const { prettyTitle } = await import("./moodle.ts");
  assert.equal(prettyTitle("PRCIAL II"), "Prcial II");
  assert.equal(prettyTitle("EXAMEN PARCIAL III DE FISICA"), "Examen Parcial III de Fisica");
  assert.equal(prettyTitle("TALLER I"), "Taller I");
});
