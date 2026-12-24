// Local development data: one JSON file shared by the dev server (the board reads
// it through /api/local-db) and the scripts (sorter, MCP). It
// never touches the live Supabase project.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { LOCAL_SEED } from "../localSeed.ts";
import { DEFAULTS, matches, type Fields, type Filter, type Row, type Store } from "./store.ts";

interface DbFile {
  tables: Record<string, { version: number; rows: Row[] }>;
}

export const LOCAL_DB_PATH = process.env.ACE_LOCAL_DB ?? path.join(process.cwd(), ".ace-local", "db.json");

function read(): DbFile {
  if (!existsSync(LOCAL_DB_PATH)) return { tables: {} };
  try {
    return JSON.parse(readFileSync(LOCAL_DB_PATH, "utf8")) as DbFile;
  } catch {
    return { tables: {} };
  }
}

function write(db: DbFile) {
  mkdirSync(path.dirname(LOCAL_DB_PATH), { recursive: true });
  const tmp = `${LOCAL_DB_PATH}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(db, null, 1));
  renameSync(tmp, LOCAL_DB_PATH); // atomic: readers never see half a file
}

function table(db: DbFile, name: string) {
  db.tables[name] ??= { version: 1, rows: structuredClone((LOCAL_SEED[name] ?? []) as Row[]) };
  return db.tables[name];
}

/** Read-modify-write against a fresh copy, so two processes don't lose each other's writes. */
function mutate<T>(name: string, fn: (rows: Row[]) => { rows: Row[]; out: T }): T {
  const db = read();
  const t = table(db, name);
  const { rows, out } = fn(t.rows);
  t.rows = rows;
  t.version++;
  write(db);
  return out;
}

export function versions(): Record<string, number> {
  const db = read();
  return Object.fromEntries(Object.entries(db.tables).map(([k, v]) => [k, v.version]));
}

export function resetLocalData() {
  write({ tables: {} });
}

export const fileStore: Store = {
  label: "archivo local (.ace-local/db.json)",

  async all(name) {
    return structuredClone(table(read(), name).rows);
  },

  async insert(name, incoming: Fields[]) {
    const now = new Date().toISOString();
    return mutate(name, (rows) => {
      const out = incoming.map((r) => ({ ...DEFAULTS[name], id: crypto.randomUUID(), created_at: now, updated_at: now, ...r }) as Row);
      return { rows: [...rows, ...out], out };
    });
  },

  async update(name, filters: Filter[], patch: Fields) {
    const now = new Date().toISOString();
    return mutate(name, (rows) => {
      const out: Row[] = [];
      const next = rows.map((r) => {
        if (!matches(filters)(r)) return r;
        const u = { ...r, ...patch, updated_at: now };
        out.push(u);
        return u;
      });
      return { rows: next, out };
    });
  },

  async remove(name, filters: Filter[]) {
    return mutate(name, (rows) => ({ rows: rows.filter((r) => !matches(filters)(r)), out: rows.filter(matches(filters)) }));
  },
};
