"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { closestCorners, DndContext, DragOverlay, KeyboardSensor, PointerSensor, TouchSensor, useDroppable, useSensor, useSensors, type DragEndEvent, type DragOverEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { ArrowDownWideNarrow, CheckCheck, Columns3, List, ListFilter, Plus, SearchX, Sparkles } from "lucide-react";
import { PRIORITY, SubjectSelect } from "@/components/app/parts";
import { useApp, type CourseWork } from "@/components/app/state";
import { useUi } from "@/components/app/ui-state";
import { Button, Card, ConfirmButton, cx, Disclosure, Dot, Empty, IconButton, Segmented, type Icon } from "@/components/ui";
import { askToSignIn } from "@/lib/account/account";
import { NO_SESSION } from "@/lib/account/guard.ts";
import { sorter, SORTS, type Sort } from "@/lib/board.ts";
import { useSlide } from "@/lib/motion";
import { usePrefs } from "@/lib/prefs";
import { fold } from "@/lib/pulse/link.ts";
import { isAt, isSettled, STAGES, type Stage } from "@/lib/pulse/work.ts";
import { PRIORITIES, type Priority } from "@/lib/types";
import { CardBody, FloatingCard, TaskCard } from "./TaskCard";
import TaskList from "./TaskList";

type Columns = Record<Priority, string[]>;
const holding = (cols: Columns, id: string) => (id.startsWith("col-") ? (id.slice(4) as Priority) : (PRIORITIES.find((p) => cols[p].includes(id)) ?? null));

