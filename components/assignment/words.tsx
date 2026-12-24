"use client";

// How an assignment stands and what it accepts, in words.

import { CalendarClock, Circle, CircleCheck, CircleHelp, Clock, Lock, PenLine, Presentation, RotateCcw, Star } from "lucide-react";
import type { Icon, Tone } from "@/components/ui";
import { isOffline } from "@/lib/cloud";
import type { Lang } from "@/lib/grades/describe.ts";
import type { Assignment, AssignmentState, Rules } from "@/lib/moodle/assignments.ts";
import { deadlines } from "@/lib/moodle/assignments.ts";
import { sizeText } from "@/lib/moodle/files.ts";
import { HandInError, type Elsewhere, type Problem } from "@/lib/moodle/handIn.ts";
import { NoAppError } from "@/lib/moodle/openFile.ts";
import { isAuthError } from "@/lib/moodle/run.ts";
import { dueText } from "@/lib/when.ts";

export type T = (es: string, en: string) => string;

export const STANDS: Record<AssignmentState, { tone: Tone; icon: Icon; name: [string, string] }> = {
  unknown: { tone: "neutral", icon: CircleHelp, name: ["Sin leer todavía", "Not read yet"] },
  paper: { tone: "neutral", icon: Presentation, name: ["No se entrega en Moodle", "Not handed in through Moodle"] },
  soon: { tone: "neutral", icon: CalendarClock, name: ["Aún no abre", "Not open yet"] },
  open: { tone: "blue", icon: Circle, name: ["Por entregar", "To hand in"] },
  late: { tone: "terracotta", icon: Clock, name: ["Vencida, Moodle aún la acepta", "Overdue, Moodle still takes it"] },
  draft: { tone: "peach", icon: PenLine, name: ["Borrador sin enviar", "Draft, not sent"] },
  reopened: { tone: "peach", icon: RotateCcw, name: ["Abierta otra vez", "Open again"] },
  submitted: { tone: "sage", icon: CircleCheck, name: ["Entregada", "Handed in"] },
  graded: { tone: "sage", icon: Star, name: ["Calificada", "Graded"] },
  closed: { tone: "terracotta", icon: Lock, name: ["Cerrada sin entrega", "Closed, nothing handed in"] },
};

/** Why Moodle takes nothing. */
export function closedText(a: Assignment, t: T, lang: Lang, now: number): string {
  const { closesAt } = deadlines(a);
  const why =
    a.submission?.locked ? t("El profesor la bloqueó.", "The teacher locked it.")
    : closesAt != null && closesAt < now ? `${t("Cerró", "It closed")}: ${dueText(closesAt, lang, now)}.`
    : t("Moodle ya no la recibe, aunque no dice por qué.", "Moodle doesn't take it any more, but it doesn't say why.");
  return a.submission?.status === "draft" ? `${why} ${t("Quedó un borrador que nunca se envió.", "A draft was left that was never sent.")}` : why;
}

