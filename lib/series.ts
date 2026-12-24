// The series tracker: where you left off in each one. Same format as the first Ace
// Taskboard, so its list moves over as it is.

export type Category = "live-action" | "anime";

export interface Episode {
  season: number;
  episode: number;
  hours: number;
  minutes: number;
  seconds?: number;
  url: string;
}

export interface Series {
  id: string;
  title: string;
  category: Category;
  current: Episode;
  /** Latest first. */
  finished: (Episode & { finishedAt: string })[];
}

export const SERIES_KEY = "ace-series-tracker-v1";

const start = (season: number, episode: number): Episode => ({ season, episode, hours: 0, minutes: 0, seconds: 0, url: "" });

export const newSeries = (id: string, title: string, category: Category): Series => ({ id, title, category, current: start(1, 1), finished: [] });

const isNumber = (v: unknown) => typeof v === "number" && Number.isFinite(v);

function isSeries(v: unknown): v is Series {
  const s = v as Series | null;
  return (
    !!s && typeof s === "object" && typeof s.id === "string" && typeof s.title === "string" && (s.category === "live-action" || s.category === "anime") &&
    !!s.current && [s.current.season, s.current.episode, s.current.hours, s.current.minutes].every(isNumber) && typeof s.current.url === "string" && Array.isArray(s.finished)
  );
}

/** null when there is something saved that can't be read, so nobody writes over it. */
export function readSeries(text: string | null): Series[] | null {
  if (text == null) return [];
  try {
    const list: unknown = JSON.parse(text);
    return Array.isArray(list) && list.every(isSeries) ? list : null;
  } catch {
    return null;
  }
}

const two = (n: number) => String(n).padStart(2, "0");

/** 35:25, or 1:05:25 past the hour. */
export const positionOf = (e: Episode) => (e.hours ? `${e.hours}:${two(e.minutes)}:${two(e.seconds ?? 0)}` : `${e.minutes}:${two(e.seconds ?? 0)}`);

/** Reads 35, 35:25 or 1:05:25. null when it isn't a time. */
export function parsePosition(text: string): Pick<Episode, "hours" | "minutes" | "seconds"> | null {
  const clean = text.trim();
  if (!clean) return { hours: 0, minutes: 0, seconds: 0 };
  if (!/^\d{1,4}(:\d{1,2}){0,2}$/.test(clean)) return null;
  const parts = clean.split(":").map(Number);
  const [h, m, s] = parts.length === 3 ? parts : [0, parts[0], parts[1] ?? 0];
  if (s > 59 || (parts.length === 3 && m > 59)) return null;
  return { hours: h + Math.floor(m / 60), minutes: m % 60, seconds: s };
}

export function isLink(text: string) {
  if (!text.trim()) return true;
  try {
    return ["http:", "https:"].includes(new URL(text).protocol);
  } catch {
    return false;
  }
}

/** On to the next episode; the link was for the one that ended. */
export const finishEpisode = (s: Series, at: Date): Series => ({
  ...s,
  current: start(s.current.season, s.current.episode + 1),
  finished: [{ ...s.current, finishedAt: at.toISOString() }, ...s.finished],
});

export function undoFinish(s: Series): Series {
  const [last, ...finished] = s.finished;
  if (!last) return s;
  const { finishedAt: _at, ...current } = last;
  return { ...s, current, finished };
}
