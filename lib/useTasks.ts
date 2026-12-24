"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { keepCopy, lastCopy } from "./cloud";
import { supabase } from "./supabaseClient";
import type { Priority, Task } from "./types";

export interface ReorderUpdate {
  id: string;
  priority: Priority;
  position: number;
}

/** Optional metadata accepted when creating a task. */
export interface NewTaskOptions {
  deadline?: string | null;
  subject_id?: string | null;
  due_date?: string | null;
  due_time?: string | null;
  /** Ties it to a Moodle activity, so the sync recognizes it instead of adding another. */
  external_id?: string | null;
}

/** A task row ready to insert, with subject names already resolved to ids. */
export interface ImportRow {
  title: string;
  priority: Priority;
  deadline: string | null;
  subject_id: string | null;
  due_date: string | null;
}

const SELECT = "id, title, priority, completed, deadline, subject_id, due_date, due_time, position, source, status_note, external_id, created_at, updated_at";

/** `onFail` is told when a change could not be saved; the screen goes back to what is stored. */
export function useTasks(onFail: (message: string) => void) {
  const [tasks, setTasks] = useState<Task[]>(() => lastCopy<Task[]>("tasks") ?? []);
  const [loading, setLoading] = useState(() => lastCopy("tasks") == null);
  const [error, setError] = useState<string | null>(null);

  // After a local write we briefly ignore the realtime echo to avoid flicker.
  const suppressUntil = useRef(0);
  // Saved id → the optimistic id it replaced, so a new row keeps one React key.
  const clientKeys = useRef(new Map<string, string>());
  const failRef = useRef(onFail);
  failRef.current = onFail;

  const withKey = useCallback((t: Task): Task => {
    const key = clientKeys.current.get(t.id);
    return key ? { ...t, client_key: key } : t;
  }, []);

  const fetchAll = useCallback(async () => {
    const { data, error } = await supabase.from("tasks").select(SELECT).order("position", { ascending: true }).order("created_at", { ascending: true });
    if (error) setError(error.message);
    else {
      setError(null);
      setTasks(((data as unknown as Task[]) ?? []).map(withKey));
      keepCopy("tasks", data ?? []);
    }
    setLoading(false);
  }, [withKey]);

  useEffect(() => {
    fetchAll();
    const channel = supabase
      .channel("tasks-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "tasks" }, () => {
        if (Date.now() >= suppressUntil.current) fetchAll();
      })
      .subscribe();
    window.addEventListener("online", fetchAll);
    return () => {
      supabase.removeChannel(channel);
      window.removeEventListener("online", fetchAll);
    };
  }, [fetchAll]);

  /** Shows the change at once, saves it, and takes it back if it could not be saved. */
  const write = useCallback(
    async (change: (prev: Task[]) => Task[], save: () => PromiseLike<{ error: { message: string } | null }>) => {
      suppressUntil.current = Date.now() + 600;
      let before: Task[] = [];
      setTasks((prev) => {
        before = prev;
        return change(prev);
      });
      const { error } = await save();
      if (!error) return true;
      setTasks(before);
      failRef.current(error.message);
      fetchAll();
      return false;
    },
    [fetchAll],
  );

  const patch = useCallback(
    (id: string, fields: Partial<Task>) => write((prev) => prev.map((t) => (t.id === id ? { ...t, ...fields } : t)), () => supabase.from("tasks").update(fields).eq("id", id)),
    [write],
  );

  const lastPosition = (priority: Priority) => tasks.filter((t) => t.priority === priority).reduce((m, t) => Math.max(m, t.position), -1);

  const addTask = useCallback(
    async (title: string, priority: Priority, opts: NewTaskOptions = {}) => {
      const clean = title.trim();
      if (!clean) return;
      suppressUntil.current = Date.now() + 600;
      const now = new Date().toISOString();
      const row = {
        title: clean, priority, position: lastPosition(priority) + 1,
        deadline: opts.deadline ?? null, subject_id: opts.subject_id ?? null, due_date: opts.due_date ?? null, due_time: opts.due_time ?? null,
        ...(opts.external_id ? { external_id: opts.external_id } : {}),
      };
      const optimistic: Task = { ...row, id: `tmp-${crypto.randomUUID()}`, completed: false, created_at: now, updated_at: now };
      setTasks((prev) => [...prev, optimistic]);
      const { data, error } = await supabase.from("tasks").insert(row).select(SELECT).single();
      if (error) {
        setTasks((prev) => prev.filter((t) => t.id !== optimistic.id));
        failRef.current(error.message);
      } else if (data) {
        const saved = data as unknown as Task;
        clientKeys.current.set(saved.id, optimistic.id);
        setTasks((prev) => prev.map((t) => (t.id === optimistic.id ? withKey(saved) : t)));
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tasks],
  );

  const importExtracted = useCallback(
    async (extracted: ImportRow[]) => {
      if (!extracted.length) return true;
      suppressUntil.current = Date.now() + 600;
      const next: Record<Priority, number> = { high: lastPosition("high"), medium: lastPosition("medium"), low: lastPosition("low") };
      const rows = extracted.map((e) => ({ ...e, source: "pdf", position: ++next[e.priority] }));
      const { data, error } = await supabase.from("tasks").insert(rows).select(SELECT);
      if (error) failRef.current(error.message);
      else setTasks((prev) => [...prev, ...((data as unknown as Task[]) ?? [])]);
      return !error;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tasks],
  );

  /** Several fields in one write. */
  const updateTask = useCallback((id: string, fields: Partial<Pick<Task, "title" | "due_date" | "due_time" | "subject_id" | "completed" | "priority" | "position">>) => patch(id, fields), [patch]);
  const setCompleted = useCallback((id: string, completed: boolean) => patch(id, { completed }), [patch]);
  const editTitle = useCallback((id: string, title: string) => (title.trim() ? patch(id, { title: title.trim() }) : Promise.resolve(false)), [patch]);
  const setDueDate = useCallback((id: string, due_date: string | null) => patch(id, { due_date }), [patch]);
  const setDueTime = useCallback((id: string, due_time: string | null) => patch(id, { due_time }), [patch]);
  const setSubject = useCallback((id: string, subject_id: string | null) => patch(id, { subject_id }), [patch]);

  const removeTask = useCallback((id: string) => write((prev) => prev.filter((t) => t.id !== id), () => supabase.from("tasks").delete().eq("id", id)), [write]);

  /** Puts a deleted task back exactly as it was. */
  const restoreTask = useCallback(
    ({ client_key: _key, ...task }: Task) => write((prev) => [...prev, task], () => supabase.from("tasks").insert(task)),
    [write],
  );

  const clearCompleted = useCallback(() => write((prev) => prev.filter((t) => !t.completed), () => supabase.from("tasks").delete().eq("completed", true)), [write]);
  // PostgREST requires a filter on delete; id is never null, so this matches all.
  const clearAll = useCallback(() => write(() => [], () => supabase.from("tasks").delete().not("id", "is", null)), [write]);

  const applyReorder = useCallback(
    async (updates: ReorderUpdate[]) => {
      if (!updates.length) return;
      const byId = new Map(updates.map((u) => [u.id, u]));
      await write(
        (prev) => prev.map((t) => ({ ...t, ...(byId.get(t.id) ?? {}) })),
        async () => {
          const results = await Promise.all(updates.map((u) => supabase.from("tasks").update({ priority: u.priority, position: u.position }).eq("id", u.id)));
          return results.find((r) => r.error) ?? { error: null };
        },
      );
    },
    [write],
  );

  return { tasks, loading, error, refresh: fetchAll, addTask, importExtracted, updateTask, setCompleted, editTitle, setDueDate, setDueTime, setSubject, removeTask, restoreTask, applyReorder, clearCompleted, clearAll };
}
