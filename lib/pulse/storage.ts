// What stays on this device and nowhere else: grades, the student's course plans, saved
// scenarios and their history. The task database is shared through a public key, so none
// of this is ever written there.

import type { Change } from "../grades/history.ts";
import { DEFAULT_POLICY } from "../grades/policy.ts";
import type { Scenario } from "../grades/simulate.ts";
import type { CourseOverrides, Gradebook, GradePolicy } from "../grades/types.ts";
import type { Assignment } from "../moodle/assignments.ts";
import type { Survey } from "../surveys/feedback.ts";

export type Part = "tasks" | "grades" | "surveys";

export interface PartStatus {
  state: "never" | "ok" | "partial" | "error";
  /** Last time it worked: what the screen shows is from then. */
  at: number | null;
  tried: number | null;
  message: string | null;
  /** The session expired: only connecting again fixes it. */
  auth: boolean;
}

export interface PulseData {
  books: Record<string, Gradebook>;
  /** By their activity number (cmid). */
  assignments: Record<string, Assignment>;
  overrides: Record<string, CourseOverrides>;
  policy: GradePolicy;
  scenarios: Scenario[];
  changes: Change[];
  /** Grade item id → when this device first saw its grade. */
  seenAt: Record<string, number>;
  /** Grade item id → hours the student thinks it takes. */
  effort: Record<string, number>;
  surveys: Survey[];
  /** Courses Moodle stopped listing. Their last copy stays. */
  gone: number[];
  sync: Record<Part, PartStatus>;
  /** Changes up to here were already looked at. */
  readUntil: number;
}

const never = (): PartStatus => ({ state: "never", at: null, tried: null, message: null, auth: false });

export const emptyData = (): PulseData => ({
  books: {}, assignments: {}, overrides: {}, policy: DEFAULT_POLICY, scenarios: [], changes: [], seenAt: {}, effort: {}, surveys: [], gone: [],
  sync: { tasks: never(), grades: never(), surveys: never() }, readUntil: 0,
});

const FIELDS = Object.keys(emptyData()) as (keyof PulseData)[];
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const text = (...v: unknown[]) => v.every((x) => typeof x === "string");
const number = (...v: unknown[]) => v.every((x) => typeof x === "number" && Number.isFinite(x));
type Loose = Record<string, any>;
const each = (list: unknown, ok: (x: Loose) => boolean) => Array.isArray(list) && list.every((x) => isObject(x) && ok(x));

const file = (f: Loose) => text(f.name, f.url);
/** What a record needs for the screens to work. One without it is left out. */
const SOUND: Partial<Record<keyof PulseData, (v: Loose) => boolean>> = {
  books: (b) => number(b.courseId, b.fetchedAt) && text(b.name, b.code, b.url) && isObject(b.total) && each(b.items, (i) => text(i.id, i.name) && number(i.min, i.max)) && each(b.categories, (c) => text(c.id, c.name)),
  assignments: (a) => number(a.id, a.cmid, a.courseId, a.readAt) && text(a.title, a.url, a.instructions) && each(a.files, file) && each(a.embedded, file) && isObject(a.rules) && (a.submission === null || (isObject(a.submission) && number(a.submission.readAt) && text(a.submission.status) && each(a.submission.files, file) && each(a.submission.returned, file))),
  overrides: () => true,
  scenarios: (s) => text(s.id, s.name) && number(s.target, s.updatedAt) && isObject(s.courses),
  changes: (c) => text(c.id, c.kind, c.courseName) && number(c.at, c.courseId),
  surveys: (s) => text(s.name, s.courseName) && number(s.id, s.courseId, s.cmid),
};

/** Same shape as the default, or it is ignored: something broken never breaks the rest. */
function accept<K extends keyof PulseData>(field: K, value: unknown): PulseData[K] {
  const fallback: unknown = emptyData()[field];
  const sound = (v: unknown) => !SOUND[field] || (isObject(v) && SOUND[field](v));
  if (Array.isArray(fallback)) return (Array.isArray(value) ? value.filter(sound) : fallback) as PulseData[K];
  if (isObject(fallback)) {
    const alike = ([k, v]: [string, unknown]) => (k in fallback ? typeof v === typeof fallback[k] && isObject(v) === isObject(fallback[k]) : sound(v));
    return (isObject(value) ? { ...fallback, ...Object.fromEntries(Object.entries(value).filter(alike)) } : fallback) as PulseData[K];
  }
  return (typeof value === typeof fallback ? value : fallback) as PulseData[K];
}

