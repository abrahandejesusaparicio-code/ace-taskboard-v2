// The average of a term. It is not a GPA and never called one: credits are only used when
// the student entered them for every course that counts.

import type { Analysis } from "./analyze.ts";

export interface TermAverage {
  value: number | null;
  method: "simple" | "credits";
  included: number;
  /** Courses without a final grade or a projection. */
  missing: number;
  /** Some of it is a projection, not a final grade. */
  projected: boolean;
}

export const outcomeOf = (a: Analysis): number | null => a.final?.value ?? a.projection;

export function termAverage(list: Analysis[], outcome: (a: Analysis) => number | null = outcomeOf): TermAverage {
  const rows = list.map((a) => ({ a, value: outcome(a), credits: a.course.overrides.credits ?? null }));
  const counted = rows.filter((r): r is typeof r & { value: number } => r.value != null);
  const byCredits = counted.length > 0 && counted.every((r) => (r.credits ?? 0) > 0);
  const weight = (r: (typeof counted)[number]) => (byCredits ? r.credits! : 1);
  const total = counted.reduce((s, r) => s + weight(r), 0);
  return {
    value: total ? counted.reduce((s, r) => s + r.value * weight(r), 0) / total : null,
    method: byCredits ? "credits" : "simple",
    included: counted.length,
    missing: rows.length - counted.length,
    projected: counted.some((r) => !r.a.final),
  };
}
