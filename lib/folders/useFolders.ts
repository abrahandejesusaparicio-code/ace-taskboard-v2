"use client";

// The folders, for the whole app: what there is, what is being prepared and what the student
// decided. It prepares by itself: when the app starts, after each reading and when the
// student comes back to it.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Lang } from "../grades/describe.ts";
import { disk, HAS_FOLDERS } from "./disk.ts";
import { DEFAULTS, inOrder, isWanted, type Job } from "./plan.ts";
import { prepareAll, type Extra, type Step } from "./prepare.ts";
import { termKey, type Folder, type Look, type Options } from "./types.ts";

/** An assignment of the term that is on. */
export interface TermJob extends Job {
  /** It already has a grade. */
  graded: boolean;
}

export interface Folders {
  /** This device keeps folders. */
  on: boolean;
  /** The term they are for, as the disk calls it. */
  term: string;
  /** null until the disk answers. */
  look: Look | null;
  options: Options;
  /** Every assignment of the term. */
  jobs: TermJob[];
  /** What is being done now. */
  step: Step | null;
  /** What stopped all of them. */
  error: Error | null;
  /** What is wrong with one, by the assignment's number. */
  wrong: Record<number, Error>;
  /** A folder was just chosen and the student is looking at what will happen with it. */
  choosing: Look | null;
  /** Asks for the term's folder. */
  choose: () => Promise<void>;
  /** The same questions again, about the folder there is. */
  review: () => void;
  /** Goes ahead with it. */
  accept: (options: Partial<Options>) => Promise<void>;
  cancel: () => void;
  change: (options: Partial<Options>) => Promise<void>;
  /** Prepares one now, or tries again. */
  make: (cmid: number, extra?: Extra) => Promise<void>;
  /** One folder as it is now, with the student's files. */
  read: (cmid: number) => Promise<Folder>;
  show: (cmid: number | null, path?: string | null) => Promise<void>;
  of: (cmid: number) => Folder | null;
}

/** Coming back to the app looks again at the disk, but not every time. */
const REST = 5 * 60_000;

