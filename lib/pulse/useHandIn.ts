"use client";

// Handing in, for the whole app: the files that wait, what is going up now and how it ended.
// It lives above the screens, so closing one doesn't stop anything.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { disk } from "../disk.ts";
import type { Assignment } from "../moodle/assignments.ts";
import { accepts } from "../moodle/files.ts";
import { handIn, HandInError, outcome, type LocalFile, type Mark, type Plan, type Problem, type Step } from "../moodle/handIn.ts";
import { namesFor } from "../moodle/files.ts";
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

// What was being saved in Moodle, in case the app closes before it is known how that ended.
const KEY = DEMO ? "pulse.demo.handin" : "pulse.v1.handin";
type Marks = Record<number, Mark>;
function readMarks(): Marks {
  try {
    const all = JSON.parse(disk.getItem(KEY) ?? "{}") as Marks;
    return Object.fromEntries(Object.entries(all).filter(([, m]) => Array.isArray(m?.files) && Number.isFinite(m.at) && Number.isFinite(m.cmid)));
  } catch {
    return {};
  }
}
function writeMark(cmid: number, mark: Mark | null) {
  const { [cmid]: _was, ...rest } = readMarks();
  try {
    disk.setItem(KEY, JSON.stringify(mark ? { ...rest, [cmid]: mark } : rest));
  } catch {
    // no room: it goes on, only without this safety net
  }
}

/** `onEnd` hears about every end, also the ones nobody is looking at. */
export function useHandIn(pulse: Pulse, onEnd: (a: Assignment, end: End) => void) {
  const [waiting, setWaiting] = useState<Waiting>({});
  /** Files being copied to this device. */
  const [adding, setAdding] = useState<{ cmid: number; name: string; part: number }[]>([]);
  const [job, setJob] = useState<Job | null>(null);
  const [ends, setEnds] = useState<Record<number, End>>({});
  /** Assignments with something sent that Moodle hasn't confirmed or denied. */
  const [doubts, setDoubts] = useState<number[]>([]);
  const busy = useRef<number | null>(null);
  const stopped = useRef(false);
  const told = useRef(onEnd);
  told.current = onEnd;

  const { takeAssignment, refreshAssignment, sync, connected, ready } = pulse;
  const { assignments } = pulse.data;

  const list = useCallback(() => outbox.list().then(setWaiting, () => {}), []);
  useEffect(() => {
    list();
    setDoubts(Object.keys(readMarks()).map(Number));
  }, [list]);

  const dismiss = useCallback((cmid: number) => setEnds(({ [cmid]: _was, ...rest }) => rest), []);
  const mark = useCallback((cmid: number, m: Mark | null) => {
    writeMark(cmid, m);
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

  /** Copies the files here, or says why not. */
  const choose = useCallback(
    async (a: Assignment, files: File[]): Promise<(Problem | Error)[]> => {
      const { max, bytes, types } = a.rules.files!;
      const out: (Problem | Error)[] = [];
      const names = namesFor(files);
      const good = files.map((file, i) => ({ file, name: names[i] })).filter(({ file, name }) => {
        const kind = !file.size ? "blank" : bytes != null && file.size > bytes ? "big" : accepts(types, name) === false ? "type" : null;
        if (kind) out.push({ kind, name: file.name });
        return !kind;
      });
      dismiss(a.cmid);
      // With room for only one, the last one chosen counts.
      const take = max === 1 ? good.slice(-1) : good;
      for (const { file, name } of take) {
        const tell = (part: number) => setAdding((l) => [...l.filter((x) => x.cmid !== a.cmid || x.name !== name), { cmid: a.cmid, name, part }]);
        tell(0);
        try {
          const done = await outbox.add(a.cmid, file, name, tell);
          if (max === 1) for (const old of (await outbox.list())[a.cmid] ?? []) if (old.name !== done.name) await outbox.remove(a.cmid, old.name);
        } catch (e) {
          // A folder looks like a file until someone tries to read it.
          out.push(e instanceof DOMException ? { kind: "blank", name: file.name } : (e as Error));
        } finally {
          setAdding((l) => l.filter((x) => x.cmid !== a.cmid || x.name !== name));
        }
      }
      await list();
      return out;
    },
    [dismiss, list],
  );
  const drop = useCallback((cmid: number, name?: string) => (dismiss(cmid), (name == null ? outbox.clear(cmid) : outbox.remove(cmid, name)).then(list, list)), [dismiss, list]);

  const send = useCallback(
    async (a: Assignment, plan: Plan) => {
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
        now = DEMO
          ? await demoHandIn(a, plan, step, () => stopped.current)
          : await handIn(a, plan, { read: (fn, params) => runner(readMoodle)(fn, params), write: submitMoodle, upload: outbox.upload(a.cmid), stopped: () => stopped.current, mark: (m) => mark(a.cmid, (made = m)) }, step);
      } catch (e) {
        error = e as Error;
        if (e instanceof HandInError) now = e.now;
      }
      const sent = made as Mark | null;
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
    [dismiss, mark, settle, takeAssignment, refreshAssignment, sync],
  );
  const stop = useCallback(() => {
    stopped.current = true;
    setJob((j) => j && { ...j, stopping: true });
    outbox.stop();
  }, []);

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
    setDoubts([]);
    setEnds({});
    return outbox.clear().then(list, list);
  }, [list]);

  return useMemo(() => ({ waiting, adding, job, ends, doubts, choose, drop, send, stop, dismiss, open, forget }), [waiting, adding, job, ends, doubts, choose, drop, send, stop, dismiss, open, forget]);
}
export type HandIns = ReturnType<typeof useHandIn>;
