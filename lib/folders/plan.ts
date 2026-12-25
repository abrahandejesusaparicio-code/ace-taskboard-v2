// What to prepare for each assignment, and what its instructions say. The app and the
// organizer decide it here in the same way, so neither undoes what the other did.

import { points, type Lang } from "../grades/describe.ts";
import { parseHtml, type HtmlNode } from "../html.ts";
import { assignmentState, deadlines, isDone, type Assignment } from "../moodle/assignments.ts";
import { fileAt, isMoodleFile, sizeText, type RemoteFile } from "../moodle/files.ts";
import { rulesText } from "../moodle/rules.ts";
import { clock, longDate } from "../when.ts";
import { address, toMarkdown } from "./markdown.ts";
import type { Facts, Folder, FolderFile, FolderJob, NewText, Options, Wanted } from "./types.ts";

export interface Job {
  a: Assignment;
  /** The course's name as the student sees it. */
  course: string;
  /** Points of the final grade; null when it isn't known. The organizer can't say, and keeps what the app said. */
  worth?: number | null;
  /** Another assignment of the course has the same title. */
  repeated: boolean;
}

/** Bigger than this, only if the student asks. */
export const BIG = 200 * 1024 * 1024;

export const DEFAULTS: Options = { all: true, off: [], into: {}, names: {}, paused: false, lang: "es" };

// ───────────────────────────────────────────────────────────── the files

/** The same text gives the same mark on any device (cyrb53). */
export function mark(text: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (b >>> 0).toString(16).padStart(8, "0") + (a >>> 0).toString(16).padStart(8, "0");
}

/** "2027-01-14", where the student is. */
export function dayOf(at: number): string {
  const d = new Date(at);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}

const PASTED = /^data:image\/(\w+);base64,(.+)$/s;

/** Everything a text links to or shows, in order. */
function mentioned(html: string): { to: string; picture: boolean }[] {
  const walk = (nodes: HtmlNode[]): { to: string; picture: boolean }[] =>
    nodes.flatMap((n) => (typeof n === "string" ? [] : [...(n.to && (n.tag === "img" || n.tag === "a" || n.tag === "media") ? [{ to: n.to, picture: n.tag === "img" }] : []), ...walk(n.children)]));
  return walk(parseHtml(html));
}

const known = (a: Assignment): RemoteFile[] => [...a.embedded, ...a.files];

/** What goes in the folder: what the teacher attached, and Moodle's files that the text shows or links to. */
export function filesOf(a: Assignment): Wanted[] {
  const all = new Map<string, Wanted>();
  const put = (f: RemoteFile, picture: boolean) => {
    if (isMoodleFile(f.url) && !all.has(f.url)) all.set(f.url, { url: f.url, name: f.name, at: f.at, bytes: f.bytes, picture, day: f.at ? dayOf(f.at) : "" });
  };
  for (const f of a.files) put(f, false);
  let pasted = 0;
  for (const { to, picture } of mentioned(a.instructions)) {
    const inside = PASTED.exec(to);
    if (!inside) put(fileAt(to, known(a)), picture);
    else if (!all.has(pastedAs(to))) all.set(pastedAs(to), { url: pastedAs(to), name: `imagen-${++pasted}.${inside[1] === "jpeg" ? "jpg" : inside[1]}`, at: null, bytes: Math.floor((inside[2].length * 3) / 4), picture: true, day: "" });
  }
  return [...all.values()];
}

/** A picture pasted in the text itself has no address: this is its name for the folder. */
const pastedAs = (data: string) => `inline:${mark(data)}`;

export function inlineOf(a: Assignment, url: string): string | null {
  if (!url.startsWith("inline:")) return null;
  const found = mentioned(a.instructions).find((m) => PASTED.test(m.to) && pastedAs(m.to) === url);
  return found ? PASTED.exec(found.to)![2] : null;
}

