// Turns Moodle events into changes on ACE, through ace-ops only. Events are
// handled oldest first, so "vence" → "entrega" in one run ends completed, and
// a deadline Moodle cancelled stays cancelled even if later reminders arrive.

import { createOps, dueAt, priorityFor, type Ops, type Task } from "../ace-ops/ops.ts";
import { classify, externalId, isTruncated, normalizeTitle, prettyTitle, type Course, type Email, type Item, type MoodleEvent } from "./moodle.ts";

export interface LogLine {
  email: Email;
  event: MoodleEvent["kind"];
  action: "creada" | "actualizada" | "completada" | "nota" | "sin cambios" | "ignorado" | "aviso" | "pendiente IA";
  text: string;
  taskId?: string;
}


export const NOTES = {
  submitted: "Entregada en Moodle",
  overdue: "Vencida en Moodle",
  waiting: "Esperando la nota",
  cancelled: "Cancelada en Moodle",
  feedback: "Comentario del profesor en Moodle",
};

export class Sorter {
  readonly log: LogLine[] = [];
  private cancelled = new Set<string>();
  private ops: Ops;
  private now: number;

  constructor(ops: Ops, now = Date.now()) {
    this.ops = ops;
    this.now = now;
  }

  static for(store: Parameters<typeof createOps>[0], now?: number) {
    return new Sorter(createOps(store), now);
  }

  /**
   * The schedule's course for a Moodle course: same code, else same name (the
   * enrollment PDF and Moodle don't always agree: IIE-007 vs FIS-014A).
   */
  private async scheduled(course: Course) {
    const courses = await this.ops.listCourses();
    return courses.find((c) => c.code === course.code) ?? (course.name ? courses.find((c) => normalizeTitle(c.name) === normalizeTitle(course.name!)) : undefined);
  }

  /** Subject for a Moodle course: by its course in the schedule, else by name. */
  private async subjectFor(course?: Course) {
    if (!course) return null;
    const name = (await this.scheduled(course))?.name ?? course.name;
    return name ? await this.ops.findSubject(name) : null;
  }

  /**
   * The task an event refers to: same external id, else same normalized title
   * (or a manual task whose title starts with it) in the same subject. A title
   * the calendar cut short matches any task that starts with what's left.
   */
  private async find(item: Item): Promise<{ task?: Task; ambiguous?: boolean }> {
    const all = await this.ops.listTasks({ status: "todas" });
    if (isTruncated(item.title)) {
      const prefix = normalizeTitle(item.title);
      const hits = all.filter((t) => normalizeTitle(t.title).startsWith(prefix));
      return hits.length > 1 ? { ambiguous: true } : { task: hits[0] };
    }
    const key = externalId(item.course, item.title);
    const byKey = all.find((t) => t.external_id === key);
    if (byKey) return { task: byKey };
    const subject = await this.subjectFor(item.course);
    const n = normalizeTitle(item.title);
    const inScope = all.filter((t) => !subject || !t.subject_id || t.subject_id === subject.id);
    let hits = inScope.filter((t) => normalizeTitle(t.title) === n);
    if (!hits.length) hits = inScope.filter((t) => normalizeTitle(t.title).startsWith(n + " "));
    if (hits.length > 1) return { ambiguous: true };
    return { task: hits[0] };
  }

  private note(email: Email, event: MoodleEvent["kind"], action: LogLine["action"], text: string, taskId?: string) {
    this.log.push({ email, event, action, text, taskId });
  }

