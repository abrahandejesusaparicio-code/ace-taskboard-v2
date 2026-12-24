"use client";

import { useState, type FormEvent } from "react";
import { ArrowUpRight, CircleCheck, SlidersHorizontal, Trash2 } from "lucide-react";
import { neededText, PRIORITY, SubjectSelect } from "@/components/app/parts";
import { useApp, type CourseWork, type Draft } from "@/components/app/state";
import { StatusPill } from "@/components/app/words";
import { Button, ConfirmButton, Dot, Field, LinkButton, Segmented, Sheet, Toggle } from "@/components/ui";
import { points, STATE } from "@/lib/grades/describe.ts";
import { usePrefs } from "@/lib/prefs";
import { href } from "@/lib/route";
import { PRIORITIES, type Priority, type Task } from "@/lib/types";

/** One panel for writing a task and for changing it, opened from every screen. */
export default function TaskEditor() {
  const { editing, draft } = useApp();
  if (!editing && !draft) return null;
  return <Editor key={editing?.id ?? "new"} task={editing} draft={draft ?? {}} />;
}

function Editor({ task, draft }: { task: Task | null; draft: Draft }) {
  const { t, lang } = usePrefs();
  const { tasks, about, move, complete, remove, closeEditor } = useApp();
  const [title, setTitle] = useState(task?.title ?? draft.title ?? "");
  const [date, setDate] = useState(task?.due_date ?? draft.due_date ?? "");
  const [time, setTime] = useState(task?.due_time ?? draft.due_time ?? "");
  const [subject, setSubject] = useState(task?.subject_id ?? draft.subject_id ?? null);
  const [priority, setPriority] = useState<Priority>(task?.priority ?? draft.priority ?? "medium");
  const [done, setDone] = useState(task?.completed ?? false);

  const save = (e?: FormEvent) => {
    e?.preventDefault();
    const clean = title.trim();
    if (!clean) return;
    const due = { due_date: date || null, due_time: (date && time) || null };
    if (!task) tasks.addTask(clean, priority, { subject_id: subject, external_id: draft.external_id, ...due });
    else {
      const next = { title: clean, subject_id: subject, ...due };
      const changed = Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== (task[k as keyof typeof next] ?? null)));
      if (Object.keys(changed).length) tasks.updateTask(task.id, changed);
      if (priority !== task.priority) move(task, priority);
      if (done !== task.completed) complete(task, done);
    }
    closeEditor();
  };

  const work = task ? about(task) : null;
  return (
    <Sheet
      open
      onClose={closeEditor}
      title={task ? t("Tarea", "Task") : t("Nueva tarea", "New task")}
      footer={
        <>
          {task && <ConfirmButton icon={Trash2} ask={t("¿Eliminarla?", "Delete it?")} onConfirm={() => (closeEditor(), remove(task))} className="mr-auto">{t("Eliminar", "Delete")}</ConfirmButton>}
          <Button kind="ghost" onClick={closeEditor}>{t("Cancelar", "Cancel")}</Button>
          <Button kind="primary" onClick={() => save()} disabled={!title.trim()}>{task ? t("Guardar", "Save") : t("Agregar", "Add")}</Button>
        </>
      }
    >
      <form onSubmit={save} className="space-y-5">
        <Field label={t("Qué hay que hacer", "What needs doing")}>
          <textarea
            data-first={task ? undefined : true}
            rows={2}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) (e.preventDefault(), save());
            }}
            className="field resize-y text-base font-semibold"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("Fecha", "Date")}><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="field" /></Field>
          <Field label={t("Hora", "Time")}><input type="time" value={time} disabled={!date} onChange={(e) => setTime(e.target.value)} className="field disabled:opacity-50" /></Field>
        </div>
        <Field label={t("Materia", "Subject")}><SubjectSelect value={subject} onChange={setSubject} none={t("Sin materia", "No subject")} label={t("Materia", "Subject")} /></Field>
        <div>
          <p className="mb-1.5 text-[13px] font-semibold text-soft">{t("Prioridad", "Priority")}</p>
          <Segmented<Priority> label={t("Prioridad", "Priority")} value={priority} onChange={setPriority} options={PRIORITIES.map((p) => ({ value: p, label: <span className="flex items-center gap-2"><Dot color={PRIORITY[p].color} />{PRIORITY[p][lang]}</span> }))} />
        </div>
        {task && (
          <div className="flex items-center justify-between rounded-ctl bg-sunken px-4 py-3">
            <span className="font-semibold">{t("Hecha", "Done")}</span>
            <Toggle on={done} onChange={setDone} label={t("Hecha", "Done")} />
          </div>
        )}
      </form>
      {work?.course && <InMoodle work={work} onLeave={closeEditor} />}
      {task?.status_note && <p className="mt-4 text-[13px] text-muted">{t("Nota del organizador", "Organizer's note")}: {task.status_note}</p>}
    </Sheet>
  );
}

/** What the gradebook knows about this task. */
function InMoodle({ work: w, onLeave }: { work: CourseWork; onLeave: () => void }) {
  const { t, lang } = usePrefs();
  const need = neededText(w, t);
  const c = w.course!;
  const url = w.item?.item?.url;
  return (
    <section className="mt-6 rounded-[18px] border border-line bg-canvas p-4">
      <div className="flex items-center gap-2">
        <Dot color={c.color} />
        <a href={href("subjects", c.id)} onClick={onLeave} className="min-w-0 flex-1 truncate font-semibold underline-offset-4 hover:underline">{c.name}</a>
        <StatusPill a={c.a} />
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-3 text-sm">
        <div><dt className="text-[12.5px] text-muted">{t("En Moodle", "In Moodle")}</dt><dd className="font-semibold leading-snug">{w.state ? STATE[w.state][lang] : "–"}</dd></div>
        <div><dt className="text-[12.5px] text-muted">{t("Vale", "Worth")}</dt><dd className="font-semibold">{w.points != null ? `${points(w.points)} pts` : w.item?.weight ? `${points(w.item.weight * 100)} pts` : "–"}</dd></div>
        <div><dt className="text-[12.5px] text-muted">{t("Necesitas", "You need")}</dt><dd className="font-semibold">{need.value}</dd></div>
      </dl>
      {w.points != null && <p className="mt-2 text-[13px] leading-snug text-muted">{need.hint}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        {url && <LinkButton size="sm" kind="outline" icon={ArrowUpRight} href={url} target="_blank">{t("Abrir en Moodle", "Open in Moodle")}</LinkButton>}
        {w.points != null && !c.a.final && <LinkButton size="sm" kind="primary" icon={SlidersHorizontal} href={href("simulator", c.id, w.item?.id)} onClick={onLeave}>{t("Simular", "Simulate")}</LinkButton>}
        {w.state === "submitted" && <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-sage-ink"><CircleCheck className="h-4 w-4" />{t("Falta que la califiquen", "Waiting for a grade")}</span>}
      </div>
    </section>
  );
}
