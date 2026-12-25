"use client";

import { useCallback, useEffect, useState } from "react";
import { syncOnServer } from "./api";
import { follow } from "./live";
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

  useEffect(() => follow("sync-status-realtime", ["sync_status"], load, undefined, () => false), [load]);

  const request = useCallback(async () => {
    setBusy(true);
    setProblem(null);
    try {
      const res = await syncOnServer();
      const body = (await res.json().catch(() => null)) as { summary?: string } | null;
      // Without Moodle on the server, or for someone else's: there is nothing to ask it for.
      if (!res.ok) setProblem([401, 403, 501].includes(res.status) ? "off" : (body?.summary ?? `HTTP ${res.status}`));
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
      load();
    }
  }, [load]);

  return { last, busy, problem, request };
}
