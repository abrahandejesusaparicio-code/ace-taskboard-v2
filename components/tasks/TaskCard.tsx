"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CircleCheck, GripVertical, Hourglass, Lock, Paperclip, Scale } from "lucide-react";
import { CheckBox, DueText, halfway, neededText } from "@/components/app/parts";
import { useApp, type CourseWork } from "@/components/app/state";
import { cx, Dot, IconButton, Pill } from "@/components/ui";
import { points } from "@/lib/grades/describe.ts";
import { useT } from "@/lib/prefs";
import { isSettled, onlyGrade } from "@/lib/pulse/work.ts";

/** What a card says. Shared by the board, the card being dragged and the list of done ones. */
export function CardBody({ work: w, grip }: { work: CourseWork; grip?: React.ReactNode }) {
  const { t } = useT();
  const { subjectOf, complete, show, assignmentOf, homework, unfinished } = useApp();
  const task = w.task!;
  const files = assignmentOf(w)?.submission?.files.length ?? 0;
  const half = unfinished(w);
  const pending = half && !task.completed ? halfway(half, t) : null;
  const subject = subjectOf(w);
  const handed = !task.completed && (w.state === "submitted" || w.state === "graded");
  const fresh = homework.unseen.some((x) => x.id === task.id);
  const need = neededText(w, t);
  return (
    <div className="flex items-start gap-3">
      <CheckBox on={task.completed} onChange={(on) => complete(task, on)} label={task.completed ? t(`Marcar pendiente: ${task.title}`, `Mark as not done: ${task.title}`) : t(`Marcar hecha: ${task.title}`, `Mark as done: ${task.title}`)} />
      <div className="min-w-0 flex-1 pt-0.5">
        <button type="button" onClick={() => show(w)} className={cx("plain block w-full text-left text-[15px] font-semibold leading-snug underline-offset-4 [overflow-wrap:anywhere] hover:underline", task.completed && "font-medium text-muted line-through")}>
          {task.title}
        </button>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
          {subject && <span className="inline-flex min-w-0 items-center gap-1.5"><Dot color={subject.color} className="h-2 w-2" /><span className="truncate">{subject.name}</span></span>}
          <DueText at={w.dueAt} done={isSettled(w)} />
          {files > 0 && <span className="inline-flex items-center gap-1" title={t("Archivos en tu entrega", "Files in your submission")}><Paperclip className="h-3.5 w-3.5" />{files}</span>}
        </p>
        {!task.completed && (fresh || w.points != null || handed || w.over || pending) && (
          <p className="mt-2 flex flex-wrap gap-1.5">
            {fresh && <Pill tone="lavender">{t("Nueva", "New")}</Pill>}
            {handed && (onlyGrade(w) ? <Pill tone="blue" icon={Hourglass}>{t("Esperando la nota", "Waiting for its grade")}</Pill> : <Pill tone="sage" icon={CircleCheck}>{w.state === "graded" ? t("Ya tiene nota", "Already graded") : t("Ya la entregaste", "Already handed in")}</Pill>)}
            {pending && <Pill tone={pending.tone} icon={pending.icon}>{pending.label}</Pill>}
            {w.over && !handed && <Pill icon={Lock}>{t("La materia ya cerró", "The course is over")}</Pill>}
            {w.points != null && <Pill icon={Scale} title={need.hint}>{points(w.points)} pts{w.needed != null && w.needed > 0 && w.needed <= 100 ? ` · ${t("necesitas", "need")} ${need.value}` : ""}</Pill>}
          </p>
        )}
        {task.status_note && !isSettled(w) && <p className="mt-1.5 truncate text-[12.5px] text-muted">↳ {task.status_note}</p>}
      </div>
      {grip}
    </div>
  );
}

const SHELL = "rounded-[18px] border border-line bg-surface p-3.5 pl-4 shadow-card";

export function TaskCard({ work, movable }: { work: CourseWork; movable: boolean }) {
  const { t } = useT();
  const task = work.task!;
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: task.id });
  // The pointer can grab the whole card; the keyboard uses the handle, so Enter on the
  // title still opens the task.
  const { onKeyDown, ...pointer } = (listeners ?? {}) as Record<string, React.EventHandler<React.SyntheticEvent>>;
  return (
    <li ref={setNodeRef} data-slide={task.id} style={{ transform: movable ? CSS.Transform.toString(transform) : undefined, transition }} {...pointer} className={cx(SHELL, "group touch-manipulation select-none transition-[border-color,opacity,box-shadow] duration-200 hover:border-muted/40 hover:shadow-lift", isDragging && "opacity-35")}>
      <CardBody
        work={work}
        grip={<IconButton ref={setActivatorNodeRef} icon={GripVertical} label={t("Mover (espacio para agarrar, flechas para mover)", "Move (space to pick up, arrows to move)")} {...attributes} onKeyDown={onKeyDown} className="-mr-2 -mt-1.5 h-8 w-8 cursor-grab opacity-0 focus-visible:opacity-100 group-hover:opacity-60 max-md:hidden" />}
      />
    </li>
  );
}

export const FloatingCard = ({ work }: { work: CourseWork }) => <div className={cx(SHELL, "rotate-2 scale-[1.03] animate-grow cursor-grabbing !shadow-lift")}><CardBody work={work} /></div>;