/** What can be done with a file now. */
export const isDue = (f: FolderFile, step: "fetch" | "convert", now: number, ask = false) => f.step === step && !f.gone && (ask || ((!f.error || (f.next != null && f.next <= now)) && (step === "convert" || (f.bytes ?? 0) <= BIG)));

// ───────────────────────────────────────────────────────────── which assignments

/** `has`: it already has a folder, so it goes on being kept up to date. */
export function isWanted(a: Assignment, options: Options, has: boolean, now: number, graded = false): boolean {
  if (options.off.includes(a.courseId)) return false;
  if (options.all || has) return true;
  const state = assignmentState(a, now, graded);
  const { dueAt } = deadlines(a);
  return !isDone(state) && state !== "closed" && state !== "taken" && !(state === "paper" && dueAt != null && dueAt < now);
}

/** What is due first goes first. Then what has no date, and then what already passed, the latest first. */
export function inOrder(jobs: Job[], now: number): Job[] {
  const rank = ({ a }: Job): [number, number] => {
    const { dueAt } = deadlines(a);
    return dueAt == null ? [1, a.cmid] : dueAt >= now ? [0, dueAt] : [2, -dueAt];
  };
  return [...jobs].sort((x, y) => rank(x)[0] - rank(y)[0] || rank(x)[1] - rank(y)[1]);
}

const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** `titles` of the same course that somebody could take one for the other. */
export function repeatedTitles(all: Assignment[]): Set<number> {
  const seen = new Map<string, number[]>();
  for (const a of all) {
    const key = `${a.courseId} ${plain(a.title)}`;
    seen.set(key, [...(seen.get(key) ?? []), a.cmid]);
  }
  return new Set([...seen.values()].filter((x) => x.length > 1).flat());
}

export function askFor({ a, course, repeated }: Job, options: Options, extra: { choice?: string; again?: boolean } = {}): FolderJob {
  return { cmid: a.cmid, course: a.courseId, title: a.title, into: options.into[a.courseId] ?? course, files: filesOf(a), repeated, read: a.readAt, ...extra };
}

export function estimate(jobs: Job[]): { files: number; bytes: number } {
  const files = jobs.flatMap((j) => filesOf(j.a));
  return { files: files.length, bytes: files.reduce((sum, f) => sum + (f.bytes ?? 0), 0) };
}

/** The folder of the term's that looks like a course's, or null. */
export const matchDir = (course: string, dirs: string[]) => dirs.find((d) => d === course) ?? dirs.find((d) => plain(d) === plain(course)) ?? null;

/** A name for a course's new folder that isn't taken for one of the student's. */
export function freeDir(course: string, dirs: string[]): string {
  let name = course;
  for (let n = 2; matchDir(name, dirs); n++) name = `${course} (${n})`;
  return name;
}

// ───────────────────────────────────────────────────────────── the instructions

/** Changing how they are written means a higher number, so the ones that are there are written again. */
const VERSION = 1;

/** Moodle's page for a file, that asks for the student's session in the browser. The door the app uses doesn't. */
const pageOf = (url: string) => url.replace("/webservice/pluginfile.php/", "/pluginfile.php/");

