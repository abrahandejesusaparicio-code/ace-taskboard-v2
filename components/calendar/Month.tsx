"use client";

import { useEffect, useState, type ReactNode } from "react";
import { DndContext, DragOverlay, PointerSensor, pointerWithin, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { Check, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useApp, type CourseWork } from "@/components/app/state";
import { Button, Card, cx, IconButton } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { addMonths, monthWeeks, parseISODate, sameDay, toISODate, today } from "@/lib/dateRange";
import { usePrefs } from "@/lib/prefs";
import { formatTime } from "@/lib/scheduleTime";
import { isSettled } from "@/lib/pulse/work.ts";
import { monthTitle, shortDate, weekday } from "@/lib/when.ts";
import { useAgenda } from "./agenda";
import DayPanel from "./DayPanel";
import { ClassBars, MarksKey } from "./NextClasses";

/** A whole month. Dragging a task to another day changes its date. */
export default function Month({ open }: { open: { day: string } | null }) {
  const { t, lang } = usePrefs();
  const { tasks, about } = useApp();
  const toast = useToast();
  const agenda = useAgenda();
  const now = today();
  const [month, setMonth] = useState(() => new Date(now.getFullYear(), now.getMonth(), 1));
  const [picked, setPicked] = useState(() => toISODate(now));
  const [moving, setMoving] = useState<CourseWork | null>(null);
  useEffect(() => {
    if (!open) return;
    const day = parseISODate(open.day)!;
    setMonth(new Date(day.getFullYear(), day.getMonth(), 1));
    setPicked(open.day);
  }, [open]);
  const weeks = monthWeeks(month.getFullYear(), month.getMonth());
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }));

  const go = (delta: number) => {
    const to = addMonths(month, delta);
    setMonth(to);
    setPicked(toISODate(to.getFullYear() === now.getFullYear() && to.getMonth() === now.getMonth() ? now : to));
  };
  const drop = ({ active, over }: DragEndEvent) => {
    setMoving(null);
    const task = tasks.tasks.find((x) => x.id === active.id);
    if (!task || !over) return;
    const to = over.id === "undated" ? null : String(over.id);
    if (to === task.due_date) return;
    tasks.setDueDate(task.id, to);
    // Without a date of its own, a Moodle activity keeps the one Moodle gives it.
    const moodle = to ? null : about(task).item?.dueAt;
    if (moodle) toast(t(`Quedó con la fecha de Moodle: ${shortDate(moodle, lang)}`, `Back to the date in Moodle: ${shortDate(moodle, lang)}`));
  };

  return (
    <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragStart={(e) => setMoving((e.active.data.current?.work as CourseWork) ?? null)} onDragEnd={drop} onDragCancel={() => setMoving(null)}>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start">
        <Card className="!p-3 sm:!p-5">
          <div className="mb-3 flex items-center gap-2 max-sm:px-1">
            <h2 className="flex-1 text-lg">{monthTitle(month, lang)}</h2>
            {!sameDay(month, new Date(now.getFullYear(), now.getMonth(), 1)) && <Button size="sm" onClick={() => (setMonth(new Date(now.getFullYear(), now.getMonth(), 1)), setPicked(toISODate(now)))}>{t("Hoy", "Today")}</Button>}
            <IconButton icon={ChevronLeft} label={t("Mes anterior", "Previous month")} onClick={() => go(-1)} className="border border-line" />
            <IconButton icon={ChevronRight} label={t("Mes siguiente", "Next month")} onClick={() => go(1)} className="border border-line" />
          </div>
          <div className="grid grid-cols-7 pb-1.5 text-[12px] text-muted">{weeks[0].map((d) => <span key={d.getDay()} className="px-2 max-md:text-center"><span className="md:hidden">{weekday(d, lang).slice(0, 1)}</span><span className="max-md:hidden">{weekday(d, lang, "short")}</span></span>)}</div>
          <div className="grid grid-cols-7 overflow-hidden rounded-[16px] border border-line bg-line [gap:1px]">
            {weeks.flat().map((d) => <Cell key={toISODate(d)} day={d} month={month} list={agenda.on(d)} on={picked === toISODate(d)} isToday={sameDay(d, now)} onPick={() => setPicked(toISODate(d))} />)}
          </div>
          <MarksKey />
          <p className="mt-3 text-[12.5px] text-muted max-md:hidden">{t("Arrastra una tarea a otro día para cambiar su fecha.", "Drag a task to another day to change its date.")}</p>
        </Card>
        <div className="space-y-5">
          <Card><DayPanel key={picked} day={parseISODate(picked)!} className="animate-fade" /></Card>
          <Undated list={agenda.undated} dragging={!!moving} />
        </div>
      </div>
      <DragOverlay dropAnimation={null}>{moving && <div className="w-[170px] rotate-1 rounded-lg border border-line bg-surface shadow-lift"><ChipBody work={moving} /></div>}</DragOverlay>
    </DndContext>
  );
}

