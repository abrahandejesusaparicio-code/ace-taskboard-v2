import { addDays } from "./dateRange.ts";

/** Longer than the holidays between two terms. */
const AHEAD = 130;

/** The next classes, each with its day, from the one being held now. `on` says which classes a date has, in order. */
export function nextClasses<E extends { end_time: string }>(on: (day: Date) => E[], now: Date, limit: number): { day: Date; entry: E }[] {
  const clock = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const list: { day: Date; entry: E }[] = [];
  for (let i = 0; i <= AHEAD && list.length < limit; i++) {
    const day = addDays(now, i);
    for (const entry of on(day)) if (i > 0 || entry.end_time > clock) list.push({ day, entry });
  }
  return list.slice(0, limit);
}
