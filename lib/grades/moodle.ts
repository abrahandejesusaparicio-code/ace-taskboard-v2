// Moodle's gradebook payload (gradereport_user_get_grade_items) → Gradebook.
//
// Moodle is authoritative for the numbers; this only puts them on one 0–100 scale and
// keeps what it can't tell as null. In particular a missing grade stays null, never 0.

import { findCourse, prettyTitle } from "../sorter/moodle.ts";
import { termFrom } from "./term.ts";
import type { AttemptMethod, Gradebook, GradeCategory, GradeItem, MoodleWeightStatus } from "./types.ts";

const SITE = "https://moodle.ulatina.edu.pa";

/** One entry of usergrades[0].gradeitems; only the fields we read. */
export interface RawGradeItem {
  id: number;
  itemname?: string | null;
  itemtype: string;
  itemmodule?: string | null;
  iteminstance?: number | null;
  categoryid?: number | null;
  cmid?: number | null;
  weightraw?: number | null;
  status?: string | null;
  graderaw?: number | null;
  gradedategraded?: number | null;
  gradedatesubmitted?: number | null;
  gradehiddenbydate?: boolean;
  gradeishidden?: boolean;
  grademin?: number | null;
  grademax?: number | null;
}

export interface RawCourse {
  id: number;
  shortname?: string;
  fullname?: string;
  displayname?: string;
  startdate?: number;
  enddate?: number;
}

/** What the activity itself says (dates, attempts, submission), keyed by cmid. */
export interface ActivityInfo {
  cmid: number;
  opensAt: number | null;
  dueAt: number | null;
  closesAt: number | null;
  submitted: boolean | null;
  online: boolean;
  attempts: { allowed: number; used: number | null; method: AttemptMethod } | null;
}

const decode = (s: string) =>
  s
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&#0?39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

const ms = (unix?: number | null) => (unix ? unix * 1000 : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Position inside the item's own range, 0–100. A range of zero width has no score. */
export function normalizeScore(raw: number | null, min: number, max: number): number | null {
  if (raw == null || max <= min) return null;
  return ((raw - min) / (max - min)) * 100;
}

/** "HISTORIA DE PANAMÁ" → "Historia de Panamá"; "Geografía de Panamá (*)" loses its footnote mark. */
export const courseName = (s: string) => prettyTitle(s.replace(/\s*\(\*+\)\s*$/, ""));

const STATUSES = new Set(["novalue", "dropped", "excluded", "extra", "unknown"]);
const status = (s?: string | null): MoodleWeightStatus => (s && STATUSES.has(s) ? (s as MoodleWeightStatus) : null);

export function toGradebook(course: RawCourse, raw: RawGradeItem[], activities: Map<number, ActivityInfo> = new Map(), fetchedAt = Date.now()): Gradebook {
  const fullname = decode(course.fullname ?? course.displayname ?? course.shortname ?? "");
  const found = findCourse(fullname);
  const total = raw.find((r) => r.itemtype === "course");
  const rootId = total?.iteminstance ?? null;
  const parent = (id?: number | null) => (id == null || id === rootId ? null : String(id));

  const categories: GradeCategory[] = raw
    .filter((r) => r.itemtype === "category")
    .map((r) => {
      const min = num(r.grademin) ?? 0;
      const max = num(r.grademax) ?? 100;
      return {
        id: String(r.iteminstance),
        name: prettyTitle(decode(r.itemname ?? "")) || "Categoría",
        // Moodle leaves a category's own parent out of this call; ULatina's trees have one level.
        parentId: parent(r.categoryid),
        score: normalizeScore(num(r.graderaw), min, max),
        weight: num(r.weightraw),
        weightStatus: status(r.status),
      };
    });

  const items: GradeItem[] = raw
    .filter((r) => r.itemtype !== "category" && r.itemtype !== "course")
    .map((r) => {
      const min = num(r.grademin) ?? 0;
      const max = num(r.grademax) ?? 100;
      const cmid = num(r.cmid);
      const act = cmid == null ? undefined : activities.get(cmid);
      const module = r.itemtype === "manual" ? "manual" : (r.itemmodule ?? "other");
      const hidden = Boolean(r.gradeishidden || r.gradehiddenbydate);
      const value = num(r.graderaw);
      return {
        id: String(r.id),
        name: prettyTitle(decode(r.itemname ?? "")) || "Sin nombre",
        module,
        instance: num(r.iteminstance),
        cmid,
        categoryId: parent(r.categoryid),
        min,
        max,
        raw: value,
        score: normalizeScore(value, min, max),
        weight: num(r.weightraw),
        weightStatus: status(r.status),
        hidden: hidden && value == null,
        gradedAt: value == null ? null : ms(r.gradedategraded),
        opensAt: act?.opensAt ?? null,
        dueAt: act?.dueAt ?? null,
        closesAt: act?.closesAt ?? null,
        submitted: act?.submitted ?? null,
        online: act?.online ?? (module === "assign" || module === "quiz"),
        attempts: act?.attempts ?? null,
        url: cmid == null ? null : `${SITE}/mod/${module}/view.php?id=${cmid}`,
      };
    });

  const min = num(total?.grademin) ?? 0;
  const max = num(total?.grademax) ?? 100;
  const rawTotal = num(total?.graderaw);
  return {
    courseId: course.id,
    code: found?.code ?? decode(course.shortname ?? String(course.id)),
    name: courseName(found?.name ?? (fullname.replace(/^\S+\s+-\s+/, "") || fullname)),
    term: termFrom(fullname) ?? termFrom(course.shortname ?? ""),
    startsAt: ms(course.startdate),
    endsAt: ms(course.enddate),
    url: `${SITE}/course/view.php?id=${course.id}`,
    items,
    categories,
    total: { raw: rawTotal, min, max, score: normalizeScore(rawTotal, min, max) },
    fetchedAt,
  };
}

/** Quiz grading methods, as numbered by mod_quiz. */
export const QUIZ_METHOD: Record<number, AttemptMethod> = { 1: "highest", 2: "average", 3: "first", 4: "last" };
