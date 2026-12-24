// Small builders for gradebooks shaped like ULatina's: a course, one level of categories,
// activities inside. All data here is made up.

import { toGradebook, type ActivityInfo, type RawGradeItem } from "./moodle.ts";
import type { Gradebook } from "./types.ts";

export const NOW = Date.parse("2026-11-01T12:00:00-05:00");
const DAY = 86_400_000;
export const inDays = (n: number) => NOW + n * DAY;

export interface FakeItem {
  name?: string;
  /** null = no grade yet. */
  grade?: number | null;
  max?: number;
  min?: number;
  module?: string;
  status?: string;
  /** Moodle's weight inside the category; by default equal among graded ones. */
  weight?: number;
  due?: number;
  cutoff?: number;
  opens?: number;
  submitted?: boolean | null;
  attempts?: ActivityInfo["attempts"];
}

export interface FakeCategory {
  name: string;
  /** Real course weight, 0–100: Moodle re-bases it over what is graded. */
  pct: number;
  items: FakeItem[];
}

/**
 * Builds the payload Moodle would send: weights re-based over graded components, blanks as
 * "novalue", and the course total on the N × 100 scale the university uses.
 */
export function book(
  cats: FakeCategory[],
  opts: { hidden?: boolean; ended?: boolean; loose?: FakeItem[]; totalPct?: number | null; totalRaw?: number; endsInDays?: number } = {},
): Gradebook {
  const raw: RawGradeItem[] = [];
  const acts = new Map<number, ActivityInfo>();
  let id = 1000;
  const push = (it: FakeItem, categoryid: number, equal: number) => {
    id++;
    const module = it.module ?? "assign";
    const graded = it.grade != null;
    raw.push({
      id, itemname: it.name ?? `Actividad ${id}`, itemtype: module === "manual" ? "manual" : "mod", itemmodule: module === "manual" ? null : module,
      iteminstance: id, categoryid, cmid: module === "manual" ? null : id,
      weightraw: it.weight ?? (it.status === "dropped" || it.status === "excluded" ? 0 : graded ? equal : opts.hidden && categoryid === 1 ? undefined : 0),
      status: it.status ?? (graded || (opts.hidden && categoryid === 1) ? undefined : it.weight ? undefined : "novalue"),
      graderaw: it.grade ?? null, gradedategraded: graded ? Math.floor(inDays(-10) / 1000) : null,
      grademin: it.min ?? 0, grademax: it.max ?? 100, gradeishidden: false, gradehiddenbydate: false,
    });
    acts.set(id, {
      cmid: id, opensAt: it.opens ?? null, dueAt: it.due ?? null, closesAt: it.cutoff ?? null,
      submitted: it.submitted === undefined ? false : it.submitted, online: true, attempts: it.attempts ?? null,
    });
  };
  const score = (c: FakeCategory) => {
    const g = c.items.filter((i) => i.grade != null && i.status !== "dropped" && i.status !== "excluded");
    if (!g.length) return null;
    const s = g.map((i) => ((i.grade! - (i.min ?? 0)) / ((i.max ?? 100) - (i.min ?? 0))) * 100);
    const w = g.map((i) => i.weight ?? 1 / g.length);
    return s.reduce((a, x, k) => a + x * w[k], 0) / w.reduce((a, b) => a + b, 0);
  };
  const scores = cats.map(score);
  const live = cats.reduce((a, c, i) => a + (scores[i] == null ? 0 : c.pct), 0);
  cats.forEach((c, i) => {
    const n = c.items.filter((x) => x.grade != null && x.status !== "dropped" && x.status !== "excluded").length;
    for (const it of c.items) push(it, 10 + i, n ? 1 / n : 0);
    raw.push({
      id: 500 + i, itemname: c.name, itemtype: "category", iteminstance: 10 + i, categoryid: null,
      weightraw: opts.hidden ? undefined : scores[i] == null ? 0 : c.pct / live, status: scores[i] == null && !opts.hidden ? "novalue" : undefined,
      graderaw: scores[i], grademin: 0, grademax: 100,
    });
  });
  for (const it of opts.loose ?? []) push(it, 1, 1);
  const total = opts.hidden || !live ? null : cats.reduce((a, c, i) => a + (scores[i] ?? 0) * (c.pct / live), 0);
  const max = Math.max(1, cats.length) * 100;
  raw.push({
    id: 1, itemtype: "course", iteminstance: 1, grademin: 0, grademax: max,
    graderaw: opts.totalRaw ?? (total == null ? null : ((opts.totalPct ?? total) / 100) * max),
  });
  return toGradebook(
    {
      id: 77, shortname: "UDH-B1-001-FIS-014A-26-03-G2", fullname: "UDH-B1-001-FIS-014A-26-03-G2 - Física Aplicada II",
      startdate: Math.floor(inDays(-60) / 1000), enddate: Math.floor(inDays(opts.endsInDays ?? (opts.ended ? -60 : 45)) / 1000),
    },
    raw, acts, NOW,
  );
}

/** Category ids are 10, 11, 12… in the order given; this turns {A: 20} into {"10": 20}. */
export const weightsOf = (cats: FakeCategory[]) => Object.fromEntries(cats.map((c, i) => [String(10 + i), c.pct]));
/** A confirmed plan: every weight typed, every category as big as it looks. */
export const planOf = (cats: FakeCategory[]) => ({ complete: true, weights: weightsOf(cats), expected: Object.fromEntries(cats.map((c, i) => [String(10 + i), c.items.length])) });
