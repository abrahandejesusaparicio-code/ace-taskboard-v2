// Why a PDF couldn't be read, for the student. The server says it in English (app/api/extract,
// app/api/schedule/extract and lib/server/owner.ts), the native side in Spanish, and each browser in
// its own words.

import type { T } from "./moodle/rules.ts";

const KNOWN: [RegExp, string, string][] = [
  [/^No se pudo conectar con el servidor|failed to fetch|load failed|networkerror/i, "No se pudo conectar con el servidor. Revisa tu conexión.", "The server couldn't be reached. Check your connection."],
  [/too large/i, "Ese PDF pesa más de 12 MB.", "That PDF is over 12 MB."],
  [/is empty/i, "Ese PDF está vacío.", "That PDF is empty."],
  [/upload|^No PDF file/i, "Ese archivo no se pudo leer como PDF.", "That file couldn't be read as a PDF."],
  [/^No tasks were found/i, "No encontré tareas en ese PDF.", "I found no tasks in that PDF."],
  [/^No class schedule/i, "No encontré un horario en ese PDF.", "I found no schedule in that PDF."],
  [/did not return/i, "No se entendió ese PDF. Prueba con uno más claro.", "That PDF couldn't be understood. Try a clearer one."],
  [/^Sign in/, "Entra a tu cuenta otra vez para leer un PDF.", "Sign in again to have a PDF read."],
  [/board's owner/, "Leer un PDF usa la clave de Claude de quien hizo este tablero, así que solo funciona en su cuenta.", "Reading a PDF uses the Claude key of whoever made this board, so it only works on their account."],
  [/ANTHROPIC_API_KEY/, "Al servidor le falta la clave de Claude.", "The server is missing its Claude key."],
];

export function pdfError(said: string, t: T): string {
  const known = KNOWN.find(([how]) => how.test(said));
  if (known) return t(known[1], known[2]);
  // What Claude's own service answered, for example that there is no credit left.
  const detail = /^Could not analyze[^.]*\. (.+)$/s.exec(said)?.[1];
  if (detail) return `${t("El servidor no pudo leer el PDF:", "The server couldn't read the PDF:")} ${detail}`;
  return said || t("No se pudo leer el PDF.", "The PDF couldn't be read.");
}