  async run(emails: Email[], opts: { onAi?: (email: Email, reason: string) => Promise<void> } = {}) {
    const seen = await this.ops.ingested();
    for (const row of seen.values()) if (row.kind === "cancelled" && row.key) this.cancelled.add(String(row.key));
    const fresh = emails.filter((e) => !seen.has(e.id)).sort((a, b) => Date.parse(a.date) - Date.parse(b.date));

    for (const email of fresh) {
      const ev = classify(email);
      let taskId: string | null = null;
      let key: string | null = null;
      switch (ev.kind) {
        case "due":
        case "opens":
          taskId = await this.upsertDue(email, ev.kind, ev);
          break;
        case "digest":
          for (const item of ev.items) taskId = (await this.upsertDue(email, "digest", item)) ?? taskId;
          break;
        case "submitted":
          taskId = await this.submitted(email, ev);
          break;
        case "overdue":
          taskId = await this.overdue(email, ev);
          break;
        case "cancelled":
          key = normalizeTitle(ev.title);
          taskId = await this.cancel(email, ev, key);
          break;
        case "feedback": {
          const { task } = await this.find(ev);
          if (task) {
            await this.ops.updateTask(task.id, { status_note: NOTES.feedback });
            this.note(email, ev.kind, "nota", `"${task.title}": el profesor comentó tu entrega`, task.id);
            taskId = task.id;
          } else this.note(email, ev.kind, "ignorado", `comentario sobre "${prettyTitle(ev.title)}", que no está en ACE`);
          break;
        }
        case "ai":
          this.note(email, ev.kind, "pendiente IA", ev.reason);
          if (opts.onAi) await opts.onAi(email, ev.reason);
          break;
        case "ignored":
          this.note(email, ev.kind, "ignorado", ev.reason);
          break;
      }
      await this.ops.recordEmail({
        gmail_id: email.id,
        received_at: email.date,
        kind: ev.kind,
        task_id: taskId,
        key,
        summary: email.subject.replace(/\s+/g, " ").slice(0, 160),
      });
    }
    return this.log;
  }

  private isCancelled(item: Item) {
    return this.cancelled.has(normalizeTitle(item.title));
  }

  private async upsertDue(email: Email, kind: "due" | "opens" | "digest", item: Item, overdue = false) {
    const title = prettyTitle(item.title);
    if (this.isCancelled(item)) {
      this.note(email, kind, "ignorado", `"${title}" fue cancelada en Moodle`);
      return null;
    }
    const { task, ambiguous } = await this.find(item);
    if (ambiguous) {
      this.note(email, kind, "aviso", `hay varias tareas que podrían ser "${title}"; no toqué ninguna`);
      return null;
    }
    const due = item.due ?? { date: null, time: null };
    if (!task && isTruncated(item.title)) {
      this.note(email, kind, "ignorado", `"${title}": el calendario recortó el nombre; espero el aviso de Moodle con el nombre completo`);
      return null;
    }
    if (task) {
      if (task.completed) {
        this.note(email, kind, "sin cambios", `"${task.title}" ya está completada`, task.id);
        return task.id;
      }
      const patch: Parameters<Ops["updateTask"]>[1] = {};
      if (item.due && (task.due_date !== item.due.date || task.due_time !== item.due.time)) Object.assign(patch, { due_date: item.due.date, due_time: item.due.time });
      if (!task.external_id) patch.external_id = externalId(item.course, item.title);
      if (!task.subject_id) {
        const subject = await this.subjectFor(item.course);
        if (subject) patch.subject_id = subject.id;
      }
      if (task.source === "moodle" && item.due) patch.priority = priorityFor({ due_date: item.due.date, due_time: item.due.time }, this.now);
      if (Object.keys(patch).length) {
        await this.ops.updateTask(task.id, patch);
        this.note(email, kind, "actualizada", `"${task.title}"${patch.due_date ? ` → vence ${patch.due_date} ${patch.due_time}` : ""}`, task.id);
      } else this.note(email, kind, "sin cambios", `"${task.title}" ya estaba al día`, task.id);
      return task.id;
    }
    // A notice that arrives after the deadline says nothing about whether it was
    // submitted (only "Vencida" does), so it doesn't create a task.
    const at = dueAt({ due_date: due.date, due_time: due.time });
    if (!overdue && at != null && at < Date.parse(email.date)) {
      this.note(email, kind, "ignorado", `"${title}" ya había vencido cuando llegó el aviso`);
      return null;
    }
    // Courses from a past term (not in the current schedule) don't create tasks.
    const courses = await this.ops.listCourses();
    if (item.course && courses.length && !(await this.scheduled(item.course))) {
      this.note(email, kind, "ignorado", `"${title}" es del curso ${item.course.code}, que no está en tu horario actual`);
      return null;
    }
    const subject = await this.subjectFor(item.course);
    const { task: created } = await this.ops.createTask({
      title,
      due_date: due.date,
      due_time: due.time,
      priority: priorityFor({ due_date: due.date, due_time: due.time }, this.now),
      subject_id: subject?.id ?? null,
      external_id: externalId(item.course, item.title),
      source: "moodle",
    });
    const when = due.date ? ` · vence ${due.date} ${due.time}` : "";
    this.note(email, kind, "creada", `"${title}"${subject ? ` (${subject.name})` : item.course ? ` (curso ${item.course.code}, sin materia en ACE)` : ""}${when}`, created.id);
    return created.id;
  }

