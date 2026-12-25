"use client";

// ── Data without the cloud ────────────────────────────────────────────────────
// A tiny stand-in for the slice of supabase-js this app uses, over two backends:
//
// - fileDb: `npm run dev` never touches the live Supabase project. Data lives in
//   .ace-local/db.json via /api/local-db, the same file the sorter writes, so its
//   changes show up here too. Enabled with NEXT_PUBLIC_ACE_DATA=local.
// - deviceDb: rows in this browser's own storage. The demo uses it, and so does a
//   build with NEXT_PUBLIC_ACE_DATA=device, for trying the app without a server.
//
// Supported: from(t).select().order().eq().not(col,"is",null).single()
// .maybeSingle(), insert(row|rows), update(patch), delete(), and
// channel().on("postgres_changes", {table}, cb).subscribe() / removeChannel().

import { DEFAULTS, matches, type Fields, type Filter, type Row as StoredRow } from "./ace-ops/store.ts";
import { disk } from "./disk.ts";

type Row = Record<string, unknown>;
type Result = { data: unknown; error: { message: string } | null };
type Backend = (body: Record<string, unknown>) => Promise<Result>;

const fileBackend: Backend = async (body) => {
  try {
    const res = await fetch("/api/local-db", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return (await res.json()) as Result;
  } catch (e) {
    return { data: null, error: { message: `Datos locales no disponibles: ${(e as Error).message}` } };
  }
};

/** Rows kept under one key of the device, starting from `seed` the first time. */
function deviceBackend(key: string, seed: () => Record<string, Fields[]>): Backend {
  let tables: Record<string, StoredRow[]> | null = null;
  const fill = (table: string, rows: Fields[]) => {
    const now = new Date().toISOString();
    return rows.map((r) => ({ ...DEFAULTS[table], id: crypto.randomUUID(), created_at: now, updated_at: now, ...r }) as StoredRow);
  };
  const load = () => {
    if (tables) return tables;
    try {
      tables = JSON.parse(disk.getItem(key) ?? "null");
    } catch {
      tables = null;
    }
    return (tables ??= Object.fromEntries(Object.entries(seed()).map(([t, rows]) => [t, fill(t, rows)])));
  };
  return async (body) => {
    const { op, table } = body as { op: string; table: string };
    const db = load();
    const rows = (db[table] ??= []);
    const hit = matches((body.filters as Filter[]) ?? []);
    let data: StoredRow[] = [];
    if (op === "select") return { data: structuredClone(rows.filter(hit)), error: null };
    if (op === "insert") rows.push(...(data = fill(table, body.rows as Fields[])));
    else if (op === "update") {
      data = rows.filter(hit);
      for (const r of data) Object.assign(r, body.patch, { updated_at: new Date().toISOString() });
    } else if (op === "delete") {
      data = rows.filter(hit);
      db[table] = rows.filter((r) => !hit(r));
    }
    try {
      disk.setItem(key, JSON.stringify(db));
    } catch {
      return { data: null, error: { message: "No hay espacio para guardar en este dispositivo." } };
    }
    return { data: structuredClone(data), error: null };
  };
}

// ── Realtime (polling the per-table versions) ─────────────────────────────────

/** As much of what the server says about a change as the app reads. Which row it was isn't known here. */
type Change = { eventType: "*"; old: { id?: string } };
type Listener = { table: string; cb: (change: Change) => void };
const listeners = new Set<Listener>();
let known: Record<string, number> | null = null;
let timer: ReturnType<typeof setInterval> | null = null;

function emit(table: string) {
  setTimeout(() => listeners.forEach((l) => l.table === table && l.cb({ eventType: "*", old: {} })), 0);
}

async function poll() {
  try {
    const { versions } = (await (await fetch("/api/local-db", { cache: "no-store" })).json()) as { versions: Record<string, number> };
    // The first answer is the baseline; a table that wasn't listed yet counts as changed.
    if (known) for (const [t, v] of Object.entries(versions)) if (known[t] !== v) emit(t);
    known = versions;
  } catch {
    // Dev server restarting: try again next tick.
  }
}

function watch() {
  if (timer || typeof window === "undefined") return;
  poll();
  timer = setInterval(poll, 1500);
}

class LocalChannel {
  private own: Listener[] = [];
  private polls: boolean;
  constructor(polls: boolean) {
    this.polls = polls;
  }
  on(_event: string, filter: { table: string }, cb: Listener["cb"]) {
    this.own.push({ table: filter.table, cb });
    return this;
  }
  subscribe() {
    this.own.forEach((l) => listeners.add(l));
    if (this.polls) watch();
    return this;
  }
  unsubscribe() {
    this.own.forEach((l) => listeners.delete(l));
  }
}

// ── Query builder ─────────────────────────────────────────────────────────────

class Query implements PromiseLike<Result> {
  private op: "select" | "insert" | "update" | "delete" = "select";
  private payload: Row | Row[] | null = null;
  private filters: Filter[] = [];
  private orders: { col: string; asc: boolean }[] = [];
  private returning = false;
  private one: "single" | "maybe" | null = null;
  private table: string;
  private call: Backend;

  constructor(table: string, call: Backend) {
    this.table = table;
    this.call = call;
  }

  select() {
    if (this.op !== "select") this.returning = true;
    return this;
  }
  insert(rows: Row | Row[]) {
    this.op = "insert";
    this.payload = rows;
    return this;
  }
  update(patch: Row) {
    this.op = "update";
    this.payload = patch;
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  eq(col: string, value: unknown) {
    this.filters.push({ col, eq: value });
    return this;
  }
  not(col: string, operator: string, value: unknown) {
    if (operator === "is" && value === null) this.filters.push({ col, notNull: true });
    return this;
  }
  order(col: string, opts?: { ascending?: boolean }) {
    this.orders.push({ col, asc: opts?.ascending ?? true });
    return this;
  }
  single() {
    this.one = "single";
    return this;
  }
  maybeSingle() {
    this.one = "maybe";
    return this;
  }

  private sort(rows: Row[]) {
    return [...rows].sort((a, b) => {
      for (const { col, asc } of this.orders) {
        const x = a[col] as string | number;
        const y = b[col] as string | number;
        if (x === y) continue;
        if (x == null) return 1;
        if (y == null) return -1;
        return (x < y ? -1 : 1) * (asc ? 1 : -1);
      }
      return 0;
    });
  }

  private async run(): Promise<Result> {
    const res = await this.call({
      op: this.op,
      table: this.table,
      filters: this.filters,
      ...(this.op === "insert" ? { rows: Array.isArray(this.payload) ? this.payload : [this.payload] } : {}),
      ...(this.op === "update" ? { patch: this.payload } : {}),
    });
    if (res.error) return res;
    if (this.op !== "select") emit(this.table);
    if (this.op !== "select" && !this.returning) return { data: null, error: null };

    const rows = this.op === "select" ? this.sort(res.data as Row[]) : (res.data as Row[]);
    if (this.one === "single") {
      return rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { message: `Expected 1 row, got ${rows.length}` } };
    }
    if (this.one === "maybe") return { data: rows[0] ?? null, error: null };
    return { data: rows, error: null };
  }

  then<A = Result, B = never>(
    onFulfilled?: ((value: Result) => A | PromiseLike<A>) | null,
    onRejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return this.run().then(onFulfilled, onRejected);
  }
}

const client = (backend: Backend, polls: boolean) => ({
  from: (table: string) => new Query(table, backend),
  channel: () => new LocalChannel(polls),
  removeChannel: (channel: LocalChannel) => {
    channel.unsubscribe();
    return Promise.resolve("ok");
  },
});

export const fileDb = client(fileBackend, true);
export const deviceDb = (key: string, seed: () => Record<string, Fields[]> = () => ({})) => client(deviceBackend(key, seed), false);
