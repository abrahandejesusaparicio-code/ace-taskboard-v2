// Moodle (API) → ACE, through ace-ops only.
//
// 1. Everything Moodle says still needs action becomes a task (or updates its
//    task): exact due date/time, subject from the schedule, "Vencida" if late.
// 2. Open Moodle tasks that Moodle no longer lists as pending are checked one by
//    one: only a positive "submitted / attempted / graded" from Moodle completes them.
// 3. An exam whose date passed is never overdue: it waits for its grade (lib/grades/exam.ts).

import { dueAt, priorityFor, type Ops, type Task } from "../ace-ops/ops.ts";
import { awaitsGrade, isExam } from "../grades/exam.ts";
import { cmidOf, exactId, externalIds, normalizeTitle, prettyTitle, type Course } from "./moodle.ts";
import type { Activity, MoodleSource, Pending } from "./moodleApi.ts";
import { NOTES, type LogLine } from "./plan.ts";

export interface SyncLine {
  action: LogLine["action"];
  text: string;
  taskId?: string;
}

/** Longer than any extension, shorter than the time between two terms. */
const ANOTHER_TERM = 60 * 86_400_000;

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
  const find = (all: Task[], key: string, { cmid, title, due }: Pending, subjectId: string | null): { task?: Task; ambiguous?: boolean; taken?: boolean } => {
    // Taking a course again brings the same titles back: what was done the first time isn't this one.
    const old = (t: Task) => t.completed && !!t.due_date && !!due && Date.parse(due.date) - Date.parse(t.due_date) > ANOTHER_TERM;
    const byKey = all.filter((t) => t.external_id === key);
    const task = all.find((t) => cmidOf(t.external_id) === cmid) ?? byKey.find((t) => !old(t));
    if (task || byKey.length) return { task, taken: !task };
    const n = normalizeTitle(title);
    const inScope = all.filter((t) => !t.external_id && (!subjectId || !t.subject_id || t.subject_id === subjectId));
    let hits = inScope.filter((t) => normalizeTitle(t.title) === n);
    if (!hits.length) hits = inScope.filter((t) => normalizeTitle(t.title).startsWith(n + " "));
    return hits.length > 1 ? { ambiguous: true } : { task: hits[0] };
  };

  const pending = await src.pending();
  let acts: Activity[] = [];
  let unread: string | null = null;
  const read = async (scope: "running" | "all") => {
    try {
      acts = await src.activities(scope);
    } catch (e) {
      unread = (e as Error).message;
    }
  };
  await read("running");
  // Whether a title is repeated depends on everything its course has, not only on what is pending.
  const keysOf = (list: (Activity | Pending)[]) => new Map([...new Set(list.map((a) => a.courseId))].flatMap((id) => [...externalIds(list.filter((a) => a.courseId === id))]));
  let keys = keysOf([...acts, ...pending]);

  // ------------------------------------------------ 1. pending in Moodle
  const pendingKeys = new Set<string>();
  for (const p of pending) {
    const key = keys.get(p.cmid)!;
    const exact = exactId(p.course, p.title, p.cmid);
    const title = prettyTitle(p.title);
    if (p.course && courses.length && !scheduled(p.course)) {
      pendingKeys.add(key).add(exact);
      say("ignorado", `"${title}" es del curso ${p.course.code}, que no está en tu horario actual`);
      continue;
    }
    const subject = await subjectFor(p.course);
    const all = await ops.listTasks({ status: "todas" });
    const { task, ambiguous, taken } = find(all, key, p, subject?.id ?? null);
    const id = taken ? exact : key;
    pendingKeys.add(task?.external_id ?? id);
    if (ambiguous) {
      say("aviso", `hay varias tareas que podrían ser "${title}"; no toqué ninguna`);
      continue;
    }
    const due = p.due ?? { date: null, time: null };
    // Moodle goes on listing an exam taken in class until its score is there.
    const at = due.date ? dueAt({ due_date: due.date, due_time: due.time } as Task) : null;
    const waits = p.overdue && awaitsGrade(p.title, { dueAt: at, closesAt: null, takes: true }, now);
    if (waits && (!task || task.completed)) {
      say("sin cambios", `"${title}" ya pasó y espera su nota`, task?.id);
      continue;
    }
    const priority = waits ? task!.priority : p.overdue ? "high" : priorityFor({ due_date: due.date, due_time: due.time }, now);
    if (!task) {
      const { task: t } = await ops.createTask({
        title,
        due_date: due.date,
        due_time: due.time,
        priority,
        subject_id: subject?.id ?? null,
        external_id: id,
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
    if (!task.external_id) patch.external_id = id;
    if (!task.subject_id && subject) patch.subject_id = subject.id;
    if (task.source === "moodle" && task.priority !== priority) patch.priority = priority;
    const note = waits ? NOTES.waiting : p.overdue ? NOTES.overdue : null;
    if (note && task.status_note !== note) patch.status_note = note;
    if (Object.keys(patch).length) {
      await ops.updateTask(task.id, patch);
      const bits = [patch.due_date && `vence ${patch.due_date} ${patch.due_time}`, patch.status_note && (waits ? "espera su nota" : "vencida → prioridad alta")].filter(Boolean);
      say("actualizada", `"${task.title}"${bits.length ? ` → ${bits.join(", ")}` : ""}`, task.id);
    } else say("sin cambios", `"${task.title}" ya estaba al día`, task.id);
  }

  // ------------------------------------------------ 2. no longer pending: submitted?
  const open = (await ops.listTasks({ status: "pendientes" })).filter((t) => t.external_id?.startsWith("moodle:") && !pendingKeys.has(t.external_id));
  if (open.length) {
    const listed = (t: Task) => acts.filter((a) => keys.get(a.cmid) === t.external_id || cmidOf(t.external_id) === a.cmid);
    if (!unread && open.some((t) => !listed(t).length)) {
      await read("all");
      keys = keysOf(acts);
    }
    if (unread) say("aviso", `no pude revisar entregas: ${unread}`);
    for (const t of open) {
      // A course taken twice has the same titles both times: the date tells them apart, else the latest one.
      const same = listed(t).sort((a, b) => `${b.due?.date} ${b.due?.time}`.localeCompare(`${a.due?.date} ${a.due?.time}`));
      const act = same.find((a) => a.due?.date === t.due_date && a.due?.time === t.due_time) ?? same[0];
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
        if (at != null && at < now && isExam(t.title)) {
          if (t.status_note !== NOTES.waiting) await ops.updateTask(t.id, { status_note: NOTES.waiting });
          say(t.status_note === NOTES.waiting ? "sin cambios" : "actualizada", `"${t.title}" ya pasó y espera su nota`, t.id);
        } else if (at != null && at < now && t.status_note !== NOTES.overdue) {
          await ops.updateTask(t.id, { priority: "high", status_note: NOTES.overdue });
          say("actualizada", `"${t.title}" venció sin entrega → prioridad alta`, t.id);
        } else say("sin cambios", `"${t.title}" sigue pendiente`, t.id);
      }
    }
  }
  return log;
}

export type { Pending };
