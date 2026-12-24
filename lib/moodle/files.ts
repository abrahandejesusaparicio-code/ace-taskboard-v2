// What there is to know about a file that lives in Moodle: one a teacher attached or one the
// student handed in. No browser or Node code. The files themselves are fetched only when
// someone opens them (openFile.ts, and src-tauri/src/files.rs in the app).

import { SITE } from "../sorter/moodleSource.ts";

export interface RemoteFile {
  name: string;
  /** Its folder inside the assignment: "/" unless someone made one. */
  folder: string;
  url: string;
  bytes: number | null;
  /** MIME type, as Moodle says. */
  type: string | null;
  /** When it last changed. With the address, it tells one version from another. */
  at: number | null;
}

/** One entry of a files list from the web service. Folders come as a file named ".". */
export function toFile(raw: any): RemoteFile | null {
  if (typeof raw?.filename !== "string" || typeof raw.fileurl !== "string" || !raw.filename || raw.filename === ".") return null;
  return { name: raw.filename, folder: raw.filepath || "/", url: raw.fileurl, bytes: raw.filesize ?? null, type: raw.mimetype ?? null, at: raw.timemodified ? raw.timemodified * 1000 : null };
}
export const toFiles = (list: unknown): RemoteFile[] => (Array.isArray(list) ? list.map(toFile).filter((f): f is RemoteFile => f != null) : []);

const DOOR = "/webservice/pluginfile.php/";

/** Moodle's own files, by the door that takes the app's session. The session never goes anywhere else. */
export function isMoodleFile(url: string): boolean {
  try {
    const u = new URL(url);
    return u.origin === SITE && !u.username && !u.password && u.pathname.startsWith(DOOR);
  } catch {
    return false;
  }
}

/** The file an address inside a text points to: the one on the list, or what the address itself says. */
export function fileAt(url: string, known: RemoteFile[] = []): RemoteFile {
  const bare = (u: string) => u.split(/[?#]/)[0];
  const found = known.find((f) => bare(f.url) === bare(url));
  if (found) return found;
  let name = "";
  try {
    name = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
  } catch {
    // an address that can't be read has no name
  }
  return { name: name || "archivo", folder: "/", url, bytes: null, type: null, at: null };
}

export const extension = (name: string) => (/\.([a-z0-9]{1,8})$/i.exec(name.trim())?.[1] ?? "").toLowerCase();

const KINDS = {
  pdf: ["pdf"],
  text: ["doc", "docx", "odt", "rtf", "txt", "md"],
  sheet: ["xls", "xlsx", "ods", "csv"],
  slides: ["ppt", "pptx", "odp"],
  image: ["png", "jpg", "jpeg", "gif", "webp", "heic", "bmp"],
  audio: ["mp3", "m4a", "wav", "ogg"],
  video: ["mp4", "m4v", "mov", "webm", "mkv"],
  archive: ["zip", "rar", "7z"],
} as const;
export type FileKind = keyof typeof KINDS | "other";

export function fileKind(name: string): FileKind {
  const end = extension(name);
  return (Object.keys(KINDS) as (keyof typeof KINDS)[]).find((k) => (KINDS[k] as readonly string[]).includes(end)) ?? "other";
}

/**
 * What may be opened with the system's own app. The rest, a program for example, can only be
 * saved. src-tauri/src/files.rs keeps the same list; assignments.test.ts compares them.
 */
export const OPENABLE: string[] = Object.values(KINDS).flat();
export const canOpen = (name: string) => OPENABLE.includes(extension(name));

/** "2.4 MB", "340 KB". Counted as Moodle does: its 20 MB limit is 20 × 1024 × 1024. */
export function sizeText(bytes: number): string {
  const [n, unit] = bytes < 1024 * 1000 ? [bytes / 1024, "KB"] : bytes < 1024 ** 3 ? [bytes / 1024 ** 2, "MB"] : [bytes / 1024 ** 3, "GB"];
  const short = unit === "KB" ? Math.max(1, Math.round(n)) : Number(n.toFixed(n < 10 ? 1 : 0));
  return `${short}\u00a0${unit}`;
}

// ───────────────────────────────────────────────────────────── what an assignment takes

/** Moodle's own groups of files (lib/classes/filetypes.php, 4.5), for what a teacher can choose. */
const GROUPS: Record<string, string> = {
  archive: "7z bdoc cdoc ddoc gtar tgz gz gzip hqx rar sit tar zip",
  audio: "aac aif aiff aifc au flac m3u mp3 m4a oga ogg ra ram rm wav wma",
  document: "doc docx epub gdoc odt ott oth pdf rtf",
  html_audio: "aac flac mp3 m4a oga ogg wav",
  html_track: "vtt",
  html_video: "fmp4 mov mp4 m4v ogv webm",
  image: "ai bmp gdraw gif ico jpe jpeg jpg pct pic pict png svg svgz tif tiff",
  optimised_image: "gif jpe jpeg jpg png",
  presentation: "gslides odp otp pps ppt pptx pptm potx potm ppam ppsx ppsm pub sxi sti",
  spreadsheet: "csv gsheet ods ots xls xlsx xlsm",
  video: "3gp avi dv dif flv f4v fmp4 mov movie mp4 m4v mpeg mpe mpg ogv qt rmvb rv ts webm wmv asf",
  web_audio: "aac flac mp3 m4a oga ogg ra wav",
  web_file: "css html xhtml htm js scss",
  web_image: "gif jpe jpeg jpg png svg svgz",
  web_video: "avi flv f4v fmp4 mov mp4 m4v mpeg mpe mpg ogv qt ts webm",
};

/** Whether a file is of the kinds an assignment asks for. null when one of them is unknown here. */
export function accepts(types: string[], name: string): boolean | null {
  if (!types.length) return true;
  const end = extension(name);
  const said = types.map((x) => (GROUPS[x] ? GROUPS[x].split(" ").includes(end) : /^\.?[a-z0-9]+$/.test(x) ? x.replace(/^\./, "") === end : null));
  return said.includes(true) ? true : said.includes(null) ? null : false;
}

/** For the system's file picker: only what the assignment takes, or everything when that can't be said. */
export function pickable(types: string[]): string | undefined {
  const all = types.map((x) => (GROUPS[x] ? GROUPS[x].split(" ") : /^\.?[a-z0-9]+$/.test(x) ? [x.replace(/^\./, "")] : null));
  return all.length && all.every(Boolean) ? all.flat().map((x) => `.${x}`).join(",") : undefined;
}

/** The name Moodle will give a file: it drops these characters. src-tauri/src/handin.rs does the same. */
export const moodleName = (name: string) => name.replace(/[\p{Cc}&<>"`|':\\/]/gu, "").trim();

/** The names files will wait under: as Moodle will call them, and without repeating one or any of the `taken`. */
export function namesFor(files: { name: string }[], taken: string[] = []): string[] {
  const used = new Set(taken);
  return files.map(({ name }) => {
    // The same as safe_name in src-tauri/src/files.rs: no dots in front, nothing that can't be seen.
    const clean = moodleName(name).replace(/[\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, "").replace(/[*?]/g, "_").replace(/^[. ]+|[. ]+$/g, "") || "archivo";
    const dot = clean.lastIndexOf(".");
    const [stem, end] = dot > 0 ? [clean.slice(0, dot), clean.slice(dot)] : [clean, ""];
    let out = clean;
    for (let n = 2; used.has(out); n++) out = `${stem} (${n})${end}`;
    used.add(out);
    return out;
  });
}
