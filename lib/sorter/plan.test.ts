// node --test lib/sorter/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createOps } from "../ace-ops/ops.ts";
import { MemoryStore, type Row, type Store } from "../ace-ops/store.ts";
import { LOCAL_SEED } from "../localSeed.ts";
import type { Email } from "./moodle.ts";
import { NOTES, Sorter } from "./plan.ts";

const emails: Email[] = JSON.parse(readFileSync(new URL("./fixtures/moodle-2026-10.json", import.meta.url), "utf8"));

/** The local seed (subjects, courses, tasks) as a read-only source. */
const seed: Store = {
  label: "semilla",
  all: async (t) => structuredClone((LOCAL_SEED[t] ?? []) as Row[]),
  insert: async () => [],
  update: async () => [],
  remove: async () => [],
};

async function runOnce(now = Date.parse("2026-10-16T22:00:00Z")) {
  const store = new MemoryStore(seed);
  const sorter = new Sorter(createOps(store), now);
  const log = await sorter.run(emails);
  const tasks = await createOps(store).listTasks({ status: "todas" });
  return { store, log, tasks, find: (title: RegExp) => tasks.filter((t) => title.test(t.title)) };
}

test("deadlines become tasks with their subject, and submissions complete them", async () => {
  const { find } = await runOnce();
  const [t1] = find(/^Taller 1$/);
  assert.ok(t1, "Taller 1 created");
  assert.equal(t1.completed, true);
  assert.equal(t1.status_note, NOTES.submitted);
  assert.equal(t1.subject_id, "sub-circ1");
  assert.equal(t1.due_date, "2026-09-18");
  assert.equal(t1.external_id, "moodle:IMP-08:taller 1");
});

test("a manual task is matched instead of duplicated, and the latest date wins", async () => {
  const { find } = await runOnce();
  const t4 = find(/^Taller 4/);
  assert.equal(t4.length, 1);
  assert.deepEqual([t4[0].due_date, t4[0].due_time], ["2026-10-20", "23:59"]);
  assert.equal(find(/Programación Modular/).length, 1);
});

test("a cancelled deadline marks the task and silences later reminders", async () => {
  const { find, log } = await runOnce();
  const [t6] = find(/^Taller 6/);
  assert.equal(t6.completed, true);
  assert.equal(t6.status_note, NOTES.cancelled);
  const after = log.filter((l) => /Taller 6/.test(l.text) && l.email.date > "2026-10-14");
  assert.ok(after.every((l) => l.action === "ignorado"));
});

test("past-term courses don't create tasks", async () => {
  const { find } = await runOnce();
  assert.equal(find(/Prueba Final/).length, 0);
});

test("running again changes nothing (emails are remembered)", async () => {
  const store = new MemoryStore(seed);
  await new Sorter(createOps(store)).run(emails);
  const before = JSON.stringify(await store.all("tasks"));
  const second = await new Sorter(createOps(store)).run(emails);
  assert.equal(second.length, 0);
  assert.equal(JSON.stringify(await store.all("tasks")), before);
});

const mail = (id: string, date: string, from: string, subject: string, snippet = ""): Email => ({ id, date, from, subject, snippet });

