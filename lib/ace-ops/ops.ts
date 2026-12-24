// The small, safe set of things that may change ACE from outside the app: the
// Moodle sorter now, the ChatGPT connector (MCP) next. Every input is validated
// here; nothing else in the database is reachable through these functions.

import type { Fields, Row, Store } from "./store.ts";

export type Priority = "high" | "medium" | "low";
export const PRIORITIES: Priority[] = ["high", "medium", "low"];
export type Source = "manual" | "pdf" | "moodle" | "email" | "chatgpt";

export interface Task {
  id: string;
  title: string;
  priority: Priority;
  completed: boolean;
  subject_id: string | null;
  due_date: string | null;
  due_time: string | null;
  position: number;
  external_id: string | null;
  source: Source;
  status_note: string | null;
}

export interface Subject {
  id: string;
  name: string;
  color: string;
  position: number;
}

export interface Course {
  id: string;
  code: string;
  name: string;
}

export interface TaskInput {
  title: string;
  priority?: Priority;
  due_date?: string | null;
  due_time?: string | null;
  subject_id?: string | null;
  external_id?: string | null;
  source?: Source;
  status_note?: string | null;
  completed?: boolean;
}

export class OpsError extends Error {}

const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();

function cleanTitle(v: unknown) {
  if (typeof v !== "string" || !v.trim()) throw new OpsError("El título no puede estar vacío.");
  const t = v.replace(/\s+/g, " ").trim();
  if (t.length > 200) throw new OpsError("El título es demasiado largo (máximo 200 caracteres).");
  return t;
}

function cleanDate(v: unknown) {
  if (v == null || v === "") return null;
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) {
    throw new OpsError(`Fecha inválida: ${String(v)} (usa AAAA-MM-DD).`);
  }
  return v;
}

function cleanTime(v: unknown) {
  if (v == null || v === "") return null;
  const m = typeof v === "string" ? v.match(/^(\d{2}):(\d{2})$/) : null;
  if (!m || +m[1] > 23 || +m[2] > 59) throw new OpsError(`Hora inválida: ${String(v)} (usa HH:MM, 24 h).`);
  return v as string;
}

function cleanPriority(v: unknown): Priority {
  if (!PRIORITIES.includes(v as Priority)) throw new OpsError(`Prioridad inválida: ${String(v)} (high, medium o low).`);
  return v as Priority;
}

const PANAMA_OFFSET = "-05:00";

/** When a task is due, in ms (a date without time means the end of that day, Panama time). */
export function dueAt(t: Pick<Task, "due_date" | "due_time">) {
  return t.due_date ? Date.parse(`${t.due_date}T${t.due_time ?? "23:59"}:00${PANAMA_OFFSET}`) : null;
}

/** Urgency by deadline: ≤ 2 days high, ≤ 7 days medium, otherwise low. */
export function priorityFor(due: Pick<Task, "due_date" | "due_time">, now = Date.now()): Priority {
  const at = dueAt(due);
  if (at == null) return "medium";
  const days = (at - now) / 86_400_000;
  return days <= 2 ? "high" : days <= 7 ? "medium" : "low";
}

