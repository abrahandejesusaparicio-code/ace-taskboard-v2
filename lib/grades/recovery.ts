// The way back: what is left to do in a course, what each thing can add and what to do
// first. The numbers come from analyze(); this only groups and orders them.

import type { Analysis, Opportunity } from "./analyze.ts";
import { prioritize, type Priority } from "./priority.ts";
import type { ResolvedItem } from "./types.ts";

/** What kind of work it is, as a student would call it. */
export type Kind = "exam" | "quiz" | "assignment" | "forum" | "attendance" | "other";

const EXAM = /\b(examen|ex[aá]menes|parcial(es)?|exams?|midterms?|prueba final|semestral(es)?)\b/i;
const QUIZ = /\b(quiz(zes)?|quices)\b/i;
const WORK = /\b(taller(es)?|tareas?|laboratorios?|labs?|reportes?|informes?|proyectos?|ensayos?|pr[aá]cticas?|l[aá]minas?|assignments?|homework|reports?|projects?|essays?)\b/i;

export function kindOf(i: Pick<ResolvedItem, "name" | "item">): Kind {
  // "Quiz 2 del parcial" is a quiz: what Moodle says it is wins over a word in its name.
  if (EXAM.test(i.name) && !QUIZ.test(i.name)) return "exam";
  switch (i.item?.module) {
    case "quiz": return "quiz";
    case "assign": case "workshop": return "assignment";
    case "forum": case "hsuforum": return "forum";
    case "attendance": return "attendance";
    default: return QUIZ.test(i.name) ? "quiz" : WORK.test(i.name) ? "assignment" : "other";
  }
}

export interface Step extends Opportunity {
  kind: Kind;
  rank: Priority;
  /** Hours the student expects it to take. */
  hours: number | null;
  /** Points it can add per hour. */
  perHour: number | null;
  /** The most points per hour among those with an estimate. */
  bestReturn: boolean;
}

export interface Recovery {
  steps: Step[];
  /** Points of all the steps together; null when some weight is unknown. */
  points: number | null;
  kinds: { kind: Kind; count: number; points: number | null }[];
}

const KINDS: Kind[] = ["exam", "quiz", "assignment", "forum", "attendance", "other"];
const total = (xs: (number | null)[]) => (xs.some((x) => x == null) ? null : (xs as number[]).reduce((a, b) => a + b, 0));

export function recovery(a: Analysis, effort: Record<string, number>, now: number): Recovery {
  const steps = a.opportunities.map((o): Step => {
    const hours = effort[o.item.id] > 0 ? effort[o.item.id] : null;
    return {
      ...o, kind: kindOf(o.item), hours, perHour: hours && o.points != null ? o.points / hours : null, bestReturn: false,
      rank: prioritize({ dueAt: o.item.dueAt, points: o.points, status: a.status }, now),
    };
  });
  steps.sort((x, y) => y.rank.score - x.rank.score || (y.points ?? 0) - (x.points ?? 0));
  // One estimate alone is not a comparison.
  const timed = steps.filter((s) => s.perHour != null).sort((x, y) => y.perHour! - x.perHour!);
  if (timed.length > 1 && timed[0].perHour! > timed[1].perHour!) timed[0].bestReturn = true;
  return {
    steps,
    points: total(steps.map((s) => s.points)),
    kinds: KINDS.map((kind) => {
      const of = steps.filter((s) => s.kind === kind);
      return { kind, count: of.length, points: total(of.map((s) => s.points)) };
    }).filter((k) => k.count),
  };
}
