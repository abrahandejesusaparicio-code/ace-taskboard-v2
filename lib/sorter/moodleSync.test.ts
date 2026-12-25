// node --test lib/sorter/
import { describe, test } from "node:test";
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
  courseId: 1,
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
  const { tasks } = await run(fake([pend(2, "TALLER II", FIS, "2026-10-10", "00:00", true)]));
  const t = tasks.find((x) => x.external_id === "moodle:FIS-014A:taller ii")!;
  assert.equal(t.priority, "high");
  assert.equal(t.status_note, NOTES.overdue);
});

test("an exam taken in class waits for its grade, and its grade finishes it", async () => {
  const key = "moodle:FIS-014A:prcial ii";
  const exam = pend(2, "PRCIAL II", FIS, "2026-10-10", "00:00", true);
  const act: Activity = { cmid: 2, instance: 2, module: "assign", title: "PRCIAL II", courseId: 1, course: FIS, due: exam.due, url: exam.url };
  const { tasks: none } = await run(fake([exam]));
  assert.ok(!none.some((x) => x.external_id === key), "it is over: nothing to add to the board");

  const store = new MemoryStore(seed);
  const ops = createOps(store);
  const see = async () => (await ops.listTasks({ status: "todas" })).find((x) => x.external_id === key)!;
  await syncMoodle(ops, fake([{ ...exam, overdue: false }], [act]), Date.parse("2026-10-05T15:00:00Z"));
  const before = (await see()).priority;
  await syncMoodle(ops, fake([exam], [act]), NOW);
  assert.deepEqual([(await see()).status_note, (await see()).priority, (await see()).completed], [NOTES.waiting, before, false], "Moodle still lists it");
  await syncMoodle(ops, fake([], [act]), NOW);
  assert.deepEqual([(await see()).status_note, (await see()).completed], [NOTES.waiting, false], "Moodle closed it");
  await syncMoodle(ops, fake([], [act], [2]), NOW);
  assert.equal((await see()).completed, true, "it was graded");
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
  const act = (cmid: number, title: string): Activity => ({ cmid, instance: cmid + 1000, module: "assign", title, courseId: 1, course: CIRC, due: { date: "2026-10-17", time: "23:59" }, url: "" });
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

describe("titles that repeat", () => {
  const act = (cmid: number, title: string, date: string, courseId = 1): Activity => ({ cmid, instance: cmid + 1000, module: "assign", title, courseId, course: CIRC, due: { date, time: "23:59" }, url: "" });
  const both = [act(20, "Taller 3", "2026-10-20"), act(21, "TALLER 3", "2026-10-27")];
  const mine = async (ops: ReturnType<typeof createOps>) => (await ops.listTasks({ status: "todas" })).filter((t) => t.external_id?.startsWith("moodle:IMP-08:taller 3")).map((t) => [t.external_id, t.due_date, t.completed]);

  test("two activities of one course are two tasks, and stay that way", async () => {
    const ops = createOps(new MemoryStore(seed));
    const src = fake([pend(21, "TALLER 3", CIRC, "2026-10-27", "23:59"), pend(20, "Taller 3", CIRC, "2026-10-20", "23:59")], both);
    const expected = [["moodle:IMP-08:taller 3", "2026-10-20", false], ["moodle:IMP-08:taller 3:21", "2026-10-27", false]];
    await syncMoodle(ops, src, NOW);
    assert.deepEqual((await mine(ops)).sort(), expected);
    const log = await syncMoodle(ops, src, NOW);
    assert.deepEqual((await mine(ops)).sort(), expected);
    assert.deepEqual(log.map((l) => l.action), ["sin cambios", "sin cambios"]);
  });

  test("handing in the first doesn't hide the second", async () => {
    const ops = createOps(new MemoryStore(seed));
    await syncMoodle(ops, fake([pend(20, "Taller 3", CIRC, "2026-10-20", "23:59")], both), NOW);
    await syncMoodle(ops, fake([pend(21, "TALLER 3", CIRC, "2026-10-27", "23:59")], both, [20]), NOW);
    assert.deepEqual((await mine(ops)).sort(), [["moodle:IMP-08:taller 3", "2026-10-20", true], ["moodle:IMP-08:taller 3:21", "2026-10-27", false]]);
    await syncMoodle(ops, fake([], both, [20, 21]), NOW);
    assert.deepEqual((await mine(ops)).map((t) => t[2]), [true, true]);
  });

  test("a course taken again: what was done the first time isn't this one", async () => {
    const ops = createOps(new MemoryStore(seed));
    await ops.createTask({ title: "Taller 3", due_date: "2026-02-10", due_time: "23:59", external_id: "moodle:IMP-08:taller 3", source: "moodle" });
    const [old] = (await ops.listTasks({ status: "todas" })).filter((t) => t.external_id === "moodle:IMP-08:taller 3");
    await ops.updateTask(old.id, { completed: true });
    const src = fake([pend(20, "Taller 3", CIRC, "2026-10-20", "23:59")], [both[0]]);
    await syncMoodle(ops, src, NOW);
    await syncMoodle(ops, src, NOW);
    assert.deepEqual((await mine(ops)).sort(), [["moodle:IMP-08:taller 3", "2026-02-10", true], ["moodle:IMP-08:taller 3:20", "2026-10-20", false]]);
    await syncMoodle(ops, fake([], [both[0]], [20]), NOW);
    assert.deepEqual((await mine(ops)).map((t) => t[2]), [true, true], "and it is completed by its own number");
  });

  test("without the list of activities nothing is lost", async () => {
    const ops = createOps(new MemoryStore(seed));
    const pending = [pend(20, "Taller 3", CIRC, "2026-10-20", "23:59"), pend(21, "TALLER 3", CIRC, "2026-10-27", "23:59")];
    await syncMoodle(ops, fake(pending, both), NOW);
    const down = { ...fake([pending[1]]), activities: async () => { throw new Error("caído"); } };
    const log = await syncMoodle(ops, down, NOW);
    assert.deepEqual((await mine(ops)).sort(), [["moodle:IMP-08:taller 3", "2026-10-20", false], ["moodle:IMP-08:taller 3:21", "2026-10-27", false]]);
    assert.ok(log.some((l) => l.action === "aviso" && /caído/.test(l.text)));
  });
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
