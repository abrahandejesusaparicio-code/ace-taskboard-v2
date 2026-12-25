import { createOps } from "@/lib/ace-ops/ops.ts";
import { fileStore } from "@/lib/ace-ops/fileStore.ts";
import { personStore } from "@/lib/ace-ops/supabaseStore.ts";
import type { Store } from "@/lib/ace-ops/store.ts";
import { onlyOwner } from "@/lib/server/owner.ts";
import { moodleSource, moodleToken } from "@/lib/sorter/moodleApi.ts";
import { syncMoodle } from "@/lib/sorter/moodleSync.ts";
import { summary } from "@/lib/sorter/plan.ts";
import { lastRunAgo, recordSync } from "@/lib/sorter/syncStatus.ts";

// "Sincronizar Moodle" on the board. Local mode writes .ace-local/db.json with the token
// Burden Over saved; production needs MOODLE_TOKEN on Vercel, and works as the person who asks.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const local = () => process.env.NEXT_PUBLIC_ACE_DATA === "local" && process.env.NODE_ENV !== "production";

export async function POST(request: Request) {
  const refused = await onlyOwner(request);
  if (refused) return refused;
  let store: Store;
  let token: string;
  try {
    store = local() ? fileStore : personStore(request.headers.get("authorization")!);
    token = moodleToken();
  } catch (e) {
    return Response.json({ ok: false, summary: `Sincronización no configurada: ${(e as Error).message}` }, { status: 501 });
  }
  const ago = await lastRunAgo(store);
  if (ago != null && ago < 1) return Response.json({ ok: true, summary: "Ya se sincronizó hace un momento." });
  try {
    const log = await syncMoodle(createOps(store), moodleSource(token));
    const s = summary(log.map((l) => ({ ...l, email: undefined as never, event: "due" as const })));
    await recordSync(store, true, s);
    return Response.json({ ok: true, summary: s, log });
  } catch (e) {
    const msg = (e as Error).message;
    await recordSync(store, false, msg);
    return Response.json({ ok: false, summary: msg }, { status: 502 });
  }
}
