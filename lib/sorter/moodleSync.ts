// Moodle (API) → ACE, through ace-ops only.
//
// 1. Everything Moodle says still needs action becomes a task (or updates its
//    task): exact due date/time, subject from the schedule, "Vencida" if late.
// 2. Open Moodle tasks that Moodle no longer lists as pending are checked one by
//    one: only a positive "submitted / attempted" from Moodle completes them.

import { dueAt, priorityFor, type Ops, type Task } from "../ace-ops/ops.ts";
import { externalId, normalizeTitle, prettyTitle, type Course } from "./moodle.ts";
import type { Activity, MoodleSource, Pending } from "./moodleApi.ts";
import { NOTES, type LogLine } from "./plan.ts";

export interface SyncLine {
  action: LogLine["action"];
  text: string;
  taskId?: string;
}

export async function syncMoodle(ops: Ops, src: MoodleSource, now = Date.now()): Promise<SyncLine[]> {
  const log: SyncLine[] = [];
  const say = (action: SyncLine["action"], text: string, taskId?: string) => log.push({ action, text, taskId });

  const courses = await ops.listCourses();
  const scheduled = (c?: Course) =>
    c ? (courses.find((x) => x.code === c.code) ?? (c.name ? courses.find((x) => normalizeTitle(x.name) === normalizeTitle(c.name!)) : undefined)) : undefined;
  const subjectFor = async (c?: Course) => {
    const name = scheduled(c)?.name ?? c?.name;
    return name ? await ops.findSubject(name) : null;
  };

  /** Same external id, else the same title in the same subject (adopts tasks typed by hand). */
  const find = (all: Task[], key: string, title: string, subjectId: string | null) => {
    const byKey = all.find((t) => t.external_id === key);
    if (byKey) return { task: byKey };
    const n = normalizeTitle(title);
    const inScope = all.filter((t) => !t.external_id && (!subjectId || !t.subject_id || t.subject_id === subjectId));
    let hits = inScope.filter((t) => normalizeTitle(t.title) === n);
    if (!hits.length) hits = inScope.filter((t) => normalizeTitle(t.title).startsWith(n + " "));
    return hits.length > 1 ? { ambiguous: true } : { task: hits[0] };
  };

  // ------------------------------------------------ 1. pending in Moodle
  const pending = await src.pending();
  const pendingKeys = new Set<string>();
  for (const p of pending) {
    const key = externalId(p.course, p.title);
    pendingKeys.add(key);
    const title = prettyTitle(p.title);
    if (p.course && courses.length && !scheduled(p.course)) {
      say("ignorado", `"${title}" es del curso ${p.course.code}, que no está en tu horario actual`);
      continue;
    }
    const subject = await subjectFor(p.course);
    const all = await ops.listTasks({ status: "todas" });
    const { task, ambiguous } = find(all, key, p.title, subject?.id ?? null);
    if (ambiguous) {
      say("aviso", `hay varias tareas que podrían ser "${title}"; no toqué ninguna`);
      continue;
    }
    const due = p.due ?? { date: null, time: null };
    const priority = p.overdue ? "high" : priorityFor({ due_date: due.date, due_time: due.time }, now);
    if (!task) {
      const { task: t } = await ops.createTask({
        title,
        due_date: due.date,
        due_time: due.time,
        priority,
        subject_id: subject?.id ?? null,
        external_id: key,
        source: "moodle",
        status_note: p.overdue ? NOTES.overdue : null,
      });
      const where = subject ? ` (${subject.name})` : p.course ? ` (curso ${p.course.code}, sin materia en ACE)` : "";
      say("creada", `"${title}"${where}${due.date ? ` · vence ${due.date} ${due.time}` : ""}${p.overdue ? " · VENCIDA sin entregar" : ""}`, t.id);
      continue;
    }
    if (task.completed) {
      // you marked it done yourself; Moodle still shows it open (e.g. handed in on paper)
      say("sin cambios", `"${task.title}" está completada en ACE, aunque Moodle aún la muestra pendiente`, task.id);
      continue;
    }
    const patch: Parameters<Ops["updateTask"]>[1] = {};
    if (p.due && (task.due_date !== p.due.date || task.due_time !== p.due.time)) Object.assign(patch, { due_date: p.due.date, due_time: p.due.time });
    if (!task.external_id) patch.external_id = key;
    if (!task.subject_id && subject) patch.subject_id = subject.id;
    if (task.source === "moodle" && task.priority !== priority) patch.priority = priority;
    if (p.overdue && task.status_note !== NOTES.overdue) patch.status_note = NOTES.overdue;
    if (Object.keys(patch).length) {
      await ops.updateTask(task.id, patch);
      const bits = [patch.due_date && `vence ${patch.due_date} ${patch.due_time}`, patch.status_note && "vencida → prioridad alta"].filter(Boolean);
      say("actualizada", `"${task.title}"${bits.length ? ` → ${bits.join(", ")}` : ""}`, task.id);
    } else say("sin cambios", `"${task.title}" ya estaba al día`, task.id);
  }

  // ------------------------------------------------ 2. no longer pending: submitted?
  const open = (await ops.listTasks({ status: "pendientes" })).filter((t) => t.external_id?.startsWith("moodle:") && !pendingKeys.has(t.external_id));
  if (open.length) {
    let acts: Activity[] = [];
    try {
      acts = await src.activities();
    } catch (e) {
      say("aviso", `no pude revisar entregas: ${(e as Error).message}`);
    }
    for (const t of open) {
      const act = acts.find((a) => externalId(a.course, a.title) === t.external_id);
      if (!act) {
        if (acts.length) say("aviso", `"${t.title}" ya no aparece en Moodle (¿la quitaron?); no la toqué`, t.id);
        continue;
      }
      const done = await src.finished(act);
      if (done) {
        await ops.updateTask(t.id, { completed: true, status_note: NOTES.submitted });
        say("completada", `"${t.title}" ✓ (entregada en Moodle)`, t.id);
      } else if (done === null) say("aviso", `no pude ver si entregaste "${t.title}"`, t.id);
      else {
        // not submitted and Moodle doesn't list it as actionable: usually it closed long ago
        const at = dueAt(t);
        if (at != null && at < now && t.status_note !== NOTES.overdue) {
          await ops.updateTask(t.id, { priority: "high", status_note: NOTES.overdue });
          say("actualizada", `"${t.title}" venció sin entrega → prioridad alta`, t.id);
        } else say("sin cambios", `"${t.title}" sigue pendiente`, t.id);
      }
    }
  }
  return log;
}

export type { Pending };
