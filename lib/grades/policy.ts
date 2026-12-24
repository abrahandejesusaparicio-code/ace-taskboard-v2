// Universidad Latina's defaults, all editable in Settings. The reválida band and the
// rounding are provisional until the university's rules are confirmed.

import type { GradePolicy, Rounding } from "./types.ts";

export const DEFAULT_POLICY: GradePolicy = {
  passing: 71,
  retakeFrom: 61,
  retakeOffered: true,
  rounding: "none",
  criticalAt: 85,
  projection: "category",
};

export const policyFor = (base: GradePolicy, patch?: Partial<GradePolicy>): GradePolicy => ({ ...base, ...patch });

/**
 * Moodle stores grades with five decimals, so thirds and sevenths that add up to 71 can
 * come back as 70.99999. This absorbs that and binary noise; the closest a real grade can
 * get below the line is several times bigger.
 */
export const EPS = 2e-5;

export function applyRounding(value: number, rounding: Rounding): number {
  if (rounding === "integer") return Math.floor(value + 0.5 + EPS);
  if (rounding === "half") return Math.floor(value * 2 + 0.5 + EPS) / 2;
  return value;
}

/** Whether a final grade reaches a target under the configured rounding. */
export const reaches = (value: number, target: number, rounding: Rounding = "none") => applyRounding(value, rounding) >= target - EPS;

/**
 * The unrounded grade that is enough to reach `target`: with integer rounding, 70.5 is
 * already a 71.
 */
export const threshold = (target: number, rounding: Rounding) => (rounding === "integer" ? target - 0.5 : rounding === "half" ? target - 0.25 : target);

/** Close enough to the line that the unconfirmed rounding rule decides the result. */
export const isBorderline = (value: number, target: number, rounding: Rounding) =>
  rounding === "none" && value < target - EPS && applyRounding(value, "integer") >= target;
