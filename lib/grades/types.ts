// The vocabulary of the grade engine. Pure data: no React, no storage, no network.
//
// Units, everywhere in lib/grades:
//   score   0–100, already normalized by the item's own range ((raw − min) / (max − min))
//   weight  0–1, a share of the whole course ("local" weights are a share of the parent)
//   points  0–100, final-grade points (weight × score)

/** Where a weight came from. Anything but "moodle" and "manual" is shown as such in the UI. */
export type WeightSource =
  | "moodle" // Moodle reported it for exactly this structure
  | "manual" // the student typed it (from the syllabus)
  | "inferred" // follows from numbers Moodle or the student gave, by a rule the data supports
  | "assumed" // a default we picked because nothing better is known
  | "unknown";

export type ItemState =
  | "graded" // final value known (a confirmed zero is a graded item with score 0)
  | "submitted" // handed in, or an exam already taken (exam.ts), waiting for a grade: an uncertain result, not an opportunity
  | "open" // can be done right now
  | "upcoming" // exists, but opens or happens later
  | "planned" // announced by the student or by the syllabus, not published in Moodle yet
  | "late" // past its due date, Moodle still takes it
  | "closed" // past its due date and closed without a submission
  | "excluded" // does not count
  | "unknown"; // Moodle does not say whether it can still be done

/** Moodle's own label for how an item took part in the last aggregation. */
export type MoodleWeightStatus = "novalue" | "dropped" | "excluded" | "extra" | "unknown" | null;

export type AttemptMethod = "highest" | "average" | "first" | "last";

export interface Attempts {
  /** 0 = unlimited. */
  allowed: number;
  used: number | null;
  method: AttemptMethod;
}

export interface GradeItem {
  /** Stable across syncs: Moodle's grade item id. */
  id: string;
  name: string;
  /** assign, quiz, attendance, forum… or "manual" for a column the teacher added by hand. */
  module: string;
  instance: number | null;
  cmid: number | null;
  /** Parent category id, or null when it hangs from the course itself. */
  categoryId: string | null;
  min: number;
  max: number;
  raw: number | null;
  score: number | null;
  /** Moodle's weight inside the parent, 0–1. Only counts what is graded so far. */
  weight: number | null;
  weightStatus: MoodleWeightStatus;
  /** The grade exists but the teacher keeps it hidden. */
  hidden: boolean;
  /** Unix ms. */
  gradedAt: number | null;
  opensAt: number | null;
  dueAt: number | null;
  /** After this Moodle takes nothing more. null = no cutoff. */
  closesAt: number | null;
  /** true = handed in, false = not yet, null = not checked or not knowable. */
  submitted: boolean | null;
  /** false when Moodle has no online hand-in for it (done in class). */
  online: boolean;
  attempts: Attempts | null;
  url: string | null;
}

export interface GradeCategory {
  id: string;
  name: string;
  parentId: string | null;
  score: number | null;
  weight: number | null;
  weightStatus: MoodleWeightStatus;
}

export interface CourseTotal {
  raw: number | null;
  min: number;
  max: number;
  /** 0–100, or null when Moodle hides it or there is none yet. */
  score: number | null;
}

/** What Moodle said about one course, normalized. Never edited by hand: overrides live apart. */
export interface Gradebook {
  courseId: number;
  code: string;
  name: string;
  /** "26-03", from the group code; null when it can't be read. */
  term: string | null;
  startsAt: number | null;
  endsAt: number | null;
  url: string;
  items: GradeItem[];
  categories: GradeCategory[];
  total: CourseTotal;
  fetchedAt: number;
}

export type Rounding = "none" | "integer" | "half";

export interface GradePolicy {
  /** Direct pass at or above this. */
  passing: number;
  /** Bottom of the reválida band; it ends just below `passing`. */
  retakeFrom: number;
  /** Whether the course offers a reválida at all. */
  retakeOffered: boolean;
  rounding: Rounding;
  /** A required average above this makes a course "critical". */
  criticalAt: number;
  projection: ProjectionMode;
}

export type ProjectionMode = "category" | "overall" | "recent";

/** Something the student knows is coming and Moodle does not show yet. */
export interface PlannedItem {
  id: string;
  name: string;
  categoryId: string | null;
  /** Share of the course, 0–100. Only for items outside a category. */
  weight: number | null;
  dueAt: number | null;
}

