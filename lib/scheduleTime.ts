/** Time helpers for the class schedule (all stored times are 24h "HH:MM"). */

/** "14:30" → "2:30 PM". Invalid input is returned unchanged. */
export function formatTime(time: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!m) return time;
  let h = parseInt(m[1], 10);
  const suffix = h >= 12 ? "PM" : "AM";
  if (h > 12) h -= 12;
  if (h === 0) h = 12;
  return `${h}:${m[2]} ${suffix}`;
}

/** Hour-of-day (0–24) → grid axis label like "8 AM" / "12 PM". */
export function formatHourLabel(hour: number): string {
  const h = hour % 24;
  if (h === 0) return "12 AM";
  if (h === 12) return "12 PM";
  if (h < 12) return `${h} AM`;
  return `${h - 12} PM`;
}

/** "08:30" → 510 (minutes since midnight). */
export function timeToMinutes(time: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!m) return 0;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

/** Current local wall-clock as "HH:MM" for comparisons against entries. */
export function nowHHMM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(
    d.getMinutes(),
  ).padStart(2, "0")}`;
}

/** Minutes between two "HH:MM" times. */
export function durationMinutes(start: string, end: string): number {
  return timeToMinutes(end) - timeToMinutes(start);
}

/** 95 → "1 h 35 min", 60 → "1 h", 45 → "45 min". Never split over two lines. */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const text = h <= 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
  return text.replace(/ /g, "\u00a0");
}
