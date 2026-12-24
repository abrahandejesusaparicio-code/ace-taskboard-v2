export type DayOfWeek =
  | "monday"
  | "tuesday"
  | "wednesday"
  | "thursday"
  | "friday"
  | "saturday"
  | "sunday";

/** A course row, as stored and shown in the Profile legend. */
export interface Course {
  id: string;
  code: string;
  name: string;
  course_group: string;
  modality: string;
  professor: string;
  status: string;
  position: number;
  created_at: string;
  updated_at: string;
}

/** A single class block (one course meeting at a given day + time). */
export interface ScheduleEntry {
  id: string;
  course_code: string;
  course_name: string;
  professor: string;
  classroom: string;
  day: DayOfWeek;
  start_time: string; // 24h "HH:MM"
  end_time: string; // 24h "HH:MM"
  course_group: string;
  modality: string;
  position: number;
  is_custom: boolean;
  created_at: string;
  updated_at: string;
}

/** The student profile + last-imported snapshot. */
export interface ScheduleProfile {
  id: string;
  university: string;
  student_name: string;
  student_id: string;
  degree: string;
  original_snapshot: ParsedSchedule | null;
  created_at: string;
  updated_at: string;
}

/** Shape the AI extraction endpoint returns before it's written to Supabase. */
export interface ParsedCourse {
  code: string;
  name: string;
  group: string;
  modality: string;
  professor: string;
  status: string;
}

export interface ParsedEntry {
  courseCode: string;
  courseName: string;
  professor: string;
  classroom: string;
  day: DayOfWeek;
  startTime: string;
  endTime: string;
  group: string;
  modality: string;
}

export interface ParsedSchedule {
  university: string;
  studentName: string;
  studentId: string;
  degree: string;
  courses: ParsedCourse[];
  entries: ParsedEntry[];
}

export const DAYS: DayOfWeek[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];

/** Mon–Sat (the days a class grid actually renders). */
export const WEEK_DAYS: DayOfWeek[] = DAYS.slice(0, 6);

export const DAY_LABELS: Record<DayOfWeek, string> = {
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
  sunday: "Sunday",
};

const JS_DAY_TO_DOW: Record<number, DayOfWeek> = {
  0: "sunday",
  1: "monday",
  2: "tuesday",
  3: "wednesday",
  4: "thursday",
  5: "friday",
  6: "saturday",
};

/** The DayOfWeek for today, in local time. */
export function todayDow(): DayOfWeek {
  return JS_DAY_TO_DOW[new Date().getDay()];
}

/**
 * Blueprint-palette course colors. Mirrors the subject swatches so the
 * schedule reads as part of the same academic theme. Each course gets a
 * stable hex by its index; custom codes fall back to a hash of the code.
 */
export const COURSE_PALETTE = [
  "#1e3a5f", // blueprint
  "#c0392b", // red
  "#2f9e7f", // teal
  "#d08a1d", // amber
  "#7b4fa3", // violet
  "#0d8aa6", // cyan
  "#b5482e", // rust
  "#5b6670", // graphite
];

function hashCode(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export interface CourseColor {
  /** Saturated accent for borders, codes, times. */
  border: string;
  /** Faint tint for card backgrounds. */
  bg: string;
  /** Readable body text on the tint. */
  text: string;
}

/** Append an 8-bit alpha to a #rrggbb hex. */
function withAlpha(hex: string, alpha: number): string {
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, "0");
  return `${hex}${a}`;
}

/**
 * Resolve a course code to a stable color. `order` maps codes → palette index
 * (from the imported course list); codes not present are hashed instead.
 */
export function courseColor(
  code: string,
  order: Map<string, number>,
): CourseColor {
  const idx = order.has(code)
    ? (order.get(code) as number)
    : hashCode(code || "?");
  const border = COURSE_PALETTE[idx % COURSE_PALETTE.length];
  return {
    border,
    bg: withAlpha(border, 0.1),
    // Body text on the faint tint follows the active theme (dark text in light
    // mode, light text in dark mode) so course cards stay readable in both.
    text: "rgb(var(--c-card-ink))",
  };
}