/** Everything the student told us about one course. Moodle never overwrites it. */
export interface CourseOverrides {
  /** Root component id → percent of the course, 0–100. */
  weights?: Record<string, number>;
  /** Item id → percent of its category, 0–100. */
  itemWeights?: Record<string, number>;
  /** Category id → how many activities it will have when the course ends. */
  expected?: Record<string, number>;
  planned?: PlannedItem[];
  /** Item id → what the student says about it. */
  states?: Record<string, "submitted" | "open" | "closed" | "excluded">;
  /** The student confirmed the course plan: weights and number of activities are final. */
  complete?: boolean;
  /** Official final grade, when it was published outside Moodle. */
  official?: number;
  credits?: number;
  policy?: Partial<GradePolicy>;
  /** Moodle's weights at the time the student typed theirs, to notice later changes. */
  seen?: Record<string, number>;
  updatedAt?: number;
}

export type Phase =
  | "active"
  | "closing" // ended, but there is still work waiting for a grade
  | "ended";

export interface ResolvedItem {
  kind: "item";
  id: string;
  name: string;
  state: ItemState;
  /** Known score, only for graded items (and 0 for closed ones, see `zeroAssumed`). */
  score: number | null;
  zeroAssumed: boolean;
  /** Share of the parent. */
  local: number | null;
  /** Share of the course. */
  weight: number | null;
  source: WeightSource;
  extra: boolean;
  /** Left out by a "drop the lowest" rule right now. */
  dropped: boolean;
  /** A score that keeps moving while the course runs (attendance). */
  running: boolean;
  dueAt: number | null;
  item: GradeItem | null;
  /** Best score still reachable by retaking it, when Moodle allows more attempts. */
  retakeTo: number | null;
}

export interface ResolvedCategory {
  kind: "category";
  id: string;
  name: string;
  local: number | null;
  weight: number | null;
  source: WeightSource;
  children: ResolvedNode[];
  /** How many of the lowest scores are left out. */
  dropLowest: number;
  category: GradeCategory;
}

export type ResolvedNode = ResolvedItem | ResolvedCategory;

export type IssueCode =
  | "weights_hidden" // Moodle hides the course's weights
  | "weights_missing" // some components have no grade yet, so Moodle gives no weight for them
  | "manual_sum" // typed weights don't add up to 100
  | "manual_vs_moodle" // typed weights contradict Moodle's proportions
  | "moodle_changed" // Moodle's weights moved since the student typed theirs
  | "inner_unknown" // weights inside a category can't be told
  | "plan_outgrown" // Moodle published more activities than the confirmed plan has
  | "total_mismatch" // our calculation and Moodle's total disagree
  | "total_scale" // Moodle shows the total on the wrong scale
  | "no_grades"
  | "empty";

export interface Issue {
  code: IssueCode;
  /** Stops the bounds from being computed. */
  blocking: boolean;
  /** Component the issue is about, when it is about one. */
  target?: string;
  values?: Record<string, number | string>;
}

export type AssumptionCode =
  | "equal_split" // activities in a category count the same
  | "equal_split_guess" // …but only one grade backs that up
  | "natural_split" // activities count by their maximum score
  | "pool_split" // a known remainder is shared equally between several components
  | "closed_zero" // closed without a submission counts as 0
  | "no_more_items" // nothing else will be published
  | "running" // attendance may still move
  | "drop_lowest" // the lowest score is left out
  | "extra_credit"
  | "undated"; // no date in Moodle, counted as still to come

export interface Assumption {
  code: AssumptionCode;
  target?: string;
  count?: number;
}

export interface ResolvedCourse {
  courseId: number;
  book: Gradebook;
  overrides: CourseOverrides;
  policy: GradePolicy;
  phase: Phase;
  roots: ResolvedNode[];
  issues: Issue[];
  assumptions: Assumption[];
  /** false when the final grade is not a plain weighted sum (dropped scores, extra credit). */
  linear: boolean;
  /** Nothing else can appear: the course is over, or the student confirmed its plan. */
  complete: boolean;
}

export type CourseStatus = "secured" | "on_track" | "recoverable" | "critical" | "retake_only" | "unrecoverable" | "insufficient";

/** exact: every weight is known. estimated: part of it rests on an assumption. */
export type Confidence = "exact" | "estimated" | "insufficient";
