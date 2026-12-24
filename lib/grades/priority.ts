// What to do first: how soon it is due × how much it is worth × how much the course needs
// it. Three plain factors, so the board can always say why something is on top.

import type { CourseStatus } from "./types.ts";

const DAY = 86_400_000;

const RISK: Record<CourseStatus, number> = {
  critical: 1.6, recoverable: 1.3, retake_only: 1.2, on_track: 1, insufficient: 1, secured: 0.6, unrecoverable: 0.5,
};

export interface PriorityInput {
  dueAt: number | null;
  /** Final-grade points it can still add. null = no known weight, and none is made up. */
  points: number | null;
  status: CourseStatus | null;
}

export interface Priority {
  score: number;
  /** 0–1: 1 is due now. */
  urgency: number;
  risk: number;
  /** The factor that explains its place best. */
  because: "overdue" | "due" | "points" | "risk" | "none";
}

export function urgencyOf(dueAt: number | null, now: number): number {
  if (dueAt == null) return 0.12;
  const days = (dueAt - now) / DAY;
  return days <= 0 ? 1.2 : 1 / (1 + days / 3);
}

export function prioritize({ dueAt, points, status }: PriorityInput, now = Date.now()): Priority {
  const urgency = urgencyOf(dueAt, now);
  const risk = status ? RISK[status] : 1;
  // The square root keeps a big exam a month away from burying this week's work. Without a
  // known weight, work is ranked as if it moved two points: enough not to disappear.
  const score = Math.sqrt(points ?? 2) * urgency * risk;
  const because = dueAt != null && dueAt < now ? "overdue" : urgency >= 0.5 ? "due" : (points ?? 0) >= 10 ? "points" : risk > 1 ? "risk" : dueAt != null ? "due" : "none";
  return { score, urgency, risk, because };
}
