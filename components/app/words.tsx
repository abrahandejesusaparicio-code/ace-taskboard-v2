"use client";

// How a course's verdict looks and reads. Color always comes with an icon and a word.

import { AlertTriangle, BookOpen, CalendarClock, Circle, CircleCheck, CircleDashed, CircleHelp, CircleSlash, CircleX, Clock, FilePlus2, FilePen, FileStack, FileText, FileX2, Hourglass, LifeBuoy, ListChecks, MessagesSquare, PenLine, RotateCcw, Scale, Shapes, ShieldCheck, Star, TrendingUp, UserCheck } from "lucide-react";
import { Pill, type Icon, type Tone } from "@/components/ui";
import type { Analysis } from "@/lib/grades/analyze.ts";
import { grade, points, STATUS, type Lang } from "@/lib/grades/describe.ts";
import type { Change } from "@/lib/grades/history.ts";
import type { Kind } from "@/lib/grades/recovery.ts";
import type { CourseStatus, ItemState } from "@/lib/grades/types.ts";
import { useT } from "@/lib/prefs";
import { dueText } from "@/lib/when.ts";

type T = (es: string, en: string) => string;

const LOOK: Record<CourseStatus, { tone: Tone; icon: Icon }> = {
  secured: { tone: "sage", icon: ShieldCheck },
  on_track: { tone: "sage", icon: TrendingUp },
  recoverable: { tone: "peach", icon: LifeBuoy },
  critical: { tone: "terracotta", icon: AlertTriangle },
  retake_only: { tone: "terracotta", icon: RotateCcw },
  unrecoverable: { tone: "terracotta", icon: CircleX },
  insufficient: { tone: "neutral", icon: CircleHelp },
};

export const describeStatus = (s: CourseStatus, t: T) => t(STATUS[s].es, STATUS[s].en);

/** A finished course passed or it didn't: "secured" is only for one still running. */
export function verdict(a: Analysis, t: T): { label: string; hint: string; tone: Tone; icon: Icon } {
  if (a.final) {
    if (a.status === "secured") return { label: t("Aprobada", "Passed"), hint: t("Nota final por encima de la meta.", "Final grade at or above the target."), tone: "sage", icon: CircleCheck };
    if (a.status === "retake_only") return { label: t("Reválida", "Reválida"), hint: t("No llegó directo; queda la reválida si el curso la ofrece.", "Not a direct pass; the reválida remains if the course offers it."), tone: "peach", icon: RotateCcw };
    return { label: t("No aprobada", "Not passed"), hint: t("La nota final no alcanza.", "The final grade is not enough."), tone: "terracotta", icon: CircleX };
  }
  return { ...LOOK[a.status], label: describeStatus(a.status, t), hint: t(STATUS[a.status].hint.es, STATUS[a.status].hint.en) };
}

export function StatusPill({ a, className }: { a: Analysis; className?: string }) {
  const { t } = useT();
  const v = verdict(a, t);
  return <Pill tone={v.tone} icon={v.icon} title={v.hint} className={className}>{v.label}</Pill>;
}

/** The band a grade falls in, for small marks: rings, petals and bars of one score. */
export const bandColor = (score: number | null, passing: number, retakeFrom: number) =>
  score == null ? "rgb(var(--line))" : score >= passing - 2e-5 ? "rgb(var(--earned))" : score >= retakeFrom - 2e-5 ? "rgb(var(--scale-mid))" : "rgb(var(--scale-low))";

// ───────────────────────────────────────────────────────────── kinds of work and states

export const KIND: Record<Kind, { icon: Icon; one: [string, string]; many: [string, string] }> = {
  exam: { icon: FileText, one: ["Examen", "Exam"], many: ["exámenes", "exams"] },
  quiz: { icon: ListChecks, one: ["Quiz", "Quiz"], many: ["quices", "quizzes"] },
  assignment: { icon: PenLine, one: ["Entrega", "Assignment"], many: ["entregas", "assignments"] },
  forum: { icon: MessagesSquare, one: ["Foro", "Forum"], many: ["foros", "forums"] },
  attendance: { icon: UserCheck, one: ["Asistencia", "Attendance"], many: ["asistencias", "attendance records"] },
  other: { icon: Shapes, one: ["Actividad", "Activity"], many: ["actividades", "activities"] },
};
export const countKind = (kind: Kind, n: number, t: T) => `${n} ${n === 1 ? t(...KIND[kind].one).toLowerCase() : t(...KIND[kind].many)}`;

