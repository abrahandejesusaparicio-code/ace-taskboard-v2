/**
 * Date helpers for the calendar — strictly LOCAL time.
 *
 * `due_date` is a date-only column ("YYYY-MM-DD"). If we ever parse it with
 * `new Date("2026-06-15")` it is treated as UTC midnight and can render as the
 * previous day in negative-UTC timezones. So we always build and parse dates
 * from local year/month/day components here, and never call toISOString().
 */

/** Local date → "YYYY-MM-DD". */
export function toISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** "YYYY-MM-DD" → local Date at midnight. Returns null for malformed input. */
export function parseISODate(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const date = new Date(year, month - 1, day);
  // Guard against rollover (e.g. 2026-02-31).
  if (date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date;
}

/** Today's local date at midnight. */
export function today(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

/** True if two dates fall on the same local calendar day. */
export function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** First day of the month `delta` months away from `date`. */
export function addMonths(date: Date, delta: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + delta, 1);
}

/** Whole-day difference b - a (local), e.g. tomorrow - today === 1. */
export function daysBetween(a: Date, b: Date): number {
  const ms = new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime() -
    new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime();
  return Math.round(ms / 86_400_000);
}

/** Monday of the week a date is in. */
export function mondayOf(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7));
}

/** Local midnight `n` days away. Never adds hours, so a clock change can't skip a day. */
export function addDays(date: Date, n: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + n);
}

/** The weeks (Mon–Sun) that cover a month, with the days around it that complete them. */
export function monthWeeks(year: number, month: number): Date[][] {
  const start = mondayOf(new Date(year, month, 1));
  const weeks = Math.ceil((daysBetween(start, new Date(year, month + 1, 0)) + 1) / 7);
  return Array.from({ length: weeks }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(start, w * 7 + d)));
}

/**
 * A 6-row month grid (Sun–Sat) covering `year`/`month` (0-based month),
 * including the leading/trailing days needed to fill complete weeks.
 */
export function monthGrid(year: number, month: number): Date[][] {
  const first = new Date(year, month, 1);
  const start = new Date(year, month, 1 - first.getDay()); // back up to Sunday
  const weeks: Date[][] = [];
  const cursor = new Date(start);
  for (let w = 0; w < 6; w++) {
    const week: Date[] = [];
    for (let d = 0; d < 7; d++) {
      week.push(new Date(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
    weeks.push(week);
  }
  return weeks;
}

export const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const MONTH_LABELS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** "June 2026" for a month header. */
export function monthTitle(date: Date): string {
  return `${MONTH_LABELS[date.getMonth()]} ${date.getFullYear()}`;
}