  private async submitted(email: Email, item: Item) {
    const { task, ambiguous } = await this.find(item);
    const title = prettyTitle(item.title);
    if (ambiguous) {
      this.note(email, "submitted", "aviso", `entregaste "${title}" pero hay varias tareas parecidas; no marqué ninguna`);
      return null;
    }
    if (!task) {
      this.note(email, "submitted", "aviso", `entregaste "${title}", pero no está en ACE; no marqué nada`);
      return null;
    }
    if (task.completed) {
      this.note(email, "submitted", "sin cambios", `"${task.title}" ya estaba completada`, task.id);
      return task.id;
    }
    await this.ops.updateTask(task.id, { completed: true, status_note: NOTES.submitted, ...(task.external_id ? {} : { external_id: externalId(item.course, item.title) }) });
    this.note(email, "submitted", "completada", `"${task.title}" ✓ (entregada en Moodle)`, task.id);
    return task.id;
  }

  private async overdue(email: Email, item: Item) {
    if (this.isCancelled(item)) {
      this.note(email, "overdue", "ignorado", `"${prettyTitle(item.title)}" fue cancelada en Moodle`);
      return null;
    }
    const { task, ambiguous } = await this.find(item);
    if (ambiguous) {
      this.note(email, "overdue", "aviso", `"${prettyTitle(item.title)}" venció, pero hay varias tareas parecidas`);
      return null;
    }
    if (task?.completed) {
      this.note(email, "overdue", "sin cambios", `"${task.title}" ya está completada`, task.id);
      return task.id;
    }
    if (task) {
      await this.ops.updateTask(task.id, { priority: "high", status_note: NOTES.overdue });
      this.note(email, "overdue", "actualizada", `"${task.title}" venció → prioridad alta`, task.id);
      return task.id;
    }
    const id = await this.upsertDue(email, "due", item, true);
    if (id) await this.ops.updateTask(id, { priority: "high", status_note: NOTES.overdue });
    return id;
  }

  private async cancel(email: Email, item: Item, key: string) {
    this.cancelled.add(key);
    // The calendar names no course, so match by title alone (exact, or a task whose title starts with it).
    const all = await this.ops.listTasks({ status: "todas" });
    let hits = all.filter((t) => normalizeTitle(t.title) === key || t.external_id?.endsWith(`:${key}`));
    if (!hits.length) hits = all.filter((t) => normalizeTitle(t.title).startsWith(key + " "));
    if (hits.length === 1 && !hits[0].completed) {
      await this.ops.updateTask(hits[0].id, { completed: true, status_note: NOTES.cancelled });
      this.note(email, "cancelled", "nota", `"${hits[0].title}" cancelada por el profesor`, hits[0].id);
      return hits[0].id;
    }
    this.note(email, "cancelled", hits.length > 1 ? "aviso" : "nota", hits.length > 1 ? `"${prettyTitle(item.title)}" cancelada, pero hay varias tareas con ese nombre` : `"${prettyTitle(item.title)}" cancelada (se ignorarán sus avisos)`);
    return null;
  }
}

/** Short Spanish summary for the desktop notification. */
export function summary(log: LogLine[]) {
  const count = (a: LogLine["action"]) => log.filter((l) => l.action === a).length;
  const parts = [
    [count("creada"), "nueva", "nuevas"],
    [count("completada"), "completada", "completadas"],
    [count("actualizada"), "actualizada", "actualizadas"],
    [count("aviso"), "aviso", "avisos"],
  ] as const;
  return parts.filter(([n]) => n > 0).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`).join(", ") || "sin cambios";
}

