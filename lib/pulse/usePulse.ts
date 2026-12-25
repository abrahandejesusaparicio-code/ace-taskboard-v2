"use client";

// The device's private academic data, and the one sync that feeds it and the board.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { storeFor } from "../ace-ops/supabaseStore.ts";
import { disk } from "../disk.ts";
import type { Change } from "../grades/history.ts";
import type { Scenario } from "../grades/simulate.ts";
import type { CourseOverrides, GradePolicy } from "../grades/types.ts";
import { readAssignment, type Assignment } from "../moodle/assignments.ts";
import { forgetFiles } from "../moodle/openFile.ts";
import { isAuthError, runner } from "../moodle/run.ts";
import { answerMoodle, connectedJustNow, connectMoodle, MOODLE_ACCESS, moodleConnected, readMoodle } from "../moodle/transport.ts";
import { invoke } from "../native";
import { DATA_MODE, supabase } from "../supabaseClient";
import { submitSurvey, type Survey } from "../surveys/feedback.ts";
import { demoData, demoRun } from "./demo.ts";
import { DEMO } from "./demoFlag.ts";
import { sessionOf } from "./session.ts";
import { asideKeys, BOARD, emptyData, loadData, makeBackup, mergeBackup, type PulseData, saveData } from "./storage.ts";
import { applyAssignment, applySync, autoSyncDue, runSync } from "./sync.ts";

const SPACE = DEMO ? "pulse.demo" : "pulse.v1";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface SyncOptions {
  /** Re-read finished terms too. */
  full?: boolean;
}