export function instructions({ a, course, worth: said }: Job, folder: Folder, lang: Lang): NewText {
  const t = (es: string, en: string) => (lang === "es" ? es : en);
  const before = folder.text?.facts;
  const worth = said !== undefined ? said : (before?.worth ?? null);
  const extendedTo = a.submission ? a.submission.extendedTo : (before?.extendedTo ?? null);
  const { dueAt, closesAt } = deadlines({ ...a, submission: { extendedTo } });
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const files = folder.files.filter((f) => !f.gone || f.path);
  const local = (to: string) => {
    if (to.startsWith("data:")) return files.find((x) => x.url === pastedAs(to));
    const { url } = fileAt(to, known(a));
    return files.find((x) => x.url === url);
  };
  // A file is linked where it is now: its PDF is what opens anywhere.
  const place = (f?: FolderFile) => (f && f.step !== "removed" ? (f.pdf ?? f.path) : null);

  const when = (at: number) => `${longDate(at, lang)}${t(" de ", ", ")}${new Date(at).getFullYear()}, ${clock(at)}`;
  const about = [
    [t("Materia", "Course"), course],
    [t("Entrega", "Due"), dueAt ? `${when(dueAt)} (${zone})` : t("sin fecha en Moodle", "no date on Moodle")],
    closesAt && closesAt !== dueAt && [t("Moodle la recibe hasta", "Moodle takes it until"), `${when(closesAt)} (${zone})`],
    [t("Vale", "Worth"), worth == null ? t("no se sabe, porque Moodle no lo dice", "unknown, because Moodle doesn't say") : t(`${points(worth)} de los 100 puntos de la nota final`, `${points(worth)} of the 100 points of the final grade`)],
    [t("Se entrega", "Hand in"), a.online ? rulesText(a.rules, t).join(" ") || t("en Moodle", "on Moodle") : t("en clase o por otro medio, no en Moodle", "at class or some other way, not on Moodle")],
    [t("En Moodle", "On Moodle"), `[${t("abrir la tarea", "open the assignment")}](${a.url}) (${t("actividad", "activity")} ${a.cmid})`],
  ].filter((x): x is string[] => Array.isArray(x));

  const body = toMarkdown(parseHtml(a.instructions), {
    link: (to) => place(local(to)) ?? (isMoodleFile(to) ? pageOf(to) : to),
    picture: (to) => (to ? (place(local(to)) ?? (isMoodleFile(to) || to.startsWith("data:") ? null : to)) : null),
    words: { picture: t("imagen", "picture"), missing: t("Imagen que solo se ve en Moodle", "Picture that only shows on Moodle"), watch: (site) => t(`Ver el video en ${site}`, `Watch the video on ${site}`) },
  });
  const list = files.filter((f) => !f.picture).map((f) => {
    const [at, size] = [place(f), f.bytes ? `, ${sizeText(f.bytes)}` : ""];
    const name = f.name.replace(/[[\]\\*_`]/g, "\\$&");
    if (!at) return `- ${name}${size}: ${f.step === "removed" ? t("lo quitaste de esta carpeta", "you took it out of this folder") : t("todavía no está aquí", "it isn't here yet")} ([${t("verlo en Moodle", "see it on Moodle")}](${address(pageOf(f.url))}))`;
    return f.pdf && f.path ? `- [${name}](${address(f.pdf)}) ${t("en PDF", "as a PDF")} ([${t("original", "original")}](${address(f.path)}))` : `- [${name}](${address(at)})${size}`;
  });

  const parts = [
    `# ${a.title.replace(/[\\*_`#<[]/g, "\\$&")}`,
    // The date isn't part of the key: reading the same again changes nothing.
    [...about, [t("Leído de Moodle", "Read from Moodle"), when(a.readAt)]].map(([k, v]) => `- **${k}:** ${v}`).join("\n"),
    `## ${t("Instrucciones", "Instructions")}`,
    body || (a.files.length ? t("El profesor no escribió nada, solo puso archivos.", "The teacher wrote nothing and only left files.") : t("Moodle no muestra instrucciones para esta tarea.", "Moodle shows no instructions for this assignment.")),
    ...(list.length ? [`## ${t("Archivos", "Files")}`, list.join("\n")] : []),
  ];
  return {
    text: `${parts.join("\n\n")}\n`,
    // From what goes in and not from what comes out: two computers write the same date differently.
    key: mark(JSON.stringify([VERSION, lang, zone, a.title, course, worth == null ? null : points(worth), dueAt, closesAt, a.online, a.rules, a.instructions, files.map((f) => [f.url, f.name, place(f), f.path, f.step === "removed"])])),
    asked: mark(JSON.stringify([a.title, dueAt, closesAt, a.instructions.replace(/\s+/g, " ")])),
    day: dayOf(a.readAt),
    facts: { worth, extendedTo },
    read: a.readAt,
  };
}
