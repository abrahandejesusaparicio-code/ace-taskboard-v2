import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { pdfError } from "./pdfError.ts";

const es = (a: string) => a;
const en = (_: string, b: string) => b;

describe("why a PDF couldn't be read", () => {
  test("from the native side and from any browser", () => {
    for (const said of ["No se pudo conectar con el servidor (io: Network is unreachable (os error 101)).", "Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource."]) {
      assert.equal(pdfError(said, es), "No se pudo conectar con el servidor. Revisa tu conexión.");
      assert.equal(pdfError(said, en), "The server couldn't be reached. Check your connection.");
    }
    assert.equal(pdfError("", es), "No se pudo leer el PDF.");
  });

  test("everything the server says is known here", () => {
    const said = ["app/api/extract/route.ts", "app/api/schedule/extract/route.ts", "lib/server/owner.ts"].flatMap((f) => [...readFileSync(f, "utf8").matchAll(/error: "([^"]+)"/g)].map((m) => m[1]));
    assert.ok(said.length > 18);
    for (const one of said) {
      const whole = one.startsWith("Could not analyze") ? `${one}Your credit balance is too low.` : one;
      assert.notEqual(pdfError(whole, es), whole);
      assert.match(pdfError(whole, es), /PDF|horario|tareas|clave/);
    }
    assert.equal(pdfError("Could not analyze the schedule PDF. Your credit balance is too low.", es), "El servidor no pudo leer el PDF: Your credit balance is too low.");
  });
});