export function usePulse({ onNews }: { onNews: (news: Change[], data: PulseData) => void }) {
  const [data, setData] = useState<PulseData>(emptyData);
  const [ready, setReady] = useState(false);
  /** false = the device refused to save: changes last until the app closes. */
  const [saved, setSaved] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  /** null = still checking. */
  const [connected, setConnected] = useState<boolean | null>(DEMO ? true : MOODLE_ACCESS === "none" ? false : null);

  const current = useRef(data);
  const stored = useRef<PulseData | null>(null);
  const failures = useRef(0);
  const running = useRef<Promise<void> | null>(null);
  const newsRef = useRef(onNews);
  newsRef.current = onNews;

  const update = useCallback((change: (d: PulseData) => PulseData) => {
    current.current = change(current.current);
    setData(current.current);
    const ok = saveData(SPACE, disk, current.current, stored.current);
    if (ok) stored.current = current.current;
    setSaved(ok);
  }, []);

  /** Moodle just said yes: nothing is expired any more, even before the read ends. */
  const welcome = useCallback(() => {
    failures.current = 0;
    update((d) => ({ ...d, sync: { ...d.sync, grades: { ...d.sync.grades, auth: false }, tasks: { ...d.sync.tasks, auth: false }, surveys: { ...d.sync.surveys, auth: false } } }));
  }, [update]);

  useEffect(() => {
    const load = () => {
      let next = loadData(SPACE, disk);
      if (DEMO && !Object.keys(next.books).length) saveData(SPACE, disk, (next = demoData()), null);
      current.current = stored.current = next;
      setData(next);
      setReady(true);
    };
    load();
    if (connectedJustNow()) welcome();
    // Another window of the app saved something: take it, so neither overwrites the other.
    const other = (e: StorageEvent) => e.key?.startsWith(`${SPACE}.`) && load();
    window.addEventListener("storage", other);
    if (!DEMO && MOODLE_ACCESS !== "none") moodleConnected().then(setConnected);
    return () => window.removeEventListener("storage", other);
  }, [welcome]);

  const sync = useCallback(
    (options: SyncOptions = {}): Promise<void> =>
      (running.current ??= (async () => {
        setSyncing(true);
        setProgress(null);
        try {
          const run = DEMO
            ? await wait(900).then(() => demoRun(current.current))
            : await runSync({ send: readMoodle, store: storeFor(supabase, "app"), data: current.current, full: options.full, onProgress: (done, total) => setProgress({ done, total }) });
          let news: Change[] = [];
          update((d) => {
            const r = applySync(d, run);
            news = r.news;
            return r.data;
          });
          failures.current = run.grades.ok || run.tasks?.ok ? 0 : failures.current + 1;
          if (!run.grades.ok && run.grades.auth) setConnected(false);
          if (news.length) newsRef.current(news, current.current);
        } finally {
          running.current = null;
          setSyncing(false);
          setProgress(null);
        }
      })()),
    [update],
  );

  /** An assignment just read. */
  const takeAssignment = useCallback((fresh: Assignment) => update((d) => applyAssignment(d, fresh, Date.now())), [update]);

  /** Asks Moodle about one assignment again. It fails out loud, and then the last copy stays. */
  const reading = useRef(new Map<number, Promise<void>>());
  const refreshAssignment = useCallback(
    (cmid: number): Promise<void> => {
      const was = current.current.assignments[cmid];
      const on = reading.current.get(cmid);
      if (on || !was) return on ?? Promise.resolve();
      const ask = async () => {
        const at = Date.now();
        try {
          const fresh = DEMO ? (await wait(450), { ...was, readAt: at, submission: was.submission && { ...was.submission, readAt: at } }) : await readAssignment(runner(readMoodle), was, at);
          takeAssignment(fresh);
          // Handed in somewhere else, GFROG Scan or Moodle's page: the board has to know too.
          if (fresh.submission?.status === "submitted" && was.submission?.status !== "submitted") sync();
        } catch (e) {
          if (isAuthError(e)) {
            update((d) => ({ ...d, sync: { ...d.sync, grades: { ...d.sync.grades, auth: true } } }));
            setConnected(false);
          }
          throw e;
        }
      };
      const run = ask().finally(() => reading.current.delete(cmid));
      reading.current.set(cmid, run);
      return run;
    },
    [update, takeAssignment, sync],
  );

  // By itself: always in the native app; in development only after a first sync by hand.
  const auto = ready && !DEMO && connected === true && (MOODLE_ACCESS === "app" || data.sync.grades.at != null);
  useEffect(() => {
    if (!auto) return;
    const check = () => {
      const { grades } = current.current.sync;
      if (document.visibilityState === "visible" && navigator.onLine && autoSyncDue({ tried: grades.tried, failures: failures.current, auth: grades.auth, now: Date.now() })) sync();
    };
    check();
    const timer = setInterval(check, 60_000);
    const events = ["focus", "online"] as const;
    for (const e of events) window.addEventListener(e, check);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      for (const e of events) window.removeEventListener(e, check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [auto, sync]);

  const actions = useMemo(
    () => ({
      setOverrides: (courseId: number, change: (o: CourseOverrides) => CourseOverrides) =>
        update((d) => ({ ...d, overrides: { ...d.overrides, [courseId]: { ...change(d.overrides[courseId] ?? {}), updatedAt: Date.now() } } })),
      clearOverrides: (courseId: number) =>
        update((d) => {
          const { [courseId]: _was, ...overrides } = d.overrides;
          return { ...d, overrides };
        }),
      setPolicy: (patch: Partial<GradePolicy>) => update((d) => ({ ...d, policy: { ...d.policy, ...patch } })),
      setEffort: (itemId: string, hours: number | null) =>
        update((d) => {
          const { [itemId]: _was, ...rest } = d.effort;
          return { ...d, effort: hours == null ? rest : { ...rest, [itemId]: hours } };
        }),
      saveScenario: (s: Scenario) => update((d) => ({ ...d, scenarios: [s, ...d.scenarios.filter((x) => x.id !== s.id)] })),
      removeScenario: (id: string) => update((d) => ({ ...d, scenarios: d.scenarios.filter((x) => x.id !== id) })),
      /** `also`: the date of the newest thing shown along with these, from somewhere else. */
      markRead: (also = 0) => update((d) => (also > d.readUntil || d.changes.some((c) => c.at > d.readUntil) ? { ...d, readUntil: Date.now() } : d)),
      /** Sends one rating for every question. Only ever called by a click on that rating. */
      answerSurvey: async (survey: Survey, rating: number) => {
        if (DEMO) await wait(500);
        else await submitSurvey(answerMoodle, survey, rating);
        update((d) => ({ ...d, surveys: d.surveys.filter((s) => s.id !== survey.id) }));
      },
      backup: () => JSON.stringify(makeBackup(current.current, disk), null, 1),
      restore: (text: string) => {
        const { data: merged, extras } = mergeBackup(current.current, text);
        update(() => merged);
        const board = DATA_MODE === "device" && extras[BOARD] != null && disk.getItem(BOARD) == null;
        for (const [k, v] of Object.entries(extras)) if (disk.getItem(k) == null) disk.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
        if (board) window.location.reload(); // it is read once, on opening
      },
      /** Drops every grade, plan and scenario kept on this device. Moodle and the board are untouched. */
      forget: () => {
        failures.current = 0;
        for (const k of asideKeys(SPACE, disk.keys())) disk.removeItem(k);
        forgetFiles();
        update(emptyData);
      },
      login: async (username: string, password: string) => {
        await connectMoodle(username, password);
        welcome();
        setConnected(true);
        sync();
      },
      logout: async () => {
        await invoke("moodle_logout");
        setConnected(await moodleConnected());
      },
    }),
    [update, sync, welcome],
  );

  const access = DEMO ? ("demo" as const) : MOODLE_ACCESS;
  return { data, ready, saved, syncing, progress, connected, access, session: sessionOf({ access, connected, grades: data.sync.grades }), sync, refreshAssignment, takeAssignment, ...actions };
}

export type Pulse = ReturnType<typeof usePulse>;
