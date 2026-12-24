"use client";

// How an assignment stands and what it accepts, in words.

import { CalendarClock, Circle, CircleCheck, CircleHelp, Clock, Lock, PenLine, Presentation, RotateCcw, Star } from "lucide-react";
import type { Icon, Tone } from "@/components/ui";
import { isOffline } from "@/lib/cloud";
import type { Lang } from "@/lib/grades/describe.ts";
import type { Assignment, AssignmentState, Rules } from "@/lib/moodle/assignments.ts";
import { deadlines } from "@/lib/moodle/assignments.ts";
import { sizeText } from "@/lib/moodle/files.ts";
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

/** What Moodle accepts, one thing per line. */
export function rulesText(r: Rules, t: T): string[] {
  const out: string[] = [];
  if (r.files) {
    const { max, bytes, types } = r.files;
    const size = bytes ? t(`, de hasta ${sizeText(bytes)}${max > 1 ? " cada uno" : ""}`, `, up to ${sizeText(bytes)}${max > 1 ? " each" : ""}`) : "";
    const kind = types.length ? `: ${kinds(types, t)}` : "";
    out.push(`${max > 1 ? t(`Hasta ${max} archivos`, `Up to ${max} files`) : t("Un solo archivo", "One file")}${kind}${size}.`);
  }
  if (r.text) out.push(r.files ? t("También acepta texto escrito en Moodle.", "It also takes text written in Moodle.") : t("Se escribe el texto en Moodle.", "The text is written in Moodle."));
  if (r.other.length) out.push(t("Pide algo que esta app no conoce: entrégala en Moodle.", "It asks for something this app doesn't know: hand it in on Moodle."));
  if (r.drafts) out.push(t("Se guarda primero y se envía después.", "You save it first and send it afterwards."));
  if (r.statement != null) out.push(t("Pide aceptar una declaración al enviarla.", "It asks you to accept a statement when sending it."));
  if (r.team) out.push(t("Es una entrega de grupo: vale para todos.", "It's a group submission: it counts for everyone."));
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
