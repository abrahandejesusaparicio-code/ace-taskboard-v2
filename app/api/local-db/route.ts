import { fileStore, resetLocalData, versions } from "@/lib/ace-ops/fileStore.ts";
import type { Fields, Filter } from "@/lib/ace-ops/store.ts";

// Local data mode (NEXT_PUBLIC_ACE_DATA=local): the browser's stand-in for
// Supabase reads and writes .ace-local/db.json through here, the same file the
// sorter and the MCP server use. Development only; production never has it.
export const dynamic = "force-dynamic";

const enabled = () => process.env.NODE_ENV !== "production";
const notFound = () => new Response("Not found", { status: 404 });

/** Per-table versions, polled by the browser as a stand-in for Realtime. */
export async function GET() {
  if (!enabled()) return notFound();
  return Response.json({ versions: versions() });
}

interface Body {
  op: "select" | "insert" | "update" | "delete" | "reset";
  table: string;
  rows?: Fields[];
  patch?: Fields;
  filters?: Filter[];
}

export async function POST(req: Request) {
  if (!enabled()) return notFound();
  try {
    const b = (await req.json()) as Body;
    const filters = b.filters ?? [];
    let data: unknown = null;
    if (b.op === "reset") resetLocalData();
    else if (!/^[a-z_]+$/.test(b.table)) throw new Error("tabla inválida");
    else if (b.op === "select") {
      const rows = await fileStore.all(b.table);
      data = rows.filter((r) => filters.every((f) => ("eq" in f ? r[f.col] === f.eq : r[f.col] != null)));
    } else if (b.op === "insert") data = await fileStore.insert(b.table, b.rows ?? []);
    else if (b.op === "update") data = await fileStore.update(b.table, filters, b.patch ?? {});
    else if (b.op === "delete") data = await fileStore.remove(b.table, filters);
    return Response.json({ data, error: null });
  } catch (e) {
    return Response.json({ data: null, error: { message: e instanceof Error ? e.message : String(e) } });
  }
}
