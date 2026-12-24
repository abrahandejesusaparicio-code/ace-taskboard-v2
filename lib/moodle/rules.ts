// What an assignment accepts, in words. The screens show it and the instructions kept on the
// computer say it too, also when the organizer writes them.

import type { Rules } from "./assignments.ts";
import { sizeText } from "./files.ts";
import type { Elsewhere } from "./handIn.ts";

export type T = (es: string, en: string) => string;

const GROUPS: Record<string, [string, string]> = {
  document: ["documentos", "documents"], image: ["imágenes", "pictures"], web_image: ["imágenes", "pictures"], audio: ["audio", "audio"], video: ["video", "video"], presentation: ["presentaciones", "presentations"], spreadsheet: ["hojas de cálculo", "spreadsheets"], archive: ["archivos comprimidos", "compressed files"],
};
export const kinds = (types: string[], t: T) => {
  const names = types.map((x) => (GROUPS[x] ? t(...GROUPS[x]) : x.replace(/^\./, "").toUpperCase()));
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} ${t("o", "or")} ${names.at(-1)}` : names[0];
};

/** What Moodle accepts, one thing per line. `told` is what was already said, about why it is handed in there. */
export function rulesText(r: Rules, t: T, told: Elsewhere | null = null): string[] {
  const out: string[] = [];
  if (r.files) {
    const { max, bytes, types } = r.files;
    const size = bytes ? t(`, de hasta ${sizeText(bytes)}${max > 1 ? " cada uno" : ""}`, `, up to ${sizeText(bytes)}${max > 1 ? " each" : ""}`) : "";
    const kind = types.length ? `: ${kinds(types, t)}` : "";
    out.push(`${max > 1 ? t(`Hasta ${max} archivos`, `Up to ${max} files`) : t("Un solo archivo", "One file")}${kind}${size}.`);
  }
  if (r.text && told !== "text") out.push(r.files ? t("También acepta texto escrito en Moodle.", "It also takes text written in Moodle.") : t("Se escribe el texto en Moodle.", "The text is written in Moodle."));
  if (r.other.length && told !== "other") out.push(t("Pide algo que esta app no conoce: entrégala en Moodle.", "It asks for something this app doesn't know: hand it in on Moodle."));
  if (r.drafts) out.push(t("Se guarda primero y se envía después.", "You save it first and send it afterwards."));
  if (r.statement != null) out.push(t("Pide aceptar una declaración al enviarla.", "It asks you to accept a statement when sending it."));
  if (r.team && told !== "team") out.push(t("Es una entrega de grupo: vale para todos.", "It's a group submission: it counts for everyone."));
  if (r.minutes) out.push(t(`Hay ${r.minutes} minutos desde que se empieza.`, `There are ${r.minutes} minutes once started.`));
  if (r.attempts && r.attempts > 1) out.push(t(`Permite ${r.attempts} intentos.`, `It allows ${r.attempts} attempts.`));
  return out;
}
