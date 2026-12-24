import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { inEnglish } from "./said.ts";

test("everything the native side can say has its English", () => {
  const missing: string[] = [];
  for (const file of ["files", "folders", "convert", "handin", "net", "lib"]) {
    const source = readFileSync(new URL(`../src-tauri/src/${file}.rs`, import.meta.url), "utf8").split(/#\[cfg\(test\)\]\s*mod tests/)[0].replace(/^\s*\/\/.*$/gm, "");
    for (const [, text] of source.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
      // A sentence, and not a name, a path or code.
      if (!/^[A-ZÁÉÍÓÚ«].*[a-záéíóú] [a-záéíóú]/.test(text)) continue;
      const said = text.replace(/\{[^}]*\}/g, "X");
      if (inEnglish(said) === said) missing.push(`${file}: ${text}`);
    }
  }
  assert.deepEqual(missing, []);
});

test("what changes stays, and what isn't known is left as it is", () => {
  assert.equal(inEnglish("Moodle no dio el archivo (respuesta 500)."), "Moodle didn't give the file (answer 500).");
  assert.equal(inEnglish("«Mi $& carpeta» es un enlace a otro lugar, así que no se usa."), "“Mi $& carpeta” is a link to somewhere else, so it isn't used.");
  assert.equal(inEnglish("Can't find data record in database."), "Can't find data record in database.");
});