const GROUPS: Record<string, [string, string]> = {
  document: ["documentos", "documents"], image: ["imágenes", "pictures"], web_image: ["imágenes", "pictures"], audio: ["audio", "audio"], video: ["video", "video"], presentation: ["presentaciones", "presentations"], spreadsheet: ["hojas de cálculo", "spreadsheets"], archive: ["archivos comprimidos", "compressed files"],
};
const kinds = (types: string[], t: T) => {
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

/** What went wrong with a file or a read, without the technical part. */
export function troubleText(e: Error, t: T): string {
  if (e instanceof NoAppError) return t("Este teléfono no tiene una app que lo abra. Puedes guardarlo.", "This phone has no app that opens it. You can save it.");
  if (isAuthError(e)) return t("Moodle pide iniciar sesión otra vez.", "Moodle wants you to sign in again.");
  if (isOffline(e.message) || /No se pudo conectar/.test(e.message)) return t("No se pudo conectar con Moodle.", "Moodle couldn't be reached.");
  return e.message;
}

/** Why this one is handed in on Moodle's page. */
export const elsewhereText = (why: Elsewhere, t: T): string => ({
  paper: t("Se entrega en clase o por otro medio, no aquí.", "It is handed in at class or some other way, not here."),
  text: t("También lleva texto escrito en Moodle, así que se entrega allá.", "It also takes text written in Moodle, so it is handed in there."),
  team: t("Es de grupo: entrégala en Moodle, donde se ve por quiénes cuenta.", "It's group work: hand it in on Moodle, where you can see who it counts for."),
  timed: t("Tiene tiempo límite: hazla en Moodle, donde corre el reloj.", "It has a time limit: do it on Moodle, where the clock runs."),
  other: t("Pide algo que esta app no conoce, así que se entrega en Moodle.", "It asks for something this app doesn't know, so it is handed in on Moodle."),
})[why];

export function problemText(p: Problem, r: Rules, t: T): string {
  const files = r.files;
  switch (p.kind) {
    case "big": return t(`${p.name} pesa más de lo que acepta esta tarea (${sizeText(files?.bytes ?? 0)}).`, `${p.name} is bigger than this assignment takes (${sizeText(files?.bytes ?? 0)}).`);
    case "type": return t(`${p.name} no sirve: aquí se piden ${kinds(files?.types ?? [], t)}.`, `${p.name} won't do: this one takes ${kinds(files?.types ?? [], t)}.`);
    case "blank": return t(`${p.name} está vacío o es una carpeta.`, `${p.name} is empty or a folder.`);
    case "same": return t(`Hay dos archivos llamados ${p.name}.`, `There are two files called ${p.name}.`);
    case "many": return p.max === 1 ? t("Solo se puede entregar un archivo.", "Only one file can be handed in.") : t(`Solo caben ${p.max} archivos: quita alguno.`, `Only ${p.max} files fit: take some out.`);
    case "closed": return t("Moodle ya no la recibe.", "Moodle doesn't take it any more.");
    case "empty": return t("Falta elegir un archivo.", "Choose a file first.");
    case "unchanged": return t("Moodle ya tiene exactamente estos archivos.", "Moodle already has exactly these files.");
    case "statement": return t("Falta aceptar la declaración.", "The statement has to be accepted.");
    case "elsewhere": return elsewhereText(p.why, t);
  }
}

/** Why it isn't handed in, and what became of the files. */
export function endText(e: Error, r: Rules, t: T): string {
  if (!(e instanceof HandInError)) return troubleText(e, t);
  const said = e.said ? ` ${t("Moodle dijo", "Moodle said")}: «${e.said.replace(/\.$/, "")}».` : "";
  switch (e.kind) {
    case "changed": return t("Lo que hay en Moodle cambió mientras tanto, así que no se envió nada. Aquí ya está al día: míralo y vuelve a intentarlo.", "What Moodle has changed in the meantime, so nothing was sent. It is up to date here: look at it and try again.");
    case "problems": return `${t("No se envió nada.", "Nothing was sent.")} ${e.problems.map((p) => problemText(p, r, t)).join(" ")}`;
    case "stopped": return t("La detuviste a tiempo: en Moodle no cambió nada.", "You stopped it in time: nothing changed on Moodle.");
    case "upload": {
      const why = e.said && !/No se pudo conectar/.test(e.said) ? e.said : t("Se cortó la conexión.", "The connection was cut.");
      return `${why} ${t("No se entregó nada y tus archivos siguen aquí.", "Nothing was handed in, and your files are still here.")}`;
    }
    case "refused": return `${t("Moodle no la aceptó, y no cambió nada.", "Moodle didn't take it, and nothing changed.")}${said}`;
    case "lost": return t("Se cortó la conexión y no llegó a Moodle. Tus archivos siguen aquí: vuelve a intentarlo.", "The connection was cut and it didn't reach Moodle. Your files are still here: try again.");
    case "draft": return `${t("Quedó guardada en Moodle, pero sin enviar: tu profesor todavía no la recibe.", "It was saved on Moodle but not sent: your teacher doesn't have it yet.")}${said}`;
    case "other": return t("Moodle no guardó todo lo que enviaste. Mira abajo lo que sí tiene.", "Moodle didn't keep everything you sent. Below is what it does have.");
    case "unsure": return t("No se sabe si llegó, porque Moodle dejó de responder. Se le va a preguntar otra vez; no la envíes de nuevo hasta saberlo.", "It isn't known whether it arrived, because Moodle stopped answering. It will be asked again; don't send it again until then.");
  }
}