export default function Board() {
  const { t, lang, set, ...prefs } = usePrefs();
  const { tasks, about, move, work, subjectOf, completeAll } = useApp();
  const { query, setQuery } = useUi();
  const [priority, setPriority] = useState<Priority | "all">("all");
  const [subject, setSubject] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage | "any">("any");
  const sort = SORTS.includes(prefs.sort as Sort) ? (prefs.sort as Sort) : "mine";
  const view = prefs.boardView === "list" ? "list" : "columns";

  const items = useMemo(() => new Map(tasks.tasks.map((x) => [x.id, about(x)])), [tasks.tasks, about]);
  const found = useMemo(() => {
    const q = fold(query);
    const says = (w: CourseWork) => fold(`${w.title} ${w.task!.status_note ?? ""} ${subjectOf(w)?.name ?? ""}`);
    return [...items.values()].filter((w) => (!subject || subjectOf(w)?.id === subject) && (!q || says(w).includes(q)) && (stage === "any" || isAt(stage, w)));
  }, [items, query, subject, subjectOf, stage]);
  const shown = useMemo(() => {
    const by = sorter(sort, (x) => ({ points: items.get(x.id)!.points, score: items.get(x.id)!.rank.score }));
    return found.filter((w) => priority === "all" || w.task!.priority === priority).sort((a, b) => by(a.task!, b.task!));
  }, [found, priority, sort, items]);
  const open = shown.filter((w) => !w.task!.completed);
  const done = shown.filter((w) => w.task!.completed);
  const count = (p: Priority | "all") => found.filter((w) => !w.task!.completed && (p === "all" || w.task!.priority === p)).length;
  const finished = [...items.values()].filter((w) => !w.task!.completed && isSettled(w)).map((w) => w.task!);
  // Moodle work that isn't on the board only shows in the list, where it can be added.
  const offBoard = view === "list" && priority === "all" && !subject && !query ? work.filter((w) => !w.task && (stage === "any" || isAt(stage, w))) : [];
  const searching = !!query || stage !== "any";
  const whole = !searching && !subject && priority === "all";
  const STAGE: Record<Stage | "any", string> = { any: t("Cualquier estado", "Any status"), todo: t("Por entregar", "To hand in"), action: t("Piden algo de ti", "Need something from you"), draft: t("Borradores", "Drafts"), submitted: t("Entregadas, sin nota", "Handed in, no grade"), graded: t("Calificadas", "Graded"), closed: t("Cerradas sin entrega", "Closed, not handed in") };
  const SORT: Record<Sort, string> = { mine: t("Mi orden", "My order"), due: t("Fecha de entrega", "Due date"), weight: t("Peso en la nota", "Weight in the grade"), impact: t("Qué conviene más", "What helps most") };

  if (!tasks.tasks.length && !tasks.loading) {
    return <Card className="!p-0"><Empty icon={Sparkles} title={t("Tu tablero está vacío", "Your board is empty")}>{t("Sincroniza con Moodle para traer tus entregas o escribe la primera.", "Sync with Moodle to bring in your assignments or write the first one.")}</Empty></Card>;
  }
  return (
    <>
      {tasks.error && <p role="alert" className="mb-4 rounded-ctl bg-peach px-4 py-2.5 text-[13px] text-peach-ink">{tasks.error === NO_SESSION ? t("Tu sesión terminó; esta es la última copia del tablero.", "Your session ended; this is the last copy of the board.") : t("No se pudo leer el tablero; esta es la última copia.", "The board couldn't be read; this is the last copy.")} <button type="button" onClick={() => (tasks.error === NO_SESSION ? askToSignIn() : tasks.refresh())} className="plain font-semibold underline underline-offset-4">{tasks.error === NO_SESSION ? t("Entrar", "Sign in") : t("Reintentar", "Try again")}</button></p>}
      <div className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-2.5">
        <Segmented<Priority | "all">
          className="max-sm:w-full max-sm:[&>*]:flex-1 max-sm:[&>*]:px-2"
          label={t("Prioridad", "Priority")}
          value={priority}
          onChange={setPriority}
          options={(["all", ...PRIORITIES] as const).map((p) => ({ value: p, label: <>{p === "all" ? t("Todas", "All") : PRIORITY[p][lang]} <span className="font-medium">{count(p)}</span></> }))}
        />
        <SubjectSelect value={subject} onChange={setSubject} none={t("Todas las materias", "All subjects")} label={t("Filtrar por materia", "Filter by subject")} className="h-10 !rounded-full !py-0 text-[13px] font-semibold max-sm:min-w-0 max-sm:flex-1 max-sm:basis-0 sm:!w-auto sm:max-w-[220px]" />
        <Choice icon={ListFilter} label={t("Filtrar por estado en Moodle", "Filter by status in Moodle")} value={stage} on={stage !== "any"} onChange={(v) => setStage(v as Stage | "any")} options={["any", ...STAGES].map((s) => [s, STAGE[s as Stage]])} />
        <div className="flex items-center gap-2 sm:ml-auto">
          <Choice icon={ArrowDownWideNarrow} label={t("Ordenar por", "Sort by")} value={sort} on={sort !== "mine"} onChange={(v) => set({ sort: v })} options={SORTS.map((s) => [s, SORT[s]])} />
          <IconButton icon={view === "list" ? Columns3 : List} label={view === "list" ? t("Ver en columnas", "Show as columns") : t("Ver en lista", "Show as a list")} onClick={() => set({ boardView: view === "list" ? "columns" : "list" })} className="!h-10 !w-10 border border-line bg-surface sm:hidden" />
          <div className="flex shrink-0 gap-1 rounded-full bg-sunken p-1 max-sm:hidden">
            <IconButton icon={Columns3} label={t("Ver en columnas", "Show as columns")} aria-pressed={view === "columns"} active={view === "columns"} onClick={() => set({ boardView: "columns" })} className="!h-8 !w-8" />
            <IconButton icon={List} label={t("Ver en lista", "Show as a list")} aria-pressed={view === "list"} active={view === "list"} onClick={() => set({ boardView: "list" })} className="!h-8 !w-8" />
          </div>
        </div>
      </div>
      {finished.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-card bg-sage px-5 py-3 text-sage-ink">
          <CheckCheck className="h-5 w-5 shrink-0" />
          <p className="min-w-0 flex-1 basis-60 text-sm leading-snug">{finished.length === 1 ? t("1 tarea ya no tiene nada que entregar: está entregada o calificada, o su materia cerró.", "1 task has nothing left to hand in: it was submitted or graded, or its course is over.") : t(`${finished.length} tareas ya no tienen nada que entregar: están entregadas o calificadas, o su materia cerró.`, `${finished.length} tasks have nothing left to hand in: they were submitted or graded, or their course is over.`)}</p>
          <Button size="sm" kind="primary" onClick={() => completeAll(finished)}>{finished.length === 1 ? t("Marcarla hecha", "Mark it done") : t("Marcarlas hechas", "Mark them done")}</Button>
        </div>
      )}
      {searching && !shown.length && !offBoard.length ? (
        <Card className="!p-0"><Empty icon={SearchX} title={query ? t(`Nada con “${query}”`, `Nothing matches “${query}”`) : t("Nada en ese estado", "Nothing with that status")} action={<Button onClick={() => (setQuery(""), setStage("any"))}>{t("Ver todas", "Show all")}</Button>} /></Card>
      ) : searching && !open.length && !offBoard.length ? null : view === "list" ? (
        <TaskList work={[...open, ...offBoard]} sort={sort} />
      ) : (
        <ColumnsView open={open} items={items} manual={sort === "mine"} only={priority === "all" ? null : priority} subject={subject} onMove={(id, to, before) => move(items.get(id)!.task!, to, before)} />
      )}
      {done.length > 0 && (
        <Disclosure key={stage} open={stage !== "any"} className="mt-7" title={<span className="font-semibold">{t("Hechas", "Done")} <span className="font-medium text-muted">{done.length}</span></span>}>
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{done.map((w) => <li key={w.key} className="rounded-[18px] border border-line bg-surface/60 p-3.5 pl-4"><CardBody work={w} /></li>)}</ul>
          {whole && <ConfirmButton className="mt-3" size="sm" ask={t("¿Borrarlas todas?", "Delete all of them?")} onConfirm={() => tasks.clearCompleted()}>{t("Borrar todas las hechas", "Delete all done tasks")}</ConfirmButton>}
        </Disclosure>
      )}
    </>
  );
}