function Cell({ day, month, list, on, isToday, onPick }: { day: Date; month: Date; list: CourseWork[]; on: boolean; isToday: boolean; onPick: () => void }) {
  const { t, lang } = usePrefs();
  const { classesOn, colorOf, create } = useApp();
  const iso = toISODate(day);
  const { setNodeRef, isOver } = useDroppable({ id: iso });
  const inside = day.getMonth() === month.getMonth();
  const classes = [...new Map(classesOn(day).map((e) => [e.course_code, e])).values()];
  const open = list.filter((w) => !isSettled(w));
  const max = list.length > 3 ? 2 : 3;
  // What is due goes first; the classes take the lines that are left, and those that don't fit stay as dots.
  const lines = Math.max(0, 3 - list.length);
  const written = classes.length > lines ? classes.slice(0, Math.max(0, lines - 1)) : classes;
  const rest = classes.slice(written.length);
  return (
    <div ref={setNodeRef} onClick={onPick} className={cx("group relative flex min-h-[58px] min-w-0 cursor-pointer flex-col bg-surface p-1 transition-colors md:min-h-[116px] md:p-1.5", !inside && "bg-canvas", isOver && "!bg-blue", on && "ring-2 ring-inset ring-ink/60")}>
      <div className="flex items-center gap-1 max-md:justify-center">
        <button type="button" aria-pressed={on} aria-label={`${weekday(day, lang)} ${day.getDate()}: ${t(`${classes.length} clases, ${open.length} entregas`, `${classes.length} classes, ${open.length} due`)}`} onClick={(e) => (e.stopPropagation(), onPick())} className={cx("grid h-7 w-7 place-items-center rounded-full text-[13px] font-semibold", isToday ? "bg-ink text-canvas" : inside ? "text-ink" : "text-muted")}>{day.getDate()}</button>
        <span aria-hidden className="flex gap-0.5 max-md:hidden">{rest.slice(0, 4).map((e) => <span key={e.id} title={e.course_name} className="h-1.5 w-1.5 rounded-full" style={{ background: colorOf(e.course_code) }} />)}</span>
        <button type="button" aria-label={t(`Agregar una tarea el ${day.getDate()}`, `Add a task on the ${day.getDate()}`)} onClick={(e) => (e.stopPropagation(), create({ due_date: iso }))} className="ml-auto grid h-7 w-7 place-items-center rounded-full text-muted opacity-0 hover:bg-sunken hover:text-ink focus-visible:opacity-100 group-hover:opacity-100 max-md:hidden"><Plus className="h-4 w-4" /></button>
      </div>
      <ClassBars codes={classes.map((e) => e.course_code)} className="mt-1 md:hidden" />
      <span aria-hidden className="mt-1 flex justify-center gap-1 md:hidden">{open.slice(0, 3).map((w) => <Mark key={w.key} work={w} />)}</span>
      <ul className="mt-1 hidden space-y-1 md:block">
        {list.slice(0, max).map((w) => <li key={w.key}><Chip work={w} roomy={list.length < 3} /></li>)}
        {list.length > max && <li><button type="button" onClick={(e) => (e.stopPropagation(), onPick())} className="plain px-1.5 text-[12px] font-semibold text-soft hover:underline">{t(`${list.length - max} más`, `${list.length - max} more`)}</button></li>}
        {written.map((e) => <li key={e.id} title={`${e.course_name}, ${formatTime(e.start_time)}`} className="flex min-w-0 items-center gap-1.5 px-1 text-[12px] leading-[1.35] text-soft"><span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: colorOf(e.course_code) }} /><span className="truncate">{e.course_name}</span></li>)}
      </ul>
    </div>
  );
}

