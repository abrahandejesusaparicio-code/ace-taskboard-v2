// Dates and times in words. Always the device's local time, always a 12-hour clock.

import type { Lang } from "./grades/describe.ts";
import { daysBetween, parseISODate } from "./dateRange.ts";

const locale = (lang: Lang) => (lang === "es" ? "es-PA" : "en-US");
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const NBSP = "\u00a0";

/** "11:59 PM", never split over two lines. */
export function clock(at: number | Date): string {
  const d = new Date(at);
  return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")}${NBSP}${d.getHours() < 12 ? "AM" : "PM"}`;
}

/** "18 dic". With the year only when it is more than half a year away. */
export function shortDate(at: number | Date, lang: Lang, now: number | Date = Date.now()): string {
  const d = new Date(at);
  const far = Math.abs(daysBetween(new Date(now), d)) > 183;
  return d.toLocaleDateString(locale(lang), { day: "numeric", month: "short", ...(far ? { year: "numeric" } : {}) }).replace(/\./g, "").replace(/ de /g, " ").replace(/ /g, NBSP);
}

/** "Jueves 24 de diciembre" */
export const longDate = (at: number | Date, lang: Lang) => {
  const text = new Date(at).toLocaleDateString(locale(lang), { weekday: "long", day: "numeric", month: "long" });
  return capital(lang === "es" ? text.replace(",", "") : text);
};
export const weekday = (at: number | Date, lang: Lang, form: "long" | "short" = "long") => capital(new Date(at).toLocaleDateString(locale(lang), { weekday: form }).replace(".", ""));
export const monthTitle = (at: number | Date, lang: Lang) => capital(new Date(at).toLocaleDateString(locale(lang), { month: "long", year: "numeric" }).replace(" de ", " "));
export const monthShort = (at: number | Date, lang: Lang) => new Date(at).toLocaleDateString(locale(lang), { month: "short" }).replace(".", "");

/** "hoy", "mañana", "el jueves", "en 12 días", "hace 3 días" */
export function relativeDay(at: number | Date, lang: Lang, now: number | Date = Date.now()): string {
  const n = daysBetween(new Date(now), new Date(at));
  const es = lang === "es";
  if (n === 0) return es ? "hoy" : "today";
  if (n === 1) return es ? "mañana" : "tomorrow";
  if (n === -1) return es ? "ayer" : "yesterday";
  if (n > 1 && n < 7) return es ? `el ${weekday(at, lang).toLowerCase()}` : weekday(at, lang);
  return n > 0 ? (es ? `en ${n} días` : `in ${n} days`) : es ? `hace ${-n} días` : `${-n} days ago`;
}

/** "mañana, 11:59 PM", "18 ene, 11:59 PM". Late ones say how late. */
export function dueText(at: number, lang: Lang, now: number = Date.now(), withTime = true): string {
  const n = daysBetween(new Date(now), new Date(at));
  const day = n < -1 || n >= 7 ? shortDate(at, lang, now) : relativeDay(at, lang, now);
  return withTime ? `${day}, ${clock(at)}` : day;
}

/** "ahora", "hace 12 min", "hace 3 h", "ayer, 9:10 PM" */
export function ago(at: number, lang: Lang, now = Date.now()): string {
  const min = Math.floor((now - at) / 60_000);
  const es = lang === "es";
  if (min < 1) return es ? "ahora mismo" : "just now";
  if (min < 60) return es ? `hace ${min} min` : `${min} min ago`;
  if (min < 12 * 60) return es ? `hace ${Math.floor(min / 60)} h` : `${Math.floor(min / 60)} h ago`;
  return dueText(at, lang, now);
}

/** A task's date and time columns as an instant. Without a time, the end of that day. */
export function taskDue(t: { due_date: string | null; due_time: string | null }): number | null {
  const d = t.due_date ? parseISODate(t.due_date) : null;
  if (!d) return null;
  const [h, m] = (t.due_time ?? "23:59").split(":").map(Number);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h || 0, m || 0).getTime();
}
