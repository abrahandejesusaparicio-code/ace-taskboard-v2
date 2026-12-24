// Prepares one assignment's folder, step by step: the folder, the instructions, the files,
// their PDFs, and the instructions again with links to what arrived. Everything it asks the
// disk can be asked twice, so it goes on from wherever it was left.

import { inlineOf, instructions, isDue, askFor, type Job } from "./plan.ts";
import type { Disk, Folder, Options } from "./types.ts";

export interface Step {
  cmid: number;
  title: string;
  doing: "fetch" | "convert";
  file: string;
}
export interface Extra {
  /** Which of the student's folders it is, or "" for a new one. */
  choice?: string;
  /** The student asked for it: put back what is missing, try again, and bring the big ones too. */
  again?: boolean;
}

export interface Run {
  disk: Disk;
  term: string;
  options: Options;
  /** There is a LibreOffice to make the PDFs. */
  converter: boolean;
  told?: (step: Step) => void;
  /** The folder after each step. */
  seen?: (folder: Folder) => void;
  /** false: stop before the next step. */
  goes?: () => boolean;
}

/** Trouble that every folder would find: src-tauri/src/files.rs, convert.rs and folders.rs say these. */
const GENERAL = /^(No se pudo conectar a Moodle|La sesión de Moodle caducó|Moodle no está conectado|No queda espacio|Se detuvo|La carpeta del cuatrimestre no está|Falta LibreOffice)/;
export const isGeneral = (e: Pick<Error, "message">) => GENERAL.test(e.message);

/** Trouble with one file stays noted in its folder. What this throws would stop the next one too, or it is about the folder itself. */
export async function prepare({ disk, term, options, converter, told, seen, goes = () => true }: Run, job: Job, extra: Extra = {}): Promise<Folder> {
  const { a } = job;
  let folder!: Folder;
  const after = async (step: Promise<Folder>) => {
    folder = await step;
    seen?.(folder);
  };
  await after(disk.open(term, askFor(job, options, extra)));
  if (!folder.here) return folder;
  const write = async () => {
    const text = instructions(job, folder, options.lang);
    if (folder.text?.key !== text.key) await after(disk.write(term, a.cmid, text));
  };
  await write();
  for (const step of converter ? (["fetch", "convert"] as const) : (["fetch"] as const)) {
    for (const { url, name } of folder.files.filter((f) => isDue(f, step, Date.now(), extra.again))) {
      if (!goes()) return folder;
      told?.({ cmid: a.cmid, title: a.title, doing: step, file: name });
      await after(step === "fetch" ? disk.fetch(term, a.cmid, url, inlineOf(a, url)) : disk.convert(term, a.cmid, url));
    }
    await write();
  }
  return folder;
}

/** One after the other, in the order they come. What stops everything is `error`; what is wrong with one folder is in `wrong`. */
export async function prepareAll(run: Run, jobs: Job[], done?: (folder: Folder) => void, extra?: Extra): Promise<{ error: Error | null; wrong: Record<number, Error> }> {
  const wrong: Record<number, Error> = {};
  for (const job of jobs) {
    if (run.goes && !run.goes()) break;
    try {
      const folder = await prepare(run, job, extra);
      done?.(folder);
    } catch (e) {
      const error = e instanceof Error ? e : new Error(String(e));
      if (isGeneral(error)) return { error, wrong };
      wrong[job.a.cmid] = error;
    }
  }
  return { error: null, wrong };
}
