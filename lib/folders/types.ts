// The folders of the term: what there is on the disk, as src-tauri/src/folders.rs tells it.

import type { Lang } from "../grades/describe.ts";

export interface FolderFile {
  url: string;
  name: string;
  at: number | null;
  bytes: number | null;
  /** Shown inside the text. */
  picture: boolean;
  /** Inside the assignment's folder. null until it arrives. */
  path: string | null;
  pdf: string | null;
  /** What is left to do with it. "removed": the student took it away. */
  step: "fetch" | "convert" | "ready" | "removed";
  error: string | null;
  /** When it is tried again by itself. With an error and without this, it waits for the student. */
  next: number | null;
  /** Moodle doesn't show it any more. */
  gone: boolean;
}

/** A file of the student's. */
export interface Work {
  path: string;
  bytes: number;
  at: number;
  /** One of the teacher's, that the student changed. */
  edited: boolean;
}

/** What the organizer doesn't ask Moodle about. It takes it from here, as the app left it. */
export interface Facts {
  /** Points of the final grade. null: it isn't known. */
  worth?: number | null;
  /** A later date, only for this student. */
  extendedTo?: number | null;
}

export interface Folder {
  cmid: number;
  course: number;
  /** Inside the term's folder. */
  path: string;
  /** false: it was there and now it isn't. */
  here: boolean;
  /** Folders the student already had that could be this one. */
  choices: string[];
  text: { path: string; key: string; asked: string; facts: Facts | null; here: boolean } | null;
  files: FolderFile[];
  /** Only when this folder is asked for. */
  work: Work[] | null;
}

/** What the student decided for a term. */
export interface Options {
  /** Every assignment, or only what is left to hand in. The ones that have a folder always go on. */
  all: boolean;
  /** Courses without folders. */
  off: number[];
  /** The folder of each course, by its number. */
  into: Record<number, string>;
  /** The name of each course as the student sees it, for the organizer. */
  names: Record<number, string>;
  paused: boolean;
  lang: Lang;
}

export interface Look {
  /** As a person reads it: "~/Universidad/2027". null while none was chosen. */
  root: string | null;
  /** It is there now. */
  ready: boolean;
  options: Options | null;
  /** The folders right inside it. */
  dirs: string[];
  folders: Folder[];
  /** The version of the LibreOffice that makes the PDFs. null when there is none. */
  converter: string | null;
  /** How to install it. */
  install: string | null;
  /** Another term has its folder. */
  before: boolean;
}

export interface Wanted {
  url: string;
  name: string;
  at: number | null;
  bytes: number | null;
  picture: boolean;
  /** The day of this version, for its name when there are two. */
  day: string;
}

export interface FolderJob {
  cmid: number;
  course: number;
  title: string;
  into: string;
  files: Wanted[];
  repeated: boolean;
  choice?: string;
  again?: boolean;
  /** When Moodle was asked. A folder that knows something later stays as it is. */
  read: number;
}

export interface NewText {
  text: string;
  key: string;
  asked: string;
  day: string;
  facts: Facts;
  read: number;
}

/** What it takes to prepare folders: the app's own commands, or the same program asked by the organizer. */
export interface Disk {
  look(term: string): Promise<Look>;
  open(term: string, job: FolderJob): Promise<Folder>;
  /** `inline`: the bytes, in base64, of a picture that came inside the text. */
  fetch(term: string, cmid: number, url: string, inline: string | null): Promise<Folder>;
  convert(term: string, cmid: number, url: string): Promise<Folder>;
  write(term: string, cmid: number, text: NewText): Promise<Folder>;
}

/** The rest of what the app does with them. The organizer doesn't need it. */
export interface FolderDisk extends Disk {
  /** The student chooses the term's folder. Nothing changes until `set`. null when they change their mind. */
  pick(term: string): Promise<Look | null>;
  /** `picked`: the folder just chosen becomes the term's. */
  set(term: string, options: Options, picked: boolean): Promise<Look>;
  /** One folder, with the student's own files. */
  folder(term: string, cmid: number): Promise<Folder>;
  /** Opens the term's folder, an assignment's, or a file in it. */
  show(term: string, cmid: number | null, path: string | null): Promise<void>;
  /** Cuts the download or the conversion that is going on. */
  stop(): void;
}

/** The questions src-tauri/src/folders.rs understands. The app and the organizer each have their own way to ask. */
export const diskWith = (ask: <T>(question: object) => Promise<T>): Disk & Pick<FolderDisk, "set" | "folder"> => ({
  look: (term) => ask({ do: "look", term }),
  set: (term, options, picked) => ask({ do: "set", term, options, picked }),
  open: (term, job) => ask({ do: "open", term, job }),
  fetch: (term, cmid, url, inline) => ask({ do: "fetch", term, cmid, url, inline }),
  convert: (term, cmid, url) => ask({ do: "convert", term, cmid, url }),
  write: (term, cmid, text) => ask({ do: "write", term, cmid, text }),
  folder: (term, cmid) => ask({ do: "folder", term, cmid }),
});

/** Courses without a term in Moodle's code. */
export const termKey = (term: string | null) => term ?? "sin-periodo";
