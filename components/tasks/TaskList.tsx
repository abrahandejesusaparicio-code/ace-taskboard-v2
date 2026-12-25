"use client";

import { ArrowUpRight, CheckCircle2, Plus, SlidersHorizontal } from "lucide-react";
import { CheckBox, DueText, neededText, PRIORITY, reason } from "@/components/app/parts";
import { useApp, type CourseWork } from "@/components/app/state";
import { Card, cx, Dot, Empty, Pill } from "@/components/ui";
import { BUCKETS, bucketOf, type Bucket, type Sort } from "@/lib/board.ts";
import { points } from "@/lib/grades/describe.ts";
import { useSlide } from "@/lib/motion";
import { useT } from "@/lib/prefs";
import { href } from "@/lib/route";

/** Everything in one order, with what each thing is worth next to it. */
export default function TaskList({ work, sort }: { work: CourseWork[]; sort: Sort }) {
  const { t } = useT();
  const { now } = useApp();
  const list = useSlide<HTMLDivElement>();
  if (!work.length) return <Card className="!p-0"><Empty icon={CheckCircle2} title={t("Nada pendiente", "Nothing pending")} /></Card>;
  const NAME: Record<Bucket, string> = { late: t("Vencidas", "Overdue"), soon: t("Hoy y mañana", "Today and tomorrow"), week: t("Esta semana", "This week"), later: t("Más adelante", "Later"), undated: t("Sin fecha", "No date") };
  // Moodle's own work arrives separately, so the chosen order is applied to both together.
  const ordered = [...work].sort((a, b) =>
    sort === "weight" ? (b.points ?? -1) - (a.points ?? -1) : sort === "impact" ? b.rank.score - a.rank.score : sort === "due" ? (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity) : 0,
  );
  const groups = sort === "due" ? BUCKETS.map((b) => ({ name: NAME[b], list: ordered.filter((w) => bucketOf(w.dueAt, now) === b) })) : [{ name: null, list: ordered }];
  return (
    <Card className="!py-3 sm:!px-6">
      <div ref={list}>
      <div aria-hidden className="hidden grid-cols-[36px_minmax(0,1fr)_170px_70px_110px_40px] gap-4 px-1 pb-2 pt-1 text-[12.5px] text-muted lg:grid">
        <span /><span>{t("Tarea", "Task")}</span><span>{t("Entrega", "Due")}</span><span className="text-right">{t("Vale", "Worth")}</span><span className="text-right">{t("Necesitas", "You need")}</span><span />
      </div>
      {groups.map((g) => !!g.list.length && (
        <section key={g.name ?? "all"} className="lg:[&:first-of-type]:border-t lg:[&:first-of-type]:border-line">
          {g.name && <h2 className="px-1 pb-1 pt-4 text-[13px] text-muted">{g.name}</h2>}
          <ul className="divide-y divide-line">{g.list.map((w) => <Row key={w.key} work={w} />)}</ul>
        </section>
      ))}
      </div>
    </Card>
  );
}

function Row({ work: w }: { work: CourseWork }) {
  const { t, lang } = useT();
  const { complete, show, assignmentOf, toBoard, subjectOf, unfinished } = useApp();
  const why = reason(w, unfinished(w), t);
  const need = neededText(w, t);
  const url = w.item?.item?.url;
  const subject = subjectOf(w);
  return (
    <li data-slide={w.key} className="grid grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-1 py-3 lg:grid-cols-[36px_minmax(0,1fr)_170px_70px_110px_40px] lg:gap-x-4">
      {w.task ? (
        <CheckBox on={w.task.completed} onChange={(on) => complete(w.task!, on)} label={t(`Marcar hecha: ${w.title}`, `Mark as done: ${w.title}`)} color={PRIORITY[w.task.priority].color} className="self-start lg:self-center" />
      ) : (
        <button type="button" onClick={() => toBoard(w)} title={t("Agregar al tablero", "Add to the board")} aria-label={t(`Agregar al tablero: ${w.title}`, `Add to the board: ${w.title}`)} className="grid h-7 w-7 place-items-center self-start rounded-full border border-dashed border-muted/60 text-muted hover:border-ink hover:text-ink lg:self-center"><Plus className="h-4 w-4" /></button>
      )}
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {w.task || assignmentOf(w) ? <button type="button" onClick={() => show(w)} className="plain text-left font-semibold leading-snug underline-offset-4 [overflow-wrap:anywhere] hover:underline">{w.title}</button> : <span className="font-semibold leading-snug">{w.title}</span>}
          {why && <Pill tone={why.tone} icon={why.icon}>{why.label}</Pill>}
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-[13px] text-muted">
          {subject && <span className="inline-flex items-center gap-1.5"><Dot color={subject.color} className="h-2 w-2" />{subject.name}</span>}
          {w.task ? <span className="lg:hidden">{PRIORITY[w.task.priority][lang]}</span> : <span>{t("Solo en Moodle", "Only in Moodle")}</span>}
        </p>
        <p className="mt-1 flex flex-wrap gap-x-3 text-[13px] text-soft lg:hidden"><DueText at={w.dueAt} />{w.points != null && <span>{points(w.points)} pts</span>}</p>
      </div>
      <span className="text-[13.5px] max-lg:hidden"><DueText at={w.dueAt} />{w.dueAt == null && <span className="text-muted">–</span>}</span>
      <span className={cx("text-right font-semibold tabular-nums max-lg:hidden", w.points == null && "text-muted")}>{w.points == null ? "–" : points(w.points)}</span>
      <span title={need.hint} className={cx("text-right font-semibold tabular-nums max-lg:hidden", w.needed == null && "text-muted")}>{need.value}</span>
      <span className="flex justify-end">
        {w.course && w.points != null ? (
          <a href={href("simulator", w.course.id, w.item?.id)} aria-label={t(`Simular ${w.course.name}`, `Simulate ${w.course.name}`)} title={t("Simular", "Simulate")} className="tap grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-lavender hover:text-lavender-ink"><SlidersHorizontal className="h-4 w-4" /></a>
        ) : url ? (
          <a href={url} target="_blank" rel="noopener noreferrer" aria-label={t("Abrir en Moodle", "Open in Moodle")} title="Moodle" className="tap grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-sunken hover:text-ink"><ArrowUpRight className="h-4 w-4" /></a>
        ) : null}
      </span>
    </li>
  );
}
