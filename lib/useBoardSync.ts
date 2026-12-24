"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabaseClient";

export interface BoardSync {
  at: number;
  ok: boolean;
  summary: string;
}

/**
 * The last time Moodle's tasks reached the board, whoever brought them: this app, another
 * device or the organizer on the computer. The website can also ask its server for one.
 */
export function useBoardSync() {
  const [last, setLast] = useState<BoardSync | null>(null);
  const [busy, setBusy] = useState(false);
  /** "off" = this server has no access to Moodle. Anything else is what went wrong. */
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from("sync_status").select("id, last_run_at, ok, summary").eq("id", "moodle");
    const row = (data as { last_run_at: string; ok: boolean; summary: string }[] | null)?.[0];
    if (row) setLast({ at: Date.parse(row.last_run_at), ok: row.ok, summary: row.summary });
  }, []);

  useEffect(() => {
    load();
    const channel = supabase.channel("sync-status-realtime").on("postgres_changes", { event: "*", schema: "public", table: "sync_status" }, () => load()).subscribe();
    window.addEventListener("online", load);
    return () => {
      supabase.removeChannel(channel);
      window.removeEventListener("online", load);
    };
  }, [load]);

  const request = useCallback(async () => {
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch("/api/moodle/sync", { method: "POST" });
      const body = (await res.json().catch(() => null)) as { summary?: string } | null;
      if (!res.ok) setProblem(res.status === 501 ? "off" : (body?.summary ?? `HTTP ${res.status}`));
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
      load();
    }
  }, [load]);

  return { last, busy, problem, request };
}
