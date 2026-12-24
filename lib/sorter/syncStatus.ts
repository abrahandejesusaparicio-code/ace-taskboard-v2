// The last Moodle sync, for the board's "Sync Status" card: one row, id "moodle".
import type { Store } from "../ace-ops/store.ts";

export interface SyncStatus {
  id: string;
  last_run_at: string;
  ok: boolean;
  summary: string;
}

export async function recordSync(store: Store, ok: boolean, summary: string) {
  const row = { last_run_at: new Date().toISOString(), ok, summary: summary.slice(0, 300) };
  try {
    const existing = (await store.all("sync_status")).some((r) => r.id === "moodle");
    if (existing) await store.update("sync_status", [{ col: "id", eq: "moodle" }], row);
    else await store.insert("sync_status", [{ id: "moodle", ...row }]);
  } catch {
    // table not migrated yet (production): the sync itself still counts
  }
}

/** Minutes since the last run, or null if it never ran. */
export async function lastRunAgo(store: Store) {
  try {
    const r = (await store.all("sync_status")).find((x) => x.id === "moodle");
    return r ? (Date.now() - Date.parse(String(r.last_run_at))) / 60_000 : null;
  } catch {
    return null;
  }
}