export function createOps(store: Store) {
  const tasks = async () => (await store.all("tasks")) as unknown as Task[];

  async function nextPosition(priority: Priority) {
    const same = (await tasks()).filter((t) => t.priority === priority);
    return same.length ? Math.max(...same.map((t) => t.position ?? 0)) + 1 : 0;
  }

  async function get(id: string) {
    const t = (await tasks()).find((x) => x.id === id);
    if (!t) throw new OpsError(`No existe la tarea ${id}.`);
    return t;
  }

  const ops = {
    store,

    async listTasks(q: { status?: "pendientes" | "completadas" | "todas"; from?: string; to?: string; subject_id?: string } = {}) {
      const from = q.from ? cleanDate(q.from) : null;
      const to = q.to ? cleanDate(q.to) : null;
      return (await tasks())
        .filter((t) => (q.status === "completadas" ? t.completed : q.status === "todas" ? true : !t.completed))
        .filter((t) => !q.subject_id || t.subject_id === q.subject_id)
        .filter((t) => !from || (t.due_date != null && t.due_date >= from))
        .filter((t) => !to || (t.due_date != null && t.due_date <= to))
        .sort((a, b) => (dueAt(a) ?? Infinity) - (dueAt(b) ?? Infinity));
    },

    async listSubjects() {
      return ((await store.all("subjects")) as unknown as Subject[]).sort((a, b) => a.position - b.position);
    },

    async listCourses() {
      return (await store.all("courses")) as unknown as Course[];
    },

    /** A subject by id, or by name ignoring accents and case. */
    async findSubject(idOrName: string | null | undefined) {
      if (!idOrName) return null;
      const all = await ops.listSubjects();
      return all.find((s) => s.id === idOrName) ?? all.find((s) => fold(s.name) === fold(idOrName)) ?? null;
    },

    /** Creates a task, or updates the existing one with the same external_id (no duplicates). */
    async createTask(input: TaskInput): Promise<{ task: Task; created: boolean }> {
      const title = cleanTitle(input.title);
      const due_date = cleanDate(input.due_date);
      const due_time = cleanTime(input.due_time);
      const priority = input.priority ? cleanPriority(input.priority) : priorityFor({ due_date, due_time });
      const subject_id = input.subject_id ? ((await ops.findSubject(input.subject_id))?.id ?? null) : null;
      if (input.external_id) {
        const existing = (await tasks()).find((t) => t.external_id === input.external_id);
        if (existing) return { task: await ops.updateTask(existing.id, { title, due_date, due_time, subject_id: subject_id ?? existing.subject_id }), created: false };
      }
      const [row] = await store.insert("tasks", [
        {
          title,
          priority,
          due_date,
          due_time,
          subject_id,
          completed: input.completed ?? false,
          deadline: null,
          position: await nextPosition(priority),
          external_id: input.external_id ?? null,
          source: input.source ?? "manual",
          status_note: input.status_note ?? null,
        },
      ]);
      return { task: row as unknown as Task, created: true };
    },

    async updateTask(id: string, patch: Partial<TaskInput>) {
      await get(id);
      const p: Fields = {};
      if ("title" in patch) p.title = cleanTitle(patch.title);
      if ("due_date" in patch) p.due_date = cleanDate(patch.due_date);
      if ("due_time" in patch) p.due_time = cleanTime(patch.due_time);
      if ("priority" in patch) p.priority = cleanPriority(patch.priority);
      if ("subject_id" in patch) p.subject_id = patch.subject_id ? ((await ops.findSubject(patch.subject_id))?.id ?? null) : null;
      if ("external_id" in patch) p.external_id = patch.external_id ?? null;
      if ("status_note" in patch) p.status_note = patch.status_note ? String(patch.status_note).slice(0, 200) : null;
      if ("completed" in patch) p.completed = Boolean(patch.completed);
      const [row] = await store.update("tasks", [{ col: "id", eq: id }], p);
      return row as unknown as Task;
    },

    completeTask(id: string, completed = true, note?: string) {
      return ops.updateTask(id, { completed, ...(note !== undefined ? { status_note: note } : {}) });
    },

    async setPriority(id: string, priority: Priority) {
      const p = cleanPriority(priority);
      await get(id);
      const [row] = await store.update("tasks", [{ col: "id", eq: id }], { priority: p, position: await nextPosition(p) });
      return row as unknown as Task;
    },

    async deleteTask(id: string) {
      const t = await get(id);
      await store.remove("tasks", [{ col: "id", eq: id }]);
      return t;
    },

    // ── Sorter bookkeeping ───────────────────────────────────────────────────

    async ingested() {
      return new Map(((await store.all("ingested_emails")) as Row[]).map((r) => [String(r.gmail_id), r]));
    },

    async recordEmail(row: { gmail_id: string; received_at: string; kind: string; task_id?: string | null; key?: string | null; summary?: string | null }) {
      await store.insert("ingested_emails", [{ ...row, id: row.gmail_id, processed_at: new Date().toISOString() }]);
    },
  };
  return ops;
}

export type Ops = ReturnType<typeof createOps>;
