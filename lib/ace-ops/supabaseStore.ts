// The live database, server side only. Uses the service-role key, which must
// never reach a browser or a connector: it lives in the scripts' environment
// (~/.config/ace-sorter/env) or in Vercel's server-only variables.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Fields, Filter, Row, Store } from "./store.ts";

export function supabaseStore(): Store {
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Faltan SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (solo del lado del servidor).");
  return storeFor(createClient(url, key, { auth: { persistSession: false } }), "Supabase (producción)");
}

/** A Store over any Supabase client (the native app uses the board's own client). */
export function storeFor(db: SupabaseClient, label: string): Store {
  const apply = <Q extends { eq: (c: string, v: unknown) => Q; not: (c: string, o: string, v: unknown) => Q }>(q: Q, filters: Filter[]) =>
    filters.reduce((acc, f) => ("eq" in f ? acc.eq(f.col, f.eq) : acc.not(f.col, "is", null)), q);

  const check = <T>({ data, error }: { data: T | null; error: { message: string } | null }) => {
    if (error) throw new Error(error.message);
    return (data ?? []) as T;
  };

  return {
    label,
    async all(table) {
      return check<Row[]>(await db.from(table).select("*"));
    },
    async insert(table, rows: Fields[]) {
      return check<Row[]>(await db.from(table).insert(rows).select("*"));
    },
    async update(table, filters, patch) {
      return check<Row[]>(await apply(db.from(table).update(patch), filters).select("*"));
    },
    async remove(table, filters) {
      return check<Row[]>(await apply(db.from(table).delete(), filters).select("*"));
    },
  };
}