test("digest markers ('* ', '[1] * ') don't end up in task titles", async () => {
  const store = new MemoryStore(seed);
  await new Sorter(createOps(store), Date.parse("2026-10-08T12:00:00Z")).run([
    mail("d1", "2026-10-08T12:00:00Z", "no_reply@ulatina.edu.pa", "Tiene tareas con fecha de entrega en 7 días",
      "Estas actividades vencerán en jueves, 15 de octubre de 2026. [1] * EXAMEN 1 en curso UDH-B1-001-IMP-08-26-03-G1 - Circuitos Eléctricos I Vencimiento: 10:10 PM"),
  ]);
  const titles = (await createOps(store).listTasks({ status: "todas" })).map((t) => t.title);
  assert.ok(titles.includes("Examen 1"), titles.join(" | "));
  assert.ok(!titles.some((t) => /^\[|^\*/.test(t)));
});

test("a calendar title cut with '...' matches the full task instead of duplicating it", async () => {
  const store = new MemoryStore(seed);
  const cal = "calendar-notification@google.com";
  const log = await new Sorter(createOps(store)).run([
    mail("v1", "2026-10-01T12:00:00Z", "no_reply@ulatina.edu.pa", "Vence el martes, 6 de octubre de 2026, 23:59: DISENE UN PROGRAMA EN C++ QUE CARGUE UN ARREGLO DE DOS DIMENSIONES",
      "La tarea DISENE UN PROGRAMA EN C++ QUE CARGUE UN ARREGLO DE DOS DIMENSIONES del curso UDH-B1-001-FIS-009-26-03-G1 - Programación II vence pronto."),
    mail("c1", "2026-10-02T12:00:00Z", cal, "Nuevo evento: Vencimiento de DISENE UN PROGRAMA EN C++ QUE CARGUE UN AR... mar 6 de oct de 2026 11:59pm (GMT-5)"),
    mail("c2", "2026-10-02T13:00:00Z", cal, "Nuevo evento: Vencimiento de ALGO MUY LARGO QUE NO EXISTE... mar 6 de oct de 2026 11:59pm (GMT-5)"),
  ]);
  const tasks = await createOps(store).listTasks({ status: "todas" });
  assert.equal(tasks.filter((t) => /^Disene un Programa en C\+\+/.test(t.title)).length, 1);
  assert.equal(tasks.filter((t) => /\.\.\.$/.test(t.title)).length, 0);
  assert.equal(log.find((l) => l.email.id === "c2")?.action, "ignorado");
});

test("a course whose code differs between the schedule and Moodle is matched by name", async () => {
  const renamed: Store = {
    ...seed,
    all: async (t) =>
      structuredClone((LOCAL_SEED[t] ?? []) as Row[]).map((r) => (t === "courses" && r.code === "FIS-014A" ? { ...r, code: "IIE-007" } : r)),
  };
  const store = new MemoryStore(renamed);
  const log = await new Sorter(createOps(store)).run([
    mail("p1", "2026-10-14T12:00:00Z", "no_reply@ulatina.edu.pa", "Vence el viernes, 16 de octubre de 2026, 18:00: TALLER CAMPO MAGNETICO",
      "La tarea TALLER CAMPO MAGNETICO del curso UDH-B1-001-FIS-014A-26-03-G2 - Física Aplicada II vence pronto."),
  ]);
  assert.equal(log[0].action, "creada", log[0].text);
  const [t] = (await createOps(store).listTasks({ status: "todas" })).filter((t) => t.title === "Taller Campo Magnetico");
  assert.ok(t?.subject_id, "has the Física Aplicada II subject");
});

test("a deadline notice that arrives after the deadline doesn't create a task, but 'Vencida' does", async () => {
  const store = new MemoryStore(seed);
  const cal = "calendar-notification@google.com";
  const log = await new Sorter(createOps(store)).run([
    mail("l1", "2026-10-07T12:00:00Z", cal, "Nuevo evento: Vencimiento de TALLER 9 mar 6 de oct de 2026 11:59pm (GMT-5)"),
    mail("l2", "2026-10-07T13:00:00Z", "no_reply@ulatina.edu.pa", "Vencida: TALLER 10",
      "TALLER 10, del curso UDH-B1-001-IMP-08-26-03-G1 - Circuitos Eléctricos I venció el martes, 6 de octubre de 2026, 23:59."),
  ]);
  assert.equal(log.find((l) => l.email.id === "l1")?.action, "ignorado");
  const tasks = await createOps(store).listTasks({ status: "todas" });
  assert.equal(tasks.filter((t) => t.title === "Taller 9").length, 0);
  const [t10] = tasks.filter((t) => t.title === "Taller 10");
  assert.equal(t10?.priority, "high");
  assert.equal(t10?.status_note, NOTES.overdue);
  assert.equal(t10?.subject_id, "sub-circ1");
});

test("a task created from the calendar gets its subject from a later Moodle notice", async () => {
  const store = new MemoryStore(seed);
  await new Sorter(createOps(store), Date.parse("2026-10-01T12:00:00Z")).run([
    mail("s1", "2026-10-01T12:00:00Z", "calendar-notification@google.com", "Nuevo evento: Vencimiento de TALLER 11 mar 20 de oct de 2026 11:59pm (GMT-5)"),
    mail("s2", "2026-10-18T12:00:00Z", "no_reply@ulatina.edu.pa", "Vence el martes, 20 de octubre de 2026, 23:59: TALLER 11",
      "La tarea TALLER 11 del curso UDH-B1-001-IMP-08-26-03-G1 - Circuitos Eléctricos I vence pronto."),
  ]);
  const [t] = (await createOps(store).listTasks({ status: "todas" })).filter((t) => t.title === "Taller 11");
  assert.equal(t?.subject_id, "sub-circ1");
});