const useColor = (w: CourseWork) => useApp().subjectOf(w)?.color ?? "rgb(var(--muted))";
const Mark = ({ work }: { work: CourseWork }) => <span className="h-1.5 w-1.5 rounded-full" style={{ background: useColor(work) }} />;

function ChipBody({ work: w, check, roomy }: { work: CourseWork; check?: ReactNode; roomy?: boolean }) {
  const color = useColor(w);
  return (
    <span className={cx("relative flex overflow-hidden rounded-lg py-1 pl-2 pr-1.5 text-[12.5px] leading-[1.3]", roomy ? "items-start" : "items-center")}>
      <span aria-hidden className={cx("absolute inset-0", isSettled(w) ? "opacity-10" : "opacity-20")} style={{ background: color }} />
      <span aria-hidden className="absolute inset-y-0 left-0 w-[3px]" style={{ background: color }} />
      {check}
      <span className={cx("relative min-w-0 font-medium", roomy ? "line-clamp-2 [overflow-wrap:anywhere]" : "truncate", isSettled(w) && "text-muted line-through")}>{w.title}</span>
    </span>
  );
}

function Chip({ work: w, roomy }: { work: CourseWork; roomy?: boolean }) {
  const { t } = usePrefs();
  const { show, complete } = useApp();
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: w.task?.id ?? w.key, data: { work: w }, disabled: !w.task });
  const open = () => show(w);
  const check = w.task && (
    <button type="button" role="checkbox" aria-checked={w.task.completed} aria-label={t(`Marcar hecha: ${w.title}`, `Mark as done: ${w.title}`)} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => (e.stopPropagation(), complete(w.task!, !w.task!.completed))} className="relative -my-1 -ml-1 mr-0.5 grid h-6 w-6 shrink-0 place-items-center">
      <span className={cx("grid h-3.5 w-3.5 place-items-center rounded-[4px] border-[1.5px]", w.task.completed ? "border-earned bg-earned text-surface" : "border-muted/60 text-transparent hover:border-ink")}><Check className="h-2.5 w-2.5" strokeWidth={4} /></span>
    </button>
  );
  return (
    <div ref={setNodeRef} {...listeners} title={w.title} className={cx("select-none", w.task && "cursor-grab", isDragging && "opacity-35")}>
      <div role="button" tabIndex={0} aria-label={w.title} onClick={(e) => (e.stopPropagation(), open())} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && e.target === e.currentTarget && (e.preventDefault(), e.stopPropagation(), open())} className="rounded-lg">
        <ChipBody work={w} check={check} roomy={roomy} />
      </div>
    </div>
  );
}

/** Tasks without a date: drag one onto a day, or drop one here to take its date away. */
function Undated({ list, dragging }: { list: CourseWork[]; dragging: boolean }) {
  const { t } = usePrefs();
  const { setNodeRef, isOver } = useDroppable({ id: "undated" });
  if (!list.length && !dragging) return null;
  return (
    <div ref={setNodeRef}>
      <Card className={cx("transition-colors", isOver && "!bg-blue")}>
        <h2 className="text-[15px]">{t("Sin fecha", "No date")} <span className="font-medium text-muted">{list.length || ""}</span></h2>
        <p className="mb-3 text-[13px] text-muted">{t("Arrástralas a un día.", "Drag them onto a day.")}</p>
        <ul className="space-y-1.5">{list.map((w) => <li key={w.key}><Chip work={w} roomy /></li>)}</ul>
      </Card>
    </div>
  );
}
