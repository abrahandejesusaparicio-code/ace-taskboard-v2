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
  text: ["doc", "docx", "odt", "rtf", "txt"],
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
