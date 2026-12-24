"use client";

// Handing in, for the whole app: the files that wait, what is going up now and how it ended.
// It lives above the screens, so closing one doesn't stop anything.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { disk } from "../disk.ts";
import type { AnyFile } from "../dropped";
import { behind, nameFor, wentWith, type Went } from "../folders/offer.ts";
import type { Work } from "../folders/types.ts";
import type { Assignment } from "../moodle/assignments.ts";
import { namesFor } from "../moodle/files.ts";
import { handIn, HandInError, outcome, unfit, type LocalFile, type Mark, type Plan, type Problem, type Step } from "../moodle/handIn.ts";
import { outbox, type Waiting } from "../moodle/outbox.ts";
import { isAuthError, runner } from "../moodle/run.ts";
import { readMoodle, submitMoodle } from "../moodle/transport.ts";
import { demoHandIn } from "./demoAssignments.ts";
import { DEMO } from "./demoFlag.ts";
import type { Pulse } from "./usePulse";

export interface Job {
  cmid: number;
  step: Step;
  stopping: boolean;
}
/** How the last try ended. Without an error, Moodle confirmed it. */
export interface End {
  at: number;
  error: Error | null;
}

/** The assignment's folder, to look at it once more before sending. null when it isn't there. */
export interface Source {
  term: string;
  work: () => Promise<Work[] | null>;
}

// What was being saved in Moodle, in case the app closes before it is known how that ended.
const KEY = DEMO ? "pulse.demo.handin" : "pulse.v1.handin";
/** What went from each folder, to know later whether the student changed it. */
const WENT = DEMO ? "pulse.demo.went" : "pulse.v1.went";
type Each<T> = Record<number, T>;
function recall<T extends { files: unknown[] }>(key: string, good: (x: T) => boolean = () => true): Each<T> {
  try {
    const all = JSON.parse(disk.getItem(key) ?? "{}") as Each<T>;
    return Object.fromEntries(Object.entries(all).filter(([, x]) => Array.isArray(x?.files) && good(x)));
  } catch {
    return {};
  }
}
function note<T extends { files: unknown[] }>(key: string, all: Each<T>, cmid: number, one: T | null): Each<T> {
  const { [cmid]: _was, ...rest } = all;
  const next = one ? { ...rest, [cmid]: one } : rest;
  try {
    disk.setItem(key, JSON.stringify(next));
  } catch {
    // no room: it goes on, only without this safety net
  }
  return next;
}
const readMarks = () => recall<Mark>(KEY, (m) => Number.isFinite(m.at) && Number.isFinite(m.cmid));

