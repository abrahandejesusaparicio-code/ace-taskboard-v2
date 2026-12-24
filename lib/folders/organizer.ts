// With the app closed, the organizer prepares the folders. It decides the same as the app and
// asks the app's own program for the rest (`--folders`, src-tauri/src/lib.rs), so there is
// only one that touches the disk and the student's session stays where it was.

import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { toGradebook, type RawCourse } from "../grades/moodle.ts";
import type { Gradebook } from "../grades/types.ts";
import { toAssignment, type Assignment } from "../moodle/assignments.ts";
import { isSettledCourse, type Caller, type MoodleSource } from "../sorter/moodleSource.ts";
import { DEFAULTS, inOrder, isWanted, repeatedTitles, type Job } from "./plan.ts";
import { prepareAll } from "./prepare.ts";
import { termKey, type Disk, type Folder, type FolderJob, type Look, type NewText } from "./types.ts";

/** V2 next to the first version, or in its place (scripts/build-apps.sh). */
const APPS = ["com.ace.taskboard.v2", "com.ace.taskboard"];
/** The service has five minutes for everything. What is left goes on the next time. */
const TIME = 2 * 60_000;

/** What the app left written: its program and the terms that have a folder. */
function setup(): { app: string; terms: string[] } | null {
  const data = process.env.XDG_DATA_HOME || join(homedir(), ".local", "share");
  const all = APPS.map((name) => join(data, name, "folders.json")).filter(existsSync).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  for (const file of all) {
    const { app, terms } = JSON.parse(readFileSync(file, "utf8")) as { app?: string; terms?: Record<string, unknown> };
    if (app && terms && existsSync(app)) return { app, terms: Object.keys(terms) };
  }
  return null;
}

/** The app is open: it does this itself. */
class AppOpenError extends Error {}

/** A question in each line, and its answer in each line that comes back, in the same order. */
export function connect(app: string): Disk & { close(): void } {
  const program = spawn(app, ["--folders"], { stdio: ["pipe", "pipe", "ignore"] });
  const waiting: { done: (answer: any) => void; no: (e: Error) => void }[] = [];
  let over: Error | null = null;
  const end = (e: Error) => {
    over ??= e;
    for (const w of waiting.splice(0)) w.no(over);
  };
  createInterface({ input: program.stdout }).on("line", (line) => {
    if (!line.startsWith("{")) return;
    const said = JSON.parse(line) as { open?: true; ok?: unknown; no?: string };
    if (said.open) return end(new AppOpenError("La app está abierta."));
    const w = waiting.shift();
    if (said.no != null) w?.no(new Error(said.no));
    else w?.done(said.ok);
  });
  program.on("error", end);
  program.on("close", () => end(new Error("El programa de las carpetas se cerró.")));
  // Writing to one that already left: `close` tells it.
  program.stdin.on("error", () => {});
  const ask = <T>(question: object) =>
    new Promise<T>((done, no) => {
      if (over) return no(over);
      waiting.push({ done, no });
      program.stdin.write(`${JSON.stringify(question)}\n`);
    });
  return {
    look: (term) => ask<Look>({ do: "look", term }),
    open: (term, job: FolderJob) => ask<Folder>({ do: "open", term, job }),
    fetch: (term, cmid, url, inline) => ask<Folder>({ do: "fetch", term, cmid, url, inline }),
    convert: (term, cmid, url) => ask<Folder>({ do: "convert", term, cmid, url }),
    write: (term, cmid, text: NewText) => ask<Folder>({ do: "write", term, cmid, text }),
    close: () => void program.stdin.end(),
  };
}

export interface Told {
  term: string;
  /** Folders looked at, and files that arrived this time. */
  folders: number;
  files: number;
  trouble: string[];
}

/** null when there is nothing to prepare here, or the app is open. `source` is the one that filled the board: the same answers serve for both. */
export async function prepareFolders(call: Caller, source: MoodleSource, now = Date.now()): Promise<Told[] | null> {
  const found = setup();
  if (!found?.terms.length) return null;
  const program = connect(found.app);
  try {
    const { userid } = await call<{ userid: number }>("core_webservice_get_site_info");
    // Without grades: only for its name and its term, read as the app reads them.
    const running = ((await call<RawCourse[]>("core_enrol_get_users_courses", { userid })) ?? []).filter((c) => !isSettledCourse(c, now)).map((c) => toGradebook(c, []));
    const out: Told[] = [];
    for (const term of found.terms) {
      const courses = running.filter((c) => termKey(c.term) === term);
      if (!courses.length) continue;
      const look = await program.look(term);
      const options = { ...DEFAULTS, ...look.options };
      if (!look.ready || options.paused) continue;
      const jobs = await jobsOf(courses, running, look);
      const trouble: string[] = [];
      let [folders, files] = [0, 0];
      const here = (f?: Folder) => f?.files.filter((x) => x.path).length ?? 0;
      const { error, wrong } = await prepareAll({ disk: program, term, options, converter: look.converter != null, goes: () => Date.now() < now + TIME }, inOrder(jobs, now), (folder) => {
        folders++;
        files += here(folder) - here(look.folders.find((f) => f.cmid === folder.cmid));
        for (const f of folder.files) if (f.error) trouble.push(`${f.name}: ${f.error}`);
      });
      for (const [cmid, e] of Object.entries(wrong)) trouble.push(`${jobs.find((j) => j.a.cmid === Number(cmid))?.a.title}: ${e.message}`);
      if (error) trouble.push(error.message);
      out.push({ term, folders, files, trouble });
      if (error) break;
    }
    return out;
  } catch (e) {
    if (e instanceof AppOpenError) return null;
    throw e;
  } finally {
    program.close();
  }

  async function jobsOf(courses: Gradebook[], running: Gradebook[], look: Look): Promise<Job[]> {
    const options = { ...DEFAULTS, ...look.options };
    // Asked for every course, as the board did: then Moodle isn't asked again.
    const answer = await call<any>("mod_assign_get_assignments", { courseids: running.map((c) => c.courseId) });
    const left = options.all ? null : new Set((await source.pending()).map((p) => p.cmid));
    const named = new Map(courses.map((c) => [c.courseId, options.names[c.courseId] ?? c.name]));
    const all: Assignment[] = (answer?.courses ?? []).filter((c: any) => named.has(c.id)).flatMap((c: any) => (c.assignments ?? []).map((raw: any) => toAssignment(raw, c.id, now)));
    const repeated = repeatedTitles(all);
    return all
      .filter((a) => {
        const has = look.folders.some((f) => f.cmid === a.cmid);
        // Without asking about each one, what is left to hand in is what Moodle lists as pending.
        return isWanted(a, options, has, now) && (has || !left || !a.online || left.has(a.cmid));
      })
      .map((a) => ({ a, course: named.get(a.courseId)!, repeated: repeated.has(a.cmid) }));
  }
}