export function useFolders({ ready, term, jobs, lang }: { ready: boolean; term: string | null; jobs: TermJob[]; lang: Lang }): Folders {
  const key = termKey(term);
  const [look, setLook] = useState<Look | null>(null);
  const [step, setStep] = useState<Step | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [wrong, setWrong] = useState<Record<number, Error>>({});
  const [choosing, setChoosing] = useState<{ look: Look; picked: boolean } | null>(null);
  const latest = useRef({ key, jobs, lang });
  latest.current = { key, jobs, lang };

  const busy = useRef(false);
  /** Something changed since the last time everything was looked at. */
  const again = useRef(false);
  /** What the student asked for goes before the rest. */
  const asked = useRef(new Map<number, { extra: Extra; done: () => void }>());
  const last = useRef(0);

  // One change at a time, each over what the one before left.
  const changing = useRef<Promise<unknown>>(Promise.resolve());
  const set = useCallback((patch: (o: Options) => Partial<Options>, picked = false): Promise<Look> => {
    const next = changing.current.then(async () => {
      const { key, jobs, lang } = latest.current;
      const was = { ...DEFAULTS, ...(picked ? null : (await disk.look(key)).options) };
      // The organizer has no other way to know them.
      const names = { ...was.names, ...Object.fromEntries(jobs.map((j) => [j.a.courseId, j.course])) };
      const now = await disk.set(key, { ...was, ...patch(was), names, lang }, picked);
      setLook(now);
      return now;
    });
    changing.current = next.catch(() => {});
    return next;
  }, []);

  const go = useCallback(async () => {
    again.current = true;
    if (busy.current || !HAS_FOLDERS) return;
    busy.current = true;
    try {
      while (again.current || asked.current.size) {
        again.current = false;
        last.current = Date.now();
        const { key, jobs, lang } = latest.current;
        await changing.current;
        let now = await disk.look(key);
        const known = now.options;
        if (now.ready && known && (known.lang !== lang || jobs.some((j) => known.names[j.a.courseId] !== j.course))) now = await set(() => ({}));
        if (latest.current.key !== key) {
          again.current = true;
          continue;
        }
        setLook(now);
        const first = [...asked.current];
        asked.current.clear();
        if (!now.ready || !now.options) {
          for (const [, { done }] of first) done();
          setError(null);
          continue;
        }
        const options = { ...DEFAULTS, ...now.options };
        const seen = (folder: Folder) => setLook((l) => (l && same(l.folders.find((f) => f.cmid === folder.cmid), folder) ? l : l && { ...l, folders: [...l.folders.filter((f) => f.cmid !== folder.cmid), folder] }));
        const run = { disk, term: key, options, converter: now.converter != null, told: setStep, seen };
        const forget = (cmid: number) => setWrong(({ [cmid]: _was, ...rest }) => rest);
        for (const [cmid, { extra, done }] of first) {
          const job = jobs.find((j) => j.a.cmid === cmid);
          if (job) {
            forget(cmid);
            const { error, wrong } = await prepareAll(run, [job], undefined, extra);
            setWrong((w) => ({ ...w, ...wrong }));
            setError(quiet(error));
          }
          done();
        }
        if (options.paused) {
          setError(null);
          continue;
        }
        const has = new Set(now.folders.map((f) => f.cmid));
        const list = inOrder(jobs.filter((j) => isWanted(j.a, options, has.has(j.a.cmid), Date.now(), j.graded)), Date.now());
        const end = await prepareAll({ ...run, goes: () => !again.current && !asked.current.size }, list);
        setError(quiet(end.error));
        setWrong(end.wrong);
      }
    } catch (e) {
      setError(quiet(e as Error));
    } finally {
      busy.current = false;
      setStep(null);
      for (const [, { done }] of asked.current) done();
      asked.current.clear();
    }
  }, [set]);

  // Several things change together when a reading ends.
  useEffect(() => {
    if (!ready || !HAS_FOLDERS) return;
    const timer = setTimeout(go, 800);
    return () => clearTimeout(timer);
  }, [ready, key, jobs, lang, go]);

  // The disk was plugged in, LibreOffice was installed, or it was simply a while ago.
  const waits = look?.root != null && (!look.ready || look.install != null);
  useEffect(() => {
    if (!ready || !HAS_FOLDERS) return;
    const back = () => document.visibilityState === "visible" && (waits || Date.now() - last.current > REST) && void go();
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    return () => (window.removeEventListener("focus", back), document.removeEventListener("visibilitychange", back));
  }, [ready, waits, go]);

  const actions = useMemo(
    () => ({
      async choose() {
        const picked = await disk.pick(latest.current.key);
        if (picked) setChoosing({ look: picked, picked: true });
      },
      cancel: () => setChoosing(null),
      async change(patch: Partial<Options>) {
        await set(() => patch);
        if (patch.paused) disk.stop();
        void go();
      },
      make: (cmid: number, extra: Extra = { again: true }) =>
        new Promise<void>((done) => {
          asked.current.get(cmid)?.done();
          asked.current.set(cmid, { extra, done });
          void go();
        }),
      read: (cmid: number) => disk.folder(latest.current.key, cmid),
      show: (cmid: number | null, path: string | null = null) => disk.show(latest.current.key, cmid, path),
    }),
    [set, go],
  );
  const accept = useCallback(
    async (patch: Partial<Options>) => {
      await set(() => ({ ...patch, paused: false }), choosing?.picked);
      setChoosing(null);
      void go();
    },
    [set, go, choosing],
  );
  const review = useCallback(() => look && setChoosing({ look, picked: false }), [look]);
  const byId = useMemo(() => new Map(look?.folders.map((f) => [f.cmid, f])), [look]);
  const of = useCallback((cmid: number) => byId.get(cmid) ?? null, [byId]);
  const options = useMemo(() => ({ ...DEFAULTS, ...look?.options }), [look]);
  return { on: HAS_FOLDERS, term: key, look, options, jobs, step, error, wrong, choosing: choosing?.look ?? null, accept, review, of, ...actions };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Stopping it was the student's own doing. */
const quiet = (e: Error | null) => (e && /^Se detuvo/.test(e.message) ? null : e);

export interface Standing {
  folders: number;
  /** Files that aren't there yet, by what is left to do. */
  fetch: number;
  convert: number;
  /** With a problem that only the student can solve. */
  wrong: number;
}

/** How all of them are, in numbers. */
export function standing({ look, wrong }: Pick<Folders, "look" | "wrong">): Standing {
  const out: Standing = { folders: 0, fetch: 0, convert: 0, wrong: Object.keys(wrong).length };
  for (const f of look?.folders ?? []) {
    if (!f.here) {
      out.wrong++;
      continue;
    }
    out.folders++;
    for (const x of f.files) {
      if (x.gone) continue;
      if (x.step === "fetch" || x.step === "convert") {
        if (x.error && x.next == null) out.wrong++;
        else out[x.step]++;
      }
    }
  }
  return out;
}
