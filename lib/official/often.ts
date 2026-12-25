// When to look at the published timetable again, and what to say about what changed.

import type { Lang } from "../grades/describe.ts";
import { DAYS, type DayOfWeek } from "../scheduleTypes.ts";
import { formatTime } from "../scheduleTime.ts";
import type { ClassChange } from "./types.ts";

const MINUTE = 60_000;
/** Minutes between looks. 0 = only when asked. */
export const EVERY = [30, 120, 360, 1440, 0] as const;
export const USUAL = 120;

/** What this device keeps about looking. */
export interface Looks {
  every: number;
  tell: boolean;
  tried: number | null;
  at: number | null;
  failures: number;
  /** The last trouble, until a look works. */
  trouble: { kind: string; message: string } | null;
  /** Changes already told on this device. */
  told: string[];
}
export const NO_LOOKS: Looks = { every: USUAL, tell: true, tried: null, at: null, failures: 0, trouble: null, told: [] };

/** Each failure doubles the wait, up to half a day. When only saving it failed, it's tried again soon, a few times. */
export function dueToLook({ every, tried, failures, trouble }: Pick<Looks, "every" | "tried" | "failures"> & Partial<Pick<Looks, "trouble">>, now: number): boolean {
  if (!every) return false;
  if (tried == null || tried > now) return true;
  if (trouble?.kind === "board" && failures <= 3) return now - tried >= 5 * MINUTE;
  return now - tried >= Math.min(Math.max(every, 720), every * 2 ** Math.min(failures, 6)) * MINUTE;
}

/** The next time a class is held, counting today. */
export function nextHeld(day: DayOfWeek | null, start: string | null, now: number): number {
  if (!day || !start) return Infinity;
  const d = new Date(now);
  const [h, m] = start.split(":").map(Number);
  const ahead = (DAYS.indexOf(day) - ((d.getDay() + 6) % 7) + 7) % 7;
  const at = (n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, h, m).getTime();
  return at(ahead) >= now ? at(ahead) : at(ahead + 7);
}

/** These move the student. The rest is only written down. */
const MATTERS: ClassChange["kind"][] = ["room", "when", "added", "removed", "status", "term"];
export const matters = (c: ClassChange) => MATTERS.includes(c.kind);

const DAY_NAMES: Record<Lang, string[]> = {
  es: ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"],
  en: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
};
export const dayName = (day: string, lang: Lang) => DAY_NAMES[lang][DAYS.indexOf(day as DayOfWeek)] ?? day;

/** "monday 08:00-09:40" in words. */
export function sayWhen(text: string, lang: Lang): string {
  const m = /^(\w+) (\d\d:\d\d)-(\d\d:\d\d)$/.exec(text);
  return m ? `${dayName(m[1], lang)}, ${formatTime(m[2])} – ${formatTime(m[3])}` : text;
}

const none = (lang: Lang) => (lang === "es" ? "sin decir" : "not said");

/** A change in two parts: what happened, and from what to what. */
export function sayChange(c: ClassChange, lang: Lang): { title: string; detail: string } {
  const es = lang === "es";
  const held = c.day && c.start ? `${dayName(c.day, lang)}, ${formatTime(c.start)}` : "";
  const moved = (a: string, b: string) => (es ? `${b || none(lang)}, antes ${a || none(lang)}` : `${b || none(lang)}, it was ${a || none(lang)}`);
  switch (c.kind) {
    case "room": return { title: es ? `Cambió el salón de ${c.name}` : `${c.name} has a new room`, detail: [moved(c.from, c.to), held].filter(Boolean).join(" · ") };
    case "when": return { title: es ? `${c.name} cambió de horario` : `${c.name} moved`, detail: es ? `Ahora ${sayWhen(c.to, lang)}. Antes ${sayWhen(c.from, lang)}` : `Now ${sayWhen(c.to, lang)}. It was ${sayWhen(c.from, lang)}` };
    case "added": return { title: es ? `Clase nueva: ${c.name}` : `New class: ${c.name}`, detail: sayWhen(c.to, lang) };
    case "removed": return { title: es ? `${c.name} ya no tiene esta clase` : `${c.name} lost this class`, detail: sayWhen(c.from, lang) };
    case "professor": return { title: es ? `${c.name} tiene otro docente` : `${c.name} has another teacher`, detail: moved(c.from, c.to) };
    case "modality": return { title: es ? `${c.name} cambió de modalidad` : `${c.name} changed how it's taught`, detail: moved(c.from, c.to) };
    case "status": return { title: es ? `${c.name}: ${c.to.toLowerCase()}` : `${c.name}: ${c.to.toLowerCase()}`, detail: es ? `Antes ${c.from.toLowerCase()}` : `It was ${c.from.toLowerCase()}` };
    case "term": return { title: es ? "Ya salió tu próximo horario" : "Your next timetable is out", detail: es ? `${c.to} ${c.to === "1" ? "materia" : "materias"}` : `${c.to} ${c.to === "1" ? "course" : "courses"}` };
  }
}

/** One notice for everything new, with the classes that come first on top. null when nothing moves the student. */
export function notice(news: ClassChange[], lang: Lang, now: number): { title: string; body: string } | null {
  const list = news.filter(matters).sort((a, b) => nextHeld(a.day, a.start, now) - nextHeld(b.day, b.start, now));
  if (!list.length) return null;
  const said = list.map((c) => sayChange(c, lang));
  if (said.length === 1) return { title: said[0].title, body: said[0].detail };
  const more = said.length > 3 ? [lang === "es" ? `y ${said.length - 3} más` : `and ${said.length - 3} more`] : [];
  return { title: lang === "es" ? `Tu horario tiene ${said.length} cambios` : `${said.length} changes in your timetable`, body: [...said.slice(0, 3).map((s) => `${s.title}: ${s.detail}`), ...more].join("\n") };
}
