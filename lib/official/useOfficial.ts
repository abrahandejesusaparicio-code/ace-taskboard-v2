"use client";

// The published timetable on this device: whether it can be read, when it was looked at, and telling
// what changed. What it says lives on the board (lib/useSchedule.ts), shared with the other devices.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import source from "@official";
import { disk } from "../disk.ts";
import type { Gradebook } from "../grades/types.ts";
import { DEMO } from "../pulse/demoFlag.ts";
import type { useSchedule } from "../useSchedule";
import { dueToLook, NO_LOOKS, type Looks } from "./often.ts";
import { SourceError, type SourceState } from "./source.ts";
import { relink } from "./timetable.ts";
import type { ClassChange } from "./types.ts";

const KEY = "pulse.v1.official";
const DAY = 86_400_000;
const UNSAVED = "Tu horario se leyó, pero no se pudo guardar en tu tablero. Se intenta otra vez en unos minutos.";
const OFF: SourceState = { on: false, ended: false, keeps: false };

function kept(): Looks {
  if (DEMO) return NO_LOOKS;
  try {
    return { ...NO_LOOKS, ...(JSON.parse(disk.getItem(KEY) ?? "null") as Partial<Looks> | null) };
  } catch {
    return NO_LOOKS;
  }
}

/** `onNews`: changes this device hadn't told yet, whichever device found them. */
export function useOfficial({ schedule, books, ready, onNews, onEnded }: { schedule: ReturnType<typeof useSchedule>; books: Record<string, Gradebook>; ready: boolean; onNews: (news: ClassChange[]) => void; onEnded: () => void }) {
  const from = DEMO ? null : source;
  const [state, setState] = useState<SourceState | null>(from ? null : OFF);
  const [looks, setLooks] = useState<Looks>(kept);
  const [looking, setLooking] = useState(false);
  const { record, applyOfficial, changeRecord, loading } = schedule;

  const latest = useRef(looks);
  const keep = useCallback((patch: Partial<Looks>) => {
    latest.current = { ...latest.current, ...patch };
    setLooks(latest.current);
    try {
      if (!DEMO) disk.setItem(KEY, JSON.stringify(latest.current));
    } catch {
      // no room: it lasts until the app closes
    }
  }, []);

  const told = useRef({ onNews, onEnded, books });
  told.current = { onNews, onEnded, books };

  const refresh = useCallback(async () => {
    const now = from ? await from.state().catch(() => OFF) : OFF;
    setState(now);
    return now;
  }, [from]);
  useEffect(() => void refresh(), [refresh]);

  const running = useRef<Promise<void> | null>(null);
  const look = useCallback(
    (): Promise<void> =>
      (running.current ??= (async () => {
        if (!from) return;
        setLooking(true);
        const tried = Date.now();
        try {
          const reading = await from.read();
          const news = await applyOfficial(reading, Object.values(told.current.books));
          // An answer with no classes is an answer: it worked, and what was there stays.
          keep({ tried, at: news ? tried : latest.current.at, failures: 0, trouble: news ? null : { kind: "empty", message: "" } });
        } catch (e) {
          const kind = e instanceof SourceError ? e.kind : "board";
          if (kind === "board") console.warn("The timetable couldn't be saved:", e);
          keep({ tried, failures: latest.current.failures + 1, trouble: { kind, message: kind === "board" ? UNSAVED : String((e as Error).message ?? e) } });
          if (kind === "ended") {
            await refresh();
            told.current.onEnded();
          }
        } finally {
          running.current = null;
          setLooking(false);
        }
      })()),
    [from, applyOfficial, keep, refresh],
  );

  // By itself, while the app is in sight and there is a connection.
  const on = state?.on === true && ready;
  const { every } = looks;
  useEffect(() => {
    if (!on) return;
    const check = () => {
      if (document.visibilityState === "visible" && navigator.onLine && dueToLook(latest.current, Date.now())) void look();
    };
    check();
    const timer = setInterval(check, 60_000);
    const events = ["focus", "online"] as const;
    for (const e of events) window.addEventListener(e, check);
    return () => {
      clearInterval(timer);
      for (const e of events) window.removeEventListener(e, check);
    };
  }, [on, every, look]);

  // What looks on its own with the app closed goes by the same choices.
  const { tell } = looks;
  useEffect(() => {
    if (on) from?.watch?.(every, tell);
  }, [on, from, every, tell]);

  // Moodle's courses changed: their dates decide when the classes are held. Only then, and not when the
  // board does, or two devices that know different courses would answer each other for ever.
  const dates = useMemo(() => JSON.stringify(Object.values(books).map((b) => [b.courseId, b.code, b.name, b.term, b.startsAt, b.endsAt])), [books]);
  const settled = !!record && !loading;
  useEffect(() => {
    if (!ready || !settled || DEMO || dates === "[]") return;
    void changeRecord((r) => relink(r, Object.values(told.current.books), Date.now()));
  }, [ready, settled, dates, changeRecord]);

  // Each change is told once on each device. An old one, on a device that starts today, isn't news.
  useEffect(() => {
    if (!record || DEMO) return;
    const unseen = record.changes.filter((c) => !latest.current.told.includes(c.id));
    if (!unseen.length) return;
    keep({ told: record.changes.map((c) => c.id) });
    const news = unseen.filter((c) => Date.now() - c.at < DAY);
    if (news.length && latest.current.tell) told.current.onNews(news);
  }, [record, keep]);

  /** It was just signed in: whatever failed before doesn't count. */
  const connected = useCallback(async () => {
    keep({ failures: 0, trouble: null });
    await refresh();
    void look();
  }, [keep, refresh, look]);
  const leave = useCallback(async () => {
    await from?.leave();
    from?.watch?.(0, false);
    keep({ failures: 0, trouble: null });
    await refresh();
  }, [from, keep, refresh]);

  return { source: from, state, looks, looking, look, connected, leave, setEvery: (every: number) => keep({ every }), setTell: (tell: boolean) => keep({ tell }) };
}

export type Official = ReturnType<typeof useOfficial>;
