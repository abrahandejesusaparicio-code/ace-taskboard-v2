// node --test lib/sorter/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classify, externalId, normalizeTitle, parseLongDate, prettyTitle, type Email } from "./moodle.ts";

const emails: Email[] = JSON.parse(readFileSync(new URL("./fixtures/moodle-2026-10.json", import.meta.url), "utf8"));
const byId = (id: string) => classify(emails.find((e) => e.id === id)!);

test("due date with course and exact time", () => {
  const ev = byId("f14");
  assert.equal(ev.kind, "due");
  if (ev.kind !== "due") return;
  assert.equal(ev.title, "TALLER POTENCIAL ELECTRICO");
  assert.deepEqual(ev.course, { code: "FIS-014A", name: "Física Aplicada II" });
  assert.deepEqual(ev.due, { date: "2026-10-16", time: "18:00" });
});

test("submission matches the due notice despite Moodle's double spaces", () => {
  const due = byId("f14");
  const sub = byId("f17");
  assert.equal(sub.kind, "submitted");
  if (due.kind !== "due" || sub.kind !== "submitted") return;
  assert.equal(externalId(sub.course, sub.title), externalId(due.course, due.title));
  assert.equal(externalId(sub.course, sub.title), "moodle:FIS-014A:taller potencial electrico");
});

test("overdue reads the original deadline", () => {
  const ev = byId("f04");
  assert.equal(ev.kind, "overdue");
  if (ev.kind === "overdue") assert.deepEqual(ev.due, { date: "2026-09-25", time: "23:59" });
});

test("seven-day digest yields its tasks", () => {
  const ev = byId("f06");
  assert.equal(ev.kind, "digest");
  if (ev.kind !== "digest") return;
  assert.equal(ev.items.length, 1);
  assert.equal(ev.items[0].title, "TALLER 4");
  assert.equal(ev.items[0].course?.code, "IMP-08");
  assert.deepEqual(ev.items[0].due, { date: "2026-10-08", time: "23:59" });
});

test("calendar: cancelled and new deadlines", () => {
  const c = byId("f11");
  assert.equal(c.kind, "cancelled");
  if (c.kind === "cancelled") assert.equal(c.title, "TALLER 6");
  const n = byId("f13");
  assert.equal(n.kind, "due");
  if (n.kind === "due") {
    assert.equal(normalizeTitle(n.title), "programacion modular asignacion no 4");
    assert.deepEqual(n.due, { date: "2026-10-20", time: "12:00" });
  }
});

test("quiz opening uses its closing date when the text has it", () => {
  const ev = classify({
    id: "x",
    date: "2026-08-27T05:00:12Z",
    from: "no_reply@ulatina.edu.pa",
    subject: "Abre en sábado, 29 de agosto de 2026, 00:00: Prueba Final",
    snippet: "",
    body: "El cuestionario Prueba Final del curso UDH-B1-001-FIS-006A-26-02-G1 - Cálculo Diferencial abre próximamente. Apertura: sábado, 29 de agosto de 2026, 00:00 Cierre: domingo, 6 de septiembre de 2026, 23:59",
  });
  assert.equal(ev.kind, "opens");
  if (ev.kind === "opens") {
    assert.deepEqual(ev.due, { date: "2026-09-06", time: "23:59" });
    assert.equal(ev.course?.code, "FIS-006A");
  }
});

test("feedback, forum digests, professor messages and direct mail", () => {
  assert.equal(byId("f09").kind, "feedback");
  assert.equal(byId("f19").kind, "ignored");
  assert.equal(byId("f10").kind, "ai");
  assert.equal(byId("f20").kind, "ai");
});

test("only university senders are read", () => {
  const ev = classify({ id: "x", date: "", from: "UNIV_LATINA_PANAMA@webposonline.com", subject: "Nota de Débito", snippet: "" });
  assert.equal(ev.kind, "ignored");
});

test("helpers", () => {
  assert.deepEqual(parseLongDate("jueves, 1 de octubre de 2026, 23:59"), { date: "2026-10-01", time: "23:59" });
  assert.equal(prettyTitle("DISENE UN PROGRAMA EN C++ QUE CARGUE UN ARREGLO DE DOS DIMENSIONES"), "Disene un Programa en C++ que Cargue un Arreglo de Dos Dimensiones");
  assert.equal(prettyTitle("Lab#4LeyProporciones"), "Lab#4LeyProporciones");
  assert.equal(normalizeTitle("DISEÑE UN PROGRAMA CON ARREGLO DE  UNA DIMENSION"), "disene un programa con arreglo de una dimension");
});