/** `onEnd` hears about every end, also the ones nobody is looking at. */
export function useHandIn(pulse: Pulse, onEnd: (a: Assignment, end: End) => void) {
  const [waiting, setWaiting] = useState<Waiting>({});
  /** Files being copied to this device. */
  const [adding, setAdding] = useState<{ cmid: number; name: string; part: number }[]>([]);
  const [job, setJob] = useState<Job | null>(null);
  const [ends, setEnds] = useState<Record<number, End>>({});
  /** Assignments with something sent that Moodle hasn't confirmed or denied. */
  const [doubts, setDoubts] = useState<number[]>([]);
  const [went, setWent] = useState<Each<Went>>({});
  const busy = useRef<number | null>(null);
  const stopped = useRef(false);
  const told = useRef(onEnd);
  told.current = onEnd;

  const { takeAssignment, refreshAssignment, sync, connected, ready } = pulse;
  const { assignments } = pulse.data;

  // One thing at a time: a copy could be on its way when it is taken out, or asked for twice.
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const inLine = useCallback(<T,>(what: () => Promise<T>): Promise<T> => {
    const next = line.current.then(what);
    line.current = next.catch(() => {});
    return next;
  }, []);

  const list = useCallback(() => outbox.list().then(setWaiting, () => {}), []);
  useEffect(() => {
    list();
    setDoubts(Object.keys(readMarks()).map(Number));
    setWent(recall<Went>(WENT));
  }, [list]);

  const dismiss = useCallback((cmid: number) => setEnds(({ [cmid]: _was, ...rest }) => rest), []);
  const mark = useCallback((cmid: number, m: Mark | null) => {
    note(KEY, readMarks(), cmid, m);
    setDoubts((d) => (m ? [...new Set([...d, cmid])] : d.filter((x) => x !== cmid)));
  }, []);

  /** Moodle was asked and this is how it is: what already got there no longer waits here. */
  const settle = useCallback(
    async (a: Assignment, error: Error | null, sent: Mark["files"]) => {
      const there = new Set(a.submission?.files.map((f) => f.name));
      const files = (await outbox.list().catch((): Waiting => ({})))[a.cmid] ?? [];
      const kind = error instanceof HandInError ? error.kind : null;
      if (!error || kind === "draft") await outbox.clear(a.cmid).catch(() => {});
      else if (kind === "other") for (const f of files) if (there.has(f.name) && sent.some((s) => s.name === f.name)) await outbox.remove(a.cmid, f.name).catch(() => {});
      await list();
    },
    [list],
  );

  /** Brings one file here, or says why not. */
  const bring = useCallback(async (a: Assignment, name: string, copy: (told: (part: number) => void) => Promise<LocalFile>): Promise<(Problem | Error)[]> => {
    const tell = (part: number) => setAdding((l) => [...l.filter((x) => x.cmid !== a.cmid || x.name !== name), { cmid: a.cmid, name, part }]);
    tell(0);
    try {
      const done = await copy(tell);
      // With room for only one, the last one chosen counts.
      if (a.rules.files!.max === 1) for (const old of (await outbox.list())[a.cmid] ?? []) if (old.name !== done.name) await outbox.remove(a.cmid, old.name);
      return [];
    } catch (e) {
      // A folder looks like a file until someone tries to read it.
      return [e instanceof DOMException ? { kind: "blank", name } : (e as Error)];
    } finally {
      setAdding((l) => l.filter((x) => x.cmid !== a.cmid || x.name !== name));
    }
  }, []);
  /** Files from the system's window, or dropped on this one. Those can also come from the assignment's folder. */
  const choose = useCallback(
    (a: Assignment, files: AnyFile[], term?: string) => {
      dismiss(a.cmid);
      return inLine(async () => {
        const names = namesFor(files);
        const all = files.map((file, i) => ({ file, name: names[i], no: unfit(a.rules, { name: file.name, bytes: file.size }) }));
        const out: (Problem | Error)[] = all.flatMap((f) => f.no ?? []);
        const good = all.filter((f) => !f.no);
        for (const { file, name } of a.rules.files!.max === 1 ? good.slice(-1) : good) out.push(...(await bring(a, name, (told) => outbox.add(a.cmid, file, name, told, term))));
        await list();
        return out;
      });
    },
    [dismiss, inLine, bring, list],
  );
  /** One of the assignment's folder. */
  const take = useCallback(
    (a: Assignment, term: string, file: Work) => {
      dismiss(a.cmid);
      return inLine(async () => {
        const name = nameFor(file, a.rules.files!.max === 1 ? [] : ((await outbox.list())[a.cmid] ?? []));
        const out = await bring(a, name, () => outbox.take(term, a.cmid, file, name));
        await list();
        return out;
      });
    },
    [dismiss, inLine, bring, list],
  );
  const update = useCallback(
    async (cmid: number, term: string, work: Work[]) => {
      const late = behind((await outbox.list())[cmid] ?? [], work);
      for (const { copy, now } of late) await outbox.take(term, cmid, now, copy.name);
      if (late.length) await list();
    },
    [list],
  );
  /** The student went on working on what they had chosen: the copies follow, until they are on their way. */
  const follow = useCallback((cmid: number, term: string, work: Work[]) => inLine(async () => void (busy.current !== cmid && (await update(cmid, term, work)))), [inLine, update]);
  const drop = useCallback(
    (cmid: number, name?: string) => {
      dismiss(cmid);
      return inLine(() => (name == null ? outbox.clear(cmid) : outbox.remove(cmid, name)).then(list, list));
    },
    [dismiss, inLine, list],
  );

  const send = useCallback(
    async (a: Assignment, plan: Plan, folder?: Source) => {
      if (busy.current != null) return;
      busy.current = a.cmid;
      stopped.current = false;
      dismiss(a.cmid);
      const step = (s: Step) => setJob((j) => ({ cmid: a.cmid, step: s, stopping: s.at === "uploading" && !!j?.stopping }));
      step({ at: "looking" });
      let made: Mark | null = null;
      let now: Assignment | null = null;
      let error: Error | null = null;
      try {
        // What goes is what the student has saved, not what they had when they chose it.
        await inLine(async () => {
          const work = await folder?.work().catch(() => null);
          if (work) await update(a.cmid, folder!.term, work);
        }).catch((e: Error) => {
          throw new HandInError("upload", { said: e.message });
        });
        const here = (await outbox.list())[a.cmid] ?? [];
        plan = { ...plan, add: plan.add.map((f) => here.find((x) => x.name === f.name) ?? f) };
        now = DEMO
          ? await demoHandIn(a, plan, step, () => stopped.current)
          : await handIn(a, plan, { read: (fn, params) => runner(readMoodle)(fn, params), write: submitMoodle, upload: outbox.upload(a.cmid), stopped: () => stopped.current, mark: (m) => mark(a.cmid, (made = m)) }, step);
      } catch (e) {
        error = e as Error;
        if (e instanceof HandInError) now = e.now;
      }
      const sent = made as Mark | null;
      if (now && !error) {
        const all = recall<Went>(WENT);
        const what = wentWith(all[a.cmid], a.submission, plan, now.submission!);
        setWent(note(WENT, all, a.cmid, what.files.length ? what : null));
      }
      if (now) takeAssignment(now);
      // Nobody knows how it ended: it is asked again until Moodle answers.
      if (sent) mark(a.cmid, now ? null : { ...sent, at: Date.now() });
      if (now) await settle(now, error, sent?.files ?? []);
      const end: End = { at: Date.now(), error };
      busy.current = null;
      setJob(null);
      setEnds((all) => ({ ...all, [a.cmid]: end }));
      if (error && isAuthError(error)) refreshAssignment(a.cmid).catch(() => {});
      told.current(now ?? a, end);
      if (now && !DEMO) sync();
    },
    [dismiss, inLine, update, mark, settle, takeAssignment, refreshAssignment, sync],
  );
  const stop = useCallback(() => {
    stopped.current = true;
    setJob((j) => j && { ...j, stopping: true });
    outbox.stop();
  }, []);

  // Signed in again: what was said about the session is over. The files are still waiting.
  useEffect(() => {
    if (connected) setEnds((all) => Object.fromEntries(Object.entries(all).filter(([, end]) => !end.error || !isAuthError(end.error))));
  }, [connected]);

  // A doubt is over with the first thing Moodle says after it began.
  useEffect(() => {
    if (!ready) return;
    for (const m of Object.values(readMarks())) {
      const a = assignments[m.cmid];
      if (busy.current === m.cmid || !a?.submission || a.submission.readAt <= m.at) continue;
      const is = outcome(m, a.submission);
      const error = is === "done" ? null : new HandInError(is, { now: a });
      mark(m.cmid, null);
      settle(a, error, m.files).then(() => {
        const end = { at: Date.now(), error };
        setEnds((all) => ({ ...all, [m.cmid]: end }));
        told.current(a, end);
      });
    }
  }, [assignments, ready, mark, settle]);
  useEffect(() => {
    if (!doubts.length || !connected || DEMO) return;
    const check = () => {
      if (document.visibilityState === "visible" && navigator.onLine) for (const cmid of doubts) if (busy.current !== cmid) refreshAssignment(cmid).catch(() => {});
    };
    check();
    const timer = setInterval(check, 45_000);
    window.addEventListener("online", check);
    return () => (clearInterval(timer), window.removeEventListener("online", check));
  }, [doubts, connected, refreshAssignment]);

  const open = useCallback((cmid: number, f: LocalFile) => outbox.open(cmid, f.name), []);
  /** Everything about handing in that this device keeps. */
  const forget = useCallback(() => {
    disk.removeItem(KEY);
    disk.removeItem(WENT);
    setWent({});
    setDoubts([]);
    setEnds({});
    return outbox.clear().then(list, list);
  }, [list]);

  return useMemo(() => ({ waiting, adding, job, ends, doubts, went, choose, take, follow, drop, send, stop, dismiss, open, forget }), [waiting, adding, job, ends, doubts, went, choose, take, follow, drop, send, stop, dismiss, open, forget]);
}
export type HandIns = ReturnType<typeof useHandIn>;
