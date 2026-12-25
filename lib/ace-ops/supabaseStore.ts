// The live database, server side only. The organizer uses the service-role key, which must
// never reach a browser or a connector: it lives in the scripts' environment
// (~/.config/ace-sorter/env). The website works with the session of whoever asks.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Fields, Filter, Row, Store } from "./store.ts";

export function supabaseStore(): Store {
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Faltan SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (solo del lado del servidor).");
  const db = createClient(url, key, { auth: { persistSession: false } });
  // That key sees everyone's rows, and the organizer works for the board's owner (login.sql).
  let owner: Promise<string | null> | undefined;
  const find = async () => {
    const { data, error } = await db.rpc("board_owner");
    if (error && error.code !== "PGRST202") throw new Error(error.message);
    return (data as string | null) ?? null;
  };
  return storeFor(db, "Supabase (producción)", () => (owner ??= find()));
}

/** The board of whoever is asking the website: the database lets their session see only theirs. */
export function personStore(authorization: string): Store {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Faltan NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY.");
  return storeFor(createClient(url, key, { auth: { persistSession: false }, global: { headers: { authorization } } }), "Supabase");
}

/** The organizer's own notes, which belong to no account. */
const SHARED = ["ingested_emails", "mcp_audit"];

/** A Store over any Supabase client (the native app uses the board's own client). */
export function storeFor(db: SupabaseClient, label: string, owner?: () => Promise<string | null>): Store {
  const whose = async (table: string) => (SHARED.includes(table) ? null : ((await owner?.()) ?? null));
  const mine = async (table: string, filters: Filter[]): Promise<Filter[]> => {
    const who = await whose(table);
    return who ? [...filters, { col: "user_id", eq: who }] : filters;
  };
  const apply = <Q extends { eq: (c: string, v: unknown) => Q; not: (c: string, o: string, v: unknown) => Q }>(q: Q, filters: Filter[]) =>
    filters.reduce((acc, f) => ("eq" in f ? acc.eq(f.col, f.eq) : acc.not(f.col, "is", null)), q);

  const check = <T>({ data, error }: { data: T | null; error: { message: string } | null }) => {
    if (error) throw new Error(error.message);
    return (data ?? []) as T;
  };

  return {
    label,
    async all(table) {
      const who = await whose(table);
      const rows = db.from(table).select("*");
      return check<Row[]>(await (who ? rows.eq("user_id", who) : rows));
    },
    async insert(table, rows: Fields[]) {
      return check<Row[]>(await db.from(table).insert(rows).select("*"));
    },
    async update(table, filters, patch) {
      return check<Row[]>(await apply(db.from(table).update(patch), await mine(table, filters)).select("*"));
    },
    async remove(table, filters) {
      return check<Row[]>(await apply(db.from(table).delete(), await mine(table, filters)).select("*"));
    },
  };
}
