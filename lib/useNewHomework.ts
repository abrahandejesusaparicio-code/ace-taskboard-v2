"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { disk } from "./disk";
import { notify } from "./notify";
import { DEMO } from "./pulse/demoFlag.ts";
import { AUTO_SOURCES, type Task } from "./types";

const STORAGE_KEY = "ace-seen-tasks";

export interface NewHomework {
  /** Tasks the email organizer added that this device hasn't acknowledged yet. */
  unseen: Task[];
  /** True when they were already there when the app opened ("while you were away"). */
  whileAway: boolean;
  /** Mark these as seen (all of them when omitted). */
  acknowledge: (ids?: string[]) => void;
}

function readSeen(): Set<string> | null {
  try {
    const raw = disk.getItem(STORAGE_KEY);
    return raw ? new Set(JSON.parse(raw) as string[]) : null;
  } catch {
    return null;
  }
}

function writeSeen(ids: Set<string>) {
  try {
    disk.setItem(STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    /* storage unavailable (private mode): the note just shows again next time */
  }
}

const isAnnounceable = (t: Task) =>
  !t.completed && !t.id.startsWith("tmp-") && !!t.source && AUTO_SOURCES.includes(t.source);

/**
 * Watches the task list for homework the organizer added on its own (Moodle,
 * email, ChatGPT). Remembers per device which ones were already shown, so the
 * note appears once, both live (Realtime) and for whatever arrived while the
 * app was closed. The first time the board is read, everything counts as seen.
 */
export function useNewHomework({ tasks, loading, error }: { tasks: Task[]; loading: boolean; error: string | null }, t: (es: string, en: string) => string): NewHomework {
  const seen = useRef<Set<string> | null>(null);
  const [unseen, setUnseen] = useState<Task[]>([]);
  const [whileAway, setWhileAway] = useState(false);
  const firstPass = useRef(true);

  useEffect(() => {
    if (loading || DEMO) return;
    if (seen.current === null) {
      const stored = readSeen();
      if (!stored) {
        if (error) return; // nothing was read: taking the board as empty would make every task new later
        seen.current = new Set(tasks.map((t) => t.id));
        writeSeen(seen.current);
      } else seen.current = stored;
    }
    const fresh = tasks.filter((t) => isAnnounceable(t) && !seen.current!.has(t.id));
    if (firstPass.current) {
      firstPass.current = false;
      setWhileAway(fresh.length > 0);
    } else if (fresh.length > unseen.length) setWhileAway(false);
    setUnseen(fresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, loading, error]);

  // A system notification too, when the tab is in the background.
  const announced = useRef(new Set<string>());
  useEffect(() => {
    const brandNew = unseen.filter((t) => !announced.current.has(t.id));
    brandNew.forEach((t) => announced.current.add(t.id));
    if (!brandNew.length || whileAway || !document.hidden) return;
    notify(t("Tarea nueva", "New homework"), brandNew.length === 1 ? brandNew[0].title : t(`${brandNew.length} tareas nuevas`, `${brandNew.length} new assignments`), "homework");
  }, [unseen, whileAway, t]);

  const acknowledge = useCallback((ids?: string[]) => {
    if (!seen.current) return;
    setUnseen((prev) => {
      const done = ids ?? prev.map((t) => t.id);
      done.forEach((id) => seen.current!.add(id));
      writeSeen(seen.current!);
      return prev.filter((t) => !done.includes(t.id));
    });
  }, []);

  return { unseen, whileAway, acknowledge };
}
