import assert from "node:assert/strict";
import { test } from "node:test";
import { awaitsGrade, isExam } from "./exam.ts";

test("what is an exam, by its name", () => {
  for (const yes of ["Parcial 1", "Prcial II", "II PARCIAL", "Examen Final Escrito", "Exámenes", "Semestral", "Midterm exam", "1er Parcial de Cálculo"]) assert.ok(isExam(yes), yes);
  for (const no of ["Guía para el parcial", "Práctica del examen final", "Proyecto final", "Taller 3", "Quiz 2", "Evaluación parcialmente grupal", "Informe final", "Repaso: Parcial 2"]) assert.ok(!isExam(no), no);
});

test("it waits for its grade once it happened", () => {
  const now = Date.UTC(2027, 1, 10), day = 86_400_000;
  const at = (dueAt: number | null, closesAt: number | null, takes: boolean, title = "Parcial 1") => awaitsGrade(title, { dueAt, closesAt, takes }, now);
  assert.equal(at(now + day, null, true), false, "still to come");
  assert.equal(at(null, null, false), false, "without a date nobody knows");
  assert.equal(at(now - 1, null, false), true, "in class, just over");
  assert.equal(at(now - day, null, true), false, "Moodle takes files: it could be one to upload");
  assert.equal(at(now - 3 * day, null, true), true);
  assert.equal(at(now - day, now - 1, true), true, "closed");
  assert.equal(at(now - 3 * day, now - day, false, "Taller 1"), false, "only exams");
});