/** A list to choose from. A phone has no room for the text, so there it is an icon: dark when something is chosen. */
function Choice({ icon: I, label, value, on, options, onChange }: { icon: Icon; label: string; value: string; on: boolean; options: [value: string, name: string][]; onChange: (v: string) => void }) {
  return (
    <label title={label} className={cx("relative flex items-center gap-2 text-[13px] text-muted max-sm:h-10 max-sm:w-10 max-sm:justify-center max-sm:rounded-full max-sm:border max-sm:focus-within:ring-2 max-sm:focus-within:ring-ink", on ? "max-sm:border-ink max-sm:bg-ink max-sm:text-canvas" : "max-sm:border-line max-sm:bg-surface")}>
      <I className="h-4 w-4" />
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="field h-10 cursor-pointer !rounded-full !py-0 text-[13px] font-semibold max-sm:absolute max-sm:inset-0 max-sm:opacity-0 sm:!w-auto">
        {options.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
      </select>
    </label>
  );
}

function ColumnsView({ open, items, manual, only, subject, onMove }: { open: CourseWork[]; items: Map<string, CourseWork>; manual: boolean; only: Priority | null; subject: string | null; onMove: (id: string, to: Priority, before: string | null) => void }) {
  const fromTasks = useMemo(() => Object.fromEntries(PRIORITIES.map((p) => [p, open.filter((w) => w.task!.priority === p).map((w) => w.task!.id)])) as Columns, [open]);
  const [cols, setCols] = useState(fromTasks);
  const [active, setActive] = useState<string | null>(null);
  // Follow the data, except while a card is in the air.
  useEffect(() => {
    if (!active) setCols(fromTasks);
  }, [fromTasks, active]);
  // The cards close the gap one leaves. Not around a drag, which moves them itself.
  const dropped = useRef(0);
  const list = useSlide<HTMLDivElement>(!!active || Date.now() - dropped.current < 400);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const over = ({ active: a, over: o }: DragOverEvent) => {
    if (!o) return;
    const [id, target] = [String(a.id), String(o.id)];
    const from = holding(cols, id);
    const to = holding(cols, target);
    if (!from || !to || from === to) return;
    setCols((was) => {
      const rest = was[to].filter((x) => x !== id);
      const at = rest.indexOf(target);
      return { ...was, [from]: was[from].filter((x) => x !== id), [to]: [...rest.slice(0, at < 0 ? rest.length : at), id, ...rest.slice(at < 0 ? rest.length : at)] };
    });
  };
  const end = ({ active: a, over: o }: DragEndEvent) => {
    setActive(null);
    dropped.current = Date.now();
    const id = String(a.id);
    const to = o && holding(cols, id);
    const was = holding(fromTasks, id);
    if (!o || !to || !was) return setCols(fromTasks);
    let list = cols[to];
    const target = String(o.id);
    if (list.includes(target)) list = arrayMove(list, list.indexOf(id), list.indexOf(target));
    if (!manual) {
      // The order is computed: only the column a card belongs to can change.
      if (to !== was) onMove(id, to, null);
      return;
    }
    if (to === was && list.join() === fromTasks[to].join()) return;
    setCols({ ...cols, [to]: list });
    onMove(id, to, list[list.indexOf(id) + 1] ?? null);
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={(e) => setActive(String(e.active.id))} onDragOver={over} onDragEnd={end} onDragCancel={() => ((dropped.current = Date.now()), setActive(null), setCols(fromTasks))}>
      <div ref={list} className={cx("cascade grid items-start gap-5", !only && "md:grid-cols-3")}>
        {(only ? [only] : PRIORITIES).map((p) => <Column key={p} priority={p} ids={cols[p]} items={items} manual={manual} subject={subject} wide={!!only} />)}
      </div>
      <DragOverlay>{active && items.get(active) ? <FloatingCard work={items.get(active)!} /> : null}</DragOverlay>
    </DndContext>
  );
}

function Column({ priority: p, ids, items, manual, subject, wide }: { priority: Priority; ids: string[]; items: Map<string, CourseWork>; manual: boolean; subject: string | null; wide: boolean }) {
  const { t, lang } = usePrefs();
  const { setNodeRef, isOver } = useDroppable({ id: `col-${p}` });
  return (
    <section aria-label={`${t("Prioridad", "Priority")}: ${PRIORITY[p][lang]}`} className={cx("rounded-card bg-sunken/60 p-3 transition-colors", isOver && "bg-sunken")}>
      <h2 className="mb-3 flex items-center gap-2 px-2 pt-1 text-base"><Dot color={PRIORITY[p].color} className="h-3 w-3" />{PRIORITY[p][lang]}<span className="ml-auto text-[13px] font-medium text-muted">{ids.length}</span></h2>
      <div ref={setNodeRef}>
        <SortableContext items={ids} strategy={manual ? verticalListSortingStrategy : () => null}>
          <ul className={cx("grid gap-2.5", wide && "md:grid-cols-2 xl:grid-cols-3")}>
            {ids.map((id) => items.get(id)?.task && <TaskCard key={items.get(id)!.task!.client_key ?? id} work={items.get(id)!} movable={manual} />)}
          </ul>
        </SortableContext>
        {!ids.length && <p className="rounded-[18px] border border-dashed border-muted/40 px-4 py-6 text-center text-[13px] text-muted">{t("Nada aquí. Arrastra una tarea o escribe una.", "Nothing here. Drag a task in or write one.")}</p>}
        <QuickAdd priority={p} subject={subject} />
      </div>
    </section>
  );
}

/** One line to add a task. Subject and date stay put, to write several of the same class. */
function QuickAdd({ priority, subject: filtered }: { priority: Priority; subject: string | null }) {
  const { t } = usePrefs();
  const { tasks } = useApp();
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState<string | null>(null);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  useEffect(() => setSubject(filtered), [filtered]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    tasks.addTask(title, priority, { subject_id: subject, due_date: date || null, due_time: (date && time) || null });
    setTitle("");
  };
  return (
    <form onSubmit={submit} className="mt-2.5">
      <div className="relative">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("Añadir tarea…", "Add a task…")} aria-label={t("Añadir tarea", "Add a task")} className="field !rounded-[14px] border-transparent !bg-transparent pr-11 hover:!bg-surface/70 focus:!bg-surface" />
        <button type="submit" disabled={!title.trim()} aria-label={t("Añadir", "Add")} className="absolute right-1.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-muted transition enabled:bg-ink enabled:text-canvas"><Plus className="h-4 w-4" strokeWidth={2.4} /></button>
      </div>
      {title.trim() && (
        <div className="mt-2 flex animate-fade flex-wrap gap-2">
          <SubjectSelect value={subject} onChange={setSubject} none={t("Sin materia", "No subject")} label={t("Materia", "Subject")} className="min-w-[8rem] flex-1 !py-1.5 text-[13px]" />
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label={t("Fecha", "Date")} className="field !w-auto !py-1.5 text-[13px]" />
          {date && <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label={t("Hora", "Time")} className="field !w-auto !py-1.5 text-[13px]" />}
        </div>
      )}
    </form>
  );
}
