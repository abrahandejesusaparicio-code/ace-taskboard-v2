"use client";

import { ArrowUpRight, CircleCheck, Lock, Plus } from "lucide-react";
import { CheckBox, ClassRow, PRIORITY } from "@/components/app/parts";
import { useApp, type CourseWork } from "@/components/app/state";
import { draftFor } from "@/components/tasks/draft";
import { Button, cx, Dot, Pill } from "@/components/ui";
import { sameDay, toISODate } from "@/lib/dateRange";
import { points } from "@/lib/grades/describe.ts";
import { usePrefs } from "@/lib/prefs";
import { isSettled } from "@/lib/pulse/work.ts";
import { clock, longDate } from "@/lib/when.ts";
import { useAgenda } from "./agenda";
import DayTimeline, { hoursOf } from "./DayTimeline";

/** One day in full: its classes on the clock and what is due. */
export default function DayPanel({ day, timeline, className }: { day: Date; timeline?: boolean; className?: string }) {
  const { t, lang } = usePrefs();
  const { now, classesOn, schedule, create } = useApp();
  const agenda = useAgenda();
  const classes = classesOn(day);
  const list = agenda.on(day);
  const isToday = sameDay(day, new Date(now));
  const open = list.filter((w) => !isSettled(w)).length;
  const minute = new Date(now).getHours() * 60 + new Date(now).getMinutes();
  const said = [
    classes.length > 0 && t(`${classes.length} ${classes.length === 1 ? "clase" : "clases"}`, `${classes.length} ${classes.length === 1 ? "class" : "classes"}`),
    open > 0 && t(`${open} ${open === 1 ? "entrega" : "entregas"}`, `${open} due`),
  ].filter(Boolean).join(", ");
  return (
    <section aria-live="polite" className={className}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg">{longDate(day, lang)}</h2>
          <p className="text-[13px] text-muted">{said || (list.length ? t("Todo listo", "All done") : t("Día libre: sin clases ni entregas", "Free day: no classes, nothing due"))}</p>
        </div>
        <Button size="sm" icon={Plus} onClick={() => create({ due_date: toISODate(day) })}>{t("Agregar", "Add")}</Button>
      </div>
      {timeline && classes.length > 0 && <div className="mt-4"><DayTimeline classes={classes} hours={hoursOf(schedule.entries)} minute={isToday ? minute : undefined} /></div>}
      <div className={cx("mt-4 grid gap-x-10 gap-y-5", timeline && classes.length > 0 && list.length > 0 && "lg:grid-cols-2")}>
        {classes.length > 0 && <ul className="space-y-0.5">{classes.map((e) => <ClassRow key={e.id} entry={e} day={day} narrow={!timeline} />)}</ul>}
        {list.length > 0 && <ul className="divide-y divide-line">{list.map((w) => <DueRow key={w.key} work={w} />)}</ul>}
      </div>
    </section>
  );
}

function DueRow({ work: w }: { work: CourseWork }) {
  const { t } = usePrefs();
  const { complete, edit, create, subjectOf } = useApp();
  const done = isSettled(w);
  const subject = subjectOf(w);
  const url = w.item?.item?.url;
  return (
    <li className="flex items-start gap-3 py-2.5">
      {w.task ? (
        <CheckBox on={w.task.completed} onChange={(on) => complete(w.task!, on)} label={t(`Marcar hecha: ${w.title}`, `Mark as done: ${w.title}`)} color={PRIORITY[w.task.priority].color} />
      ) : (
        <button type="button" onClick={() => create(draftFor(w))} aria-label={t(`Agregar al tablero: ${w.title}`, `Add to the board: ${w.title}`)} title={t("Agregar al tablero", "Add to the board")} className="-m-1 grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted hover:bg-sunken hover:text-ink"><span className="grid h-[22px] w-[22px] place-items-center rounded-full border border-dashed border-muted/60"><Plus className="h-3.5 w-3.5" /></span></button>
      )}
      <div className="min-w-0 flex-1 pt-0.5">
        <button type="button" onClick={() => (w.task ? edit(w.task) : create(draftFor(w)))} className={cx("text-left font-semibold leading-snug underline-offset-4 [overflow-wrap:anywhere] hover:underline", w.task?.completed && "font-medium text-muted line-through")}>{w.title}</button>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-muted">
          {subject && <span className="inline-flex items-center gap-1.5"><Dot color={subject.color} className="h-2 w-2" />{subject.name}</span>}
          <span>{clock(w.dueAt!)}</span>
          {!done && w.points != null && <span>{points(w.points)} pts</span>}
          {done && !w.task?.completed && (w.state === "graded" || w.state === "submitted" ? <Pill tone="sage" icon={CircleCheck}>{w.state === "graded" ? t("Ya tiene nota", "Already graded") : t("Entregada", "Handed in")}</Pill> : <Pill icon={Lock}>{t("La materia ya cerró", "The course is over")}</Pill>)}
        </p>
      </div>
      {url && !done && <a href={url} target="_blank" rel="noopener noreferrer" aria-label={t(`Abrir ${w.title} en Moodle`, `Open ${w.title} in Moodle`)} title="Moodle" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted hover:bg-sunken hover:text-ink"><ArrowUpRight className="h-4 w-4" /></a>}
    </li>
  );
}
