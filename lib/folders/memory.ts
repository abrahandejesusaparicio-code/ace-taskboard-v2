// Folders that only live in memory: for the sample data, the browser while developing, and
// the tests. The same answers as src-tauri/src/folders.rs, without a disk or versions.

import { extension } from "../moodle/files.ts";
import type { Folder, FolderDisk, FolderFile, FolderJob, Look, Options, Work } from "./types.ts";

const OFFICE = new Set(["docx", "doc", "odt", "rtf", "pptx", "ppt", "ppsx", "pps", "odp", "xlsx", "xls", "ods"]);

/** A title as the name of a folder. */
const folderName = (s: string) => s.replace(/: /g, " - ").replace(/[:/\\|]/g, "-").replace(/[*?"<>]/g, "").replace(/\s+/g, " ").trim() || "Tarea";
const pdfName = (name: string) => `Resources/${name.replace(/\.[^.]+$/, "")}.pdf`;
const placeOf = (f: Pick<FolderFile, "name" | "picture">) => `${f.picture ? "Resources/Images" : OFFICE.has(extension(f.name)) ? "Originals" : "Resources"}/${f.name}`;

interface Term {
  root: string;
  /** Its disk was taken out. */
  away?: boolean;
  options: Options | null;
  dirs: Set<string>;
  folders: Map<number, Folder>;
}

export interface MemoryDisk extends FolderDisk {
  /** Everything there is, to look at it or to spoil it. */
  state: { terms: Map<string, Term>; converter: string | null };
  /** What the instructions of one say. */
  read(term: string, cmid: number): string;
  /** The student saves something in a folder, or takes it out. */
  put(term: string, cmid: number, work: Work): void;
  take(term: string, cmid: number, path: string): void;
}

export interface MemoryOptions {
  /** What happens before each step: some time, or an error for the tests. */
  before?: (what: "fetch" | "convert" | "write" | "open", name: string) => Promise<void> | void;
  converter?: string | null;
  /** The folder "chosen" for a term. */
  pick?: (term: string) => { root: string; dirs?: string[] } | null;
  show?: (text: string | null) => void;
}

export function memoryDisk({ before = () => {}, converter = "26.8", pick = (term) => ({ root: `~/Universidad/${term}` }), show = () => {} }: MemoryOptions = {}): MemoryDisk {
  const state: MemoryDisk["state"] = { terms: new Map(), converter };
  const { terms } = state;
  const picked = new Map<string, Term>();
  const texts = new Map<string, string>();
  const works = new Map<string, Work[]>();
  /** When Moodle was asked about what each one has. */
  const reads = new Map<string, number>();
  // What is answered is a copy, as it is when it comes from the disk.
  const copy = <T>(x: T): T => structuredClone(x);

  const lookAt = (term: Term | undefined): Look =>
    copy({
      root: term?.root ?? null, ready: !!term && !term.away, options: term?.options ?? null, dirs: [...(term?.dirs ?? [])].sort(), folders: [...(term?.folders.values() ?? [])],
      converter: term ? state.converter : null, install: term && !state.converter ? "sudo pacman -S libreoffice-fresh" : null, before: !term && terms.size > 0,
    });
  const at = (term: string): Term => {
    const found = terms.get(term);
    if (!found || found.away) throw new Error("La carpeta del cuatrimestre no está.");
    return found;
  };
  const one = (term: string, cmid: number): Folder => {
    const found = at(term).folders.get(cmid);
    if (!found?.here) throw new Error("Esa carpeta ya no está donde estaba.");
    return found;
  };
  /** Their own first, and the newest. */
  const inOrder = (all: Work[]) => [...all].sort((a, b) => Number(b.path.startsWith("My Work/")) - Number(a.path.startsWith("My Work/")) || b.at - a.at || a.path.localeCompare(b.path));
  const file = (folder: Folder, url: string, step: FolderFile["step"]) => folder.files.find((f) => f.url === url && f.step === step);

  return {
    state,
    look: async (term) => lookAt(terms.get(term)),
    async pick(term) {
      const chosen = pick(term);
      if (!chosen) return null;
      const next: Term = { root: chosen.root, options: null, dirs: new Set(chosen.dirs), folders: new Map() };
      picked.set(term, next);
      return lookAt(next);
    },
    async set(term, options, chosen) {
      const next = picked.get(term);
      if (chosen && next) {
        terms.set(term, next);
        picked.delete(term);
      }
      at(term).options = copy(options);
      return lookAt(terms.get(term));
    },
    async open(term, job: FolderJob) {
      const t = at(term);
      await before("open", job.title);
      let f = t.folders.get(job.cmid);
      if (f && !f.here && !job.again && job.choice == null) return copy(f);
      if (!f?.here) {
        const taken = new Set([...t.folders.values()].map((x) => x.path));
        const name = `${folderName(job.into)}/${job.choice || folderName(job.title)}`;
        let path = name;
        for (let n = 2; taken.has(path); n++) path = `${name} (${n})`;
        f = { cmid: job.cmid, course: job.course, path, here: true, choices: [], text: null, files: [], work: null };
        t.folders.set(job.cmid, f);
        t.dirs.add(folderName(job.into));
      }
      const key = `${term} ${job.cmid}`;
      if ((reads.get(key) ?? 0) > job.read) return copy(f);
      reads.set(key, job.read);
      const was = f.files;
      const kept = was.filter((x) => x.path && !job.files.some((w) => w.url === x.url)).map((x) => ({ ...x, gone: true }));
      f.files = [
        ...job.files.map((w): FolderFile => {
          const old = was.find((x) => x.url === w.url);
          const { url, name, at, bytes, picture } = w;
          if (old && old.at === at) return { ...old, name, bytes, gone: false, ...(job.again && { error: null, next: null, step: old.step === "removed" ? ("fetch" as const) : old.step }) };
          return { url, name, at, bytes, picture, path: old?.path ?? null, pdf: old?.pdf ?? null, step: "fetch", error: null, next: null, gone: false };
        }),
        ...kept,
      ];
      return copy(f);
    },
    async fetch(term, cmid, url) {
      const f = file(one(term, cmid), url, "fetch");
      if (f) {
        try {
          await before("fetch", f.name);
          Object.assign(f, { path: placeOf(f), step: !f.picture && OFFICE.has(extension(f.name)) ? "convert" : "ready", error: null, next: null });
        } catch (e) {
          if (!(e instanceof OneFileError)) throw e;
          Object.assign(f, { error: e.message, next: e.next });
        }
      }
      return copy(one(term, cmid));
    },
    async convert(term, cmid, url) {
      const f = file(one(term, cmid), url, "convert");
      if (f) {
        try {
          await before("convert", f.name);
          Object.assign(f, { pdf: pdfName(f.name), step: "ready", error: null, next: null });
        } catch (e) {
          if (!(e instanceof OneFileError)) throw e;
          Object.assign(f, { error: e.message, next: e.next });
        }
      }
      return copy(one(term, cmid));
    },
    async write(term, cmid, text) {
      const f = one(term, cmid);
      if (f.text?.key !== text.key && (reads.get(`${term} ${cmid}`) ?? 0) <= text.read) {
        await before("write", text.text);
        f.text = { path: "INSTRUCTIONS.md", key: text.key, asked: text.asked, facts: text.facts, here: true };
        texts.set(`${term} ${cmid}`, text.text);
      }
      return copy(f);
    },
    folder: async (term, cmid) => copy({ ...(at(term).folders.get(cmid) ?? { cmid, course: 0, path: "", here: false, choices: [], text: null, files: [] }), work: inOrder(works.get(`${term} ${cmid}`) ?? []) }),
    show: async (term, cmid, path) => show(path === "INSTRUCTIONS.md" ? (texts.get(`${term} ${cmid}`) ?? null) : null),
    stop: () => {},
    read: (term, cmid) => texts.get(`${term} ${cmid}`) ?? "",
    take: (term, cmid, path) => void works.set(`${term} ${cmid}`, (works.get(`${term} ${cmid}`) ?? []).filter((w) => w.path !== path)),
    put: (term, cmid, work) => void works.set(`${term} ${cmid}`, [...(works.get(`${term} ${cmid}`) ?? []).filter((w) => w.path !== work.path), work]),
  };
}

/** Trouble with one file: it is noted next to it, and the rest goes on. */
export class OneFileError extends Error {
  next: number | null;
  constructor(message: string, next: number | null = null) {
    super(message);
    this.next = next;
  }
}