export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function loadData(space: string, store: KeyValue): PulseData {
  const out = emptyData();
  for (const f of FIELDS) {
    const raw = store.getItem(`${space}.${f}`);
    if (raw == null) continue;
    let whole = false;
    try {
      const value: unknown = JSON.parse(raw);
      const taken = accept(f, value);
      Object.assign(out, { [f]: taken });
      whole = !SOUND[f] || Object.keys(taken as object).length === Object.keys(Object(value)).length;
    } catch {
      // unreadable: keep the default for this one
    }
    // What was left out is kept aside, so the next save doesn't erase it.
    if (!whole) saveAside(`${space}.${f}`, raw, store);
  }
  return out;
}

const ASIDE = ".unreadable";
function saveAside(key: string, raw: string, store: KeyValue) {
  try {
    store.setItem(key + ASIDE, raw);
  } catch {
    // no room for a copy; the original is still there until the next save
  }
}
/** Copies of damaged data, to delete along with the rest. */
export const asideKeys = (space: string, keys: string[]) => keys.filter((k) => k.startsWith(`${space}.`) && k.endsWith(ASIDE));

/** Writes only what changed. false when the device refuses (full, or private browsing). */
export function saveData(space: string, store: KeyValue, next: PulseData, before: PulseData | null): boolean {
  try {
    for (const f of FIELDS) if (next[f] !== before?.[f]) store.setItem(`${space}.${f}`, JSON.stringify(next[f]));
    return true;
  } catch {
    return false;
  }
}

// ───────────────────────────────────────────────────────────── backup

const APP = "ace-taskboard";
/** The board of whoever uses the app without an account (lib/supabaseClient.ts). */
export const BOARD = "pulse.v1.tables";
/** Other things this device keeps, worth moving along. The first is the list of the Series screen, which is
 *  gone: whoever had one doesn't lose it. */
const EXTRAS = ["ace-series-tracker-v1", "ace-theme", "pulse.v1.prefs", BOARD];

export class BackupError extends Error {
  reason: "unreadable" | "foreign" | "newer";
  constructor(reason: BackupError["reason"]) {
    super(reason);
    this.reason = reason;
  }
}

export interface Backup {
  app: string;
  version: 1;
  exportedAt: string;
  data: Partial<PulseData>;
  extras: Record<string, unknown>;
}

export function makeBackup(data: PulseData, store: KeyValue): Backup {
  const extras: Record<string, unknown> = {};
  for (const k of EXTRAS) {
    const raw = store.getItem(k);
    if (raw == null) continue;
    try {
      extras[k] = JSON.parse(raw);
    } catch {
      extras[k] = raw;
    }
  }
  // Sync status describes this device, not the data. Assignments come back with the next read.
  const { sync: _sync, assignments: _assignments, ...rest } = data;
  return { app: APP, version: 1, exportedAt: new Date().toISOString(), data: rest, extras };
}

/**
 * Brings a backup in without losing what is newer here: for each course the most recent
 * read wins, and what the student typed is only replaced by something typed later.
 */
export function mergeBackup(current: PulseData, text: string): { data: PulseData; extras: Record<string, unknown> } {
  let backup: Backup;
  try {
    backup = JSON.parse(text);
  } catch {
    throw new BackupError("unreadable");
  }
  if (!isObject(backup) || backup.app !== APP || !isObject(backup.data)) throw new BackupError("foreign");
  if (backup.version !== 1) throw new BackupError("newer");
  const get = <K extends keyof PulseData>(f: K) => accept(f, backup.data[f]);
  const books = { ...get("books") };
  for (const [id, b] of Object.entries(current.books)) if (!books[id] || books[id].fetchedAt <= b.fetchedAt) books[id] = b;
  const overrides = { ...get("overrides") };
  for (const [id, o] of Object.entries(current.overrides)) if (!overrides[id] || (overrides[id].updatedAt ?? 0) <= (o.updatedAt ?? 0)) overrides[id] = o;
  const scenarios = new Map(get("scenarios").map((s) => [s.id, s]));
  for (const s of current.scenarios) if ((scenarios.get(s.id)?.updatedAt ?? 0) <= s.updatedAt) scenarios.set(s.id, s);
  const changes = new Map([...get("changes"), ...current.changes].map((c) => [c.id, c]));
  const seenAt = { ...get("seenAt") };
  for (const [id, at] of Object.entries(current.seenAt)) seenAt[id] = Math.min(at, seenAt[id] ?? Infinity);
  return {
    data: {
      ...current, books, overrides, seenAt,
      policy: get("policy"),
      scenarios: [...scenarios.values()],
      changes: [...changes.values()].sort((a, b) => b.at - a.at),
      effort: { ...get("effort"), ...current.effort },
    },
    extras: isObject(backup.extras) ? Object.fromEntries(Object.entries(backup.extras).filter(([k]) => EXTRAS.includes(k))) : {},
  };
}
