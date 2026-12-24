// Where ACE's data lives, behind the few operations ace-ops needs. Server side
// only (scripts, API routes): the Supabase store uses the service-role key.

export type Row = Record<string, unknown> & { id: string };
export type Fields = Record<string, unknown>;

/** Column filters: equality or "is not null". Serializable, so they cross HTTP. */
export type Filter = { col: string; eq: unknown } | { col: string; notNull: true };

export interface Store {
  /** Human-readable target, shown in logs ("archivo local", "Supabase"). */
  readonly label: string;
  all(table: string): Promise<Row[]>;
  insert(table: string, rows: Fields[]): Promise<Row[]>;
  update(table: string, filters: Filter[], patch: Fields): Promise<Row[]>;
  remove(table: string, filters: Filter[]): Promise<Row[]>;
}

export const matches = (filters: Filter[]) => (r: Row) =>
  filters.every((f) => ("eq" in f ? r[f.col] === f.eq : r[f.col] != null));

/** Column defaults per table, mirroring the SQL schema (for stores that don't apply them). */
export const DEFAULTS: Record<string, Fields> = {
  tasks: {
    completed: false,
    deadline: null,
    subject_id: null,
    due_date: null,
    due_time: null,
    position: 0,
    external_id: null,
    source: "manual",
    status_note: null,
  },
  subjects: { position: 0 },
  courses: { course_group: "", modality: "", professor: "", status: "", position: 0 },
  schedule_entries: { classroom: "", course_group: "", modality: "", position: 0, is_custom: false },
  schedule_profile: { university: "", student_name: "", student_id: "", degree: "", original_snapshot: null },
  ingested_emails: { kind: "ignored", task_id: null, key: null, summary: null },
  mcp_audit: { ok: true, detail: null },
};

/** A copy of another store in memory: lets the sorter's --dry run do everything without writing. */
export class MemoryStore implements Store {
  readonly label: string;
  private source: Store | null;
  private tables = new Map<string, Row[]>();

  constructor(source: Store | null, label = "simulación") {
    this.source = source;
    this.label = label;
  }

  private async load(table: string) {
    if (!this.tables.has(table)) this.tables.set(table, structuredClone(this.source ? await this.source.all(table) : []));
    return this.tables.get(table)!;
  }

  async all(table: string) {
    return structuredClone(await this.load(table));
  }

  async insert(table: string, rows: Fields[]) {
    const now = new Date().toISOString();
    const out = rows.map((r) => ({ ...DEFAULTS[table], id: `sim-${crypto.randomUUID().slice(0, 8)}`, created_at: now, updated_at: now, ...r }) as Row);
    (await this.load(table)).push(...out);
    return structuredClone(out);
  }

  async update(table: string, filters: Filter[], patch: Fields) {
    const out: Row[] = [];
    for (const r of await this.load(table)) {
      if (!matches(filters)(r)) continue;
      Object.assign(r, patch, { updated_at: new Date().toISOString() });
      out.push(structuredClone(r));
    }
    return out;
  }

  async remove(table: string, filters: Filter[]) {
    const rows = await this.load(table);
    const gone = rows.filter(matches(filters));
    this.tables.set(table, rows.filter((r) => !matches(filters)(r)));
    return gone;
  }
}