/** "a, b y c", and "a e Informe 2" when Spanish needs it. */
export const listed = (names: string[], lang: Lang) => new Intl.ListFormat(lang === "es" ? "es" : "en-GB").format(names);

export const STATE_LOOK: Record<ItemState, { tone: Tone; icon: Icon }> = {
  graded: { tone: "sage", icon: CircleCheck },
  submitted: { tone: "blue", icon: Hourglass },
  open: { tone: "neutral", icon: Circle },
  upcoming: { tone: "neutral", icon: CalendarClock },
  planned: { tone: "neutral", icon: CircleDashed },
  late: { tone: "terracotta", icon: Clock },
  closed: { tone: "terracotta", icon: CircleX },
  excluded: { tone: "neutral", icon: CircleSlash },
  unknown: { tone: "peach", icon: CircleHelp },
};

// ───────────────────────────────────────────────────────────── news

export function changeText(c: Change, t: T, lang: Lang): { text: string; detail: string | null; icon: Icon; tone: Tone } {
  const n = (x: unknown) => grade(Number(x));
  const item = c.itemName ?? "";
  const worth = c.points != null && Math.abs(c.points) >= 0.05 ? `${c.points > 0 ? "+" : ""}${points(c.points)} ${t("puntos de la nota final", "points of the final grade")}` : null;
  switch (c.kind) {
    case "graded":
      return { text: `${item}: ${n(c.to)}`, detail: worth, icon: Star, tone: "blue" };
    case "regraded":
      return { text: `${item}: ${n(c.from)} → ${n(c.to)}`, detail: worth, icon: Star, tone: "blue" };
    case "ungraded":
      return { text: t(`Moodle quitó la nota de ${item}`, `Moodle removed the grade for ${item}`), detail: c.from == null ? null : t(`Era ${n(c.from)}.`, `It was ${n(c.from)}.`), icon: Star, tone: "peach" };
    case "item_added":
      return { text: t(`Actividad nueva: ${item}`, `New activity: ${item}`), detail: c.to ? `${t("Vence", "Due")} ${dueText(Number(c.to), lang)}` : null, icon: FilePlus2, tone: "neutral" };
    case "item_removed":
      return { text: t(`${item} ya no aparece en Moodle`, `${item} is no longer in Moodle`), detail: null, icon: FileX2, tone: "neutral" };
    case "due_changed":
      return { text: t(`${item} cambió de fecha`, `${item} has a new date`), detail: `${t("Ahora vence", "Now due")} ${dueText(Number(c.to), lang)}`, icon: CalendarClock, tone: "neutral" };
    case "asked_changed":
      return { text: c.from === null ? t(`Ya están las instrucciones de ${item}`, `The instructions for ${item} are up`) : t(`Cambiaron las instrucciones de ${item}`, `The instructions for ${item} changed`), detail: null, icon: FilePen, tone: "peach" };
    case "files_changed": {
      const detail = [c.to && `${t("Nuevo o cambiado", "New or changed")}: ${c.to}.`, c.from && `${t("Ya no está", "Not there any more")}: ${c.from}.`].filter(Boolean).join(" ");
      return { text: t(`Cambiaron los archivos de ${item}`, `The files of ${item} changed`), detail, icon: FileStack, tone: "peach" };
    }
    case "weights_changed":
      return { text: t("Moodle cambió los pesos", "Moodle changed the weights"), detail: t("Revisa el plan del curso.", "Check the course plan."), icon: Scale, tone: "peach" };
    case "status_changed": {
      const to = c.to as CourseStatus;
      return { text: t(`Ahora está: ${describeStatus(to, t).toLowerCase()}`, `Now: ${describeStatus(to, t).toLowerCase()}`), detail: t(`Antes: ${describeStatus(c.from as CourseStatus, t).toLowerCase()}`, `Before: ${describeStatus(c.from as CourseStatus, t).toLowerCase()}`), ...LOOK[to] };
    }
    case "course_added":
      return { text: t("Curso nuevo en Moodle", "New course in Moodle"), detail: null, icon: BookOpen, tone: "neutral" };
  }
}
