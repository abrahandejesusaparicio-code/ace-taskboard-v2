"use client";

// Pieces that several screens show the same way.

import { ChangeMark } from "@/components/calendar/changes";
import { ArrowUpRight, Check, CircleAlert, Clock, Paperclip, PenLine, RotateCcw, Scale, SlidersHorizontal } from "lucide-react";
import { Button, cx, Dot, LinkButton, Pill, type Icon, type Tone } from "@/components/ui";
import { grade, needed, points } from "@/lib/grades/describe.ts";
import { burst } from "@/lib/motion";
import { useT } from "@/lib/prefs";
import { href } from "@/lib/route";
import { dueText } from "@/lib/when.ts";
import { sameDay } from "@/lib/dateRange";
import type { ScheduleEntry } from "@/lib/scheduleTypes";
import { formatDuration, formatTime, timeToMinutes } from "@/lib/scheduleTime";
import type { Priority } from "@/lib/types";
import { useApp, type Course, type CourseWork } from "./state";

type T = (es: string, en: string) => string;

/** "Cálculo Integral" → "CI"; one-word names keep their first two letters. */
export function initials(name: string) {
  const words = name.split(/\s+/).filter((w) => w.length > 2 || /^[IVX]+$/.test(w));
  const main = words.filter((w) => !/^[IVX]+$/.test(w));
  return (main.length > 1 ? main[0][0] + main[1][0] : (main[0] ?? name).slice(0, 2)).toUpperCase();
}

export function CourseTile({ course, size = 42 }: { course: Pick<Course, "name" | "color">; size?: number }) {
  return (
    <span aria-hidden className="relative grid shrink-0 place-items-center overflow-hidden rounded-ctl text-[13px] font-bold text-ink" style={{ width: size, height: size }}>
      <span className="absolute inset-0 opacity-25" style={{ background: course.color }} />
      <span className="absolute inset-x-0 bottom-0 h-[3px]" style={{ background: course.color }} />
      <span className="relative">{initials(course.name)}</span>
    </span>
  );
}

export const PRIORITY: Record<Priority, { es: string; en: string; color: string }> = {
  high: { es: "Alta", en: "High", color: "rgb(var(--scale-low))" },
  medium: { es: "Media", en: "Medium", color: "rgb(var(--scale-mid))" },
  low: { es: "Baja", en: "Low", color: "rgb(var(--scale-high))" },
};

export function CheckBox({ on, onChange, label, color, className }: { on: boolean; onChange: (on: boolean) => void; label: string; color?: string; className?: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} aria-label={label} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => (e.stopPropagation(), !on && burst(e.currentTarget), onChange(!on))} className={cx("group/check -m-1.5 grid h-9 w-9 shrink-0 place-items-center rounded-full [--give:0.82]", className)}>
      <span className={cx("grid h-[22px] w-[22px] place-items-center rounded-[7px] border-2 transition duration-150", on ? "border-earned bg-earned text-surface" : "border-muted/45 text-transparent group-hover/check:border-ink/60 group-hover/check:text-muted")} style={!on && color ? { borderColor: color } : undefined}>
        <Check className="h-3.5 w-3.5" strokeWidth={3.2} />
      </span>
    </button>
  );
}

export function SubjectSelect({ value, onChange, none, label, className }: { value: string | null; onChange: (id: string | null) => void; none: string; label: string; className?: string }) {
  const { subjects } = useApp();
  return (
    <select aria-label={label} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} className={cx("field cursor-pointer", className)}>
      <option value="">{none}</option>
      {subjects.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
    </select>
  );
}

/** Late, near or simply a date. */
export function DueText({ at, done, className }: { at: number | null; done?: boolean; className?: string }) {
  const { lang } = useT();
  const { now } = useApp();
  if (at == null) return null;
  const late = !done && at < now;
  const soon = !done && !late && at - now < 2 * 86_400_000;
  return (
    <span className={cx("inline-flex items-center gap-1 whitespace-nowrap", late ? "font-semibold text-terracotta-ink" : soon ? "font-semibold text-peach-ink" : "", className)}>
      {late ? <CircleAlert className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
      <span className="first-letter:uppercase">{dueText(at, lang, now)}</span>
    </span>
  );
}

/** What stands out about something, in two words. Work left halfway matters more than why it is on top. */
export function reason(w: CourseWork, half: Halfway | null, t: T): { label: string; tone: Tone; icon: Icon } | null {
  if (half) return halfway(half, t);
  switch (w.rank.because) {
    case "overdue": return { label: t("Vencida", "Overdue"), tone: "terracotta", icon: CircleAlert };
    case "due": return w.rank.urgency >= 0.55 ? { label: t("Vence pronto", "Due soon"), tone: "peach", icon: Clock } : null;
    case "points": return { label: t("Pesa mucho", "High weight"), tone: "blue", icon: Scale };
    case "risk": return { label: t("Materia en riesgo", "Course at risk"), tone: "peach", icon: CircleAlert };
    default: return null;
  }
}

/** Files chosen here and not sent, a draft in Moodle, or another attempt. */
export type Halfway = "waiting" | "draft" | "reopened";
export function halfway(as: Halfway, t: T): { label: string; tone: Tone; icon: Icon } {
  switch (as) {
    case "waiting": return { label: t("Archivos sin enviar", "Files not sent"), tone: "peach", icon: Paperclip };
    case "draft": return { label: t("Borrador sin enviar", "Draft, not sent"), tone: "peach", icon: PenLine };
    case "reopened": return { label: t("Abierta otra vez", "Open again"), tone: "peach", icon: RotateCcw };
  }
}

/**
 * The score one activity needs if everything else goes as usual. When not even a 100 here
 * is enough, what helps is the average needed over everything that is left.
 */
export function neededText(w: Pick<CourseWork, "needed" | "course">, t: T): { value: string; hint: string } {
  const aim = w.course?.a.aim;
  const goal = aim && aim.target !== w.course!.a.target ? t(`la reválida (${grade(aim.target)})`, `the reválida (${grade(aim.target)})`) : grade(aim?.target ?? 71);
  if (w.needed == null) return { value: "–", hint: t("Falta saber cuánto vale", "Its weight isn't known yet") };
  if (w.needed <= 0) return { value: "0", hint: t(`Llegas a ${goal} aunque aquí saques 0, si en lo demás sacas tu promedio.`, `You reach ${goal} even with a 0 here, if the rest matches your average.`) };
  if (w.needed <= 100) return { value: needed(w.needed), hint: t(`Para llegar a ${goal}, si en lo demás sacas tu promedio.`, `To reach ${goal}, if the rest matches your average.`) };
  const all = aim?.required;
  return all != null && all <= 100
    ? { value: t(`${needed(all)} en todo`, `${needed(all)} on all`), hint: t(`Un 100 aquí no alcanza solo: para ${goal} necesitas ${needed(all)} de promedio en todo lo que falta.`, `A 100 here isn't enough by itself: ${goal} takes an average of ${needed(all)} on everything left.`) }
    : { value: t("Más de 100", "Over 100"), hint: t(`Ni con 100 llegas a ${goal}.`, `Not even 100 reaches ${goal}.`) };
}

export function WorkCard({ work: w, className }: { work: CourseWork; className?: string }) {
  const { t, lang } = useT();
  const { now, complete, show, assignmentOf, subjectOf, unfinished } = useApp();
  const subject = subjectOf(w);
  const why = reason(w, unfinished(w), t);
  const url = w.item?.item?.url;
  const need = neededText(w, t);
  return (
    <article data-slide={w.key} className={cx("rises rounded-card border border-line bg-surface p-5 shadow-card", className)}>
      <div className="flex items-center gap-2">
        {subject && <Dot color={subject.color} />}
        <p className="min-w-0 flex-1 truncate text-[13px] text-muted">{subject?.name ?? t("Sin materia", "No subject")}</p>
        {why && <Pill tone={why.tone} icon={why.icon}>{why.label}</Pill>}
      </div>
      <h3 className="mt-2 text-base leading-snug">
        {w.task || assignmentOf(w) ? <button type="button" onClick={() => show(w)} className="plain text-left underline-offset-4 hover:underline">{w.title}</button> : w.title}
      </h3>
      <dl className={cx("mt-3 grid gap-3 border-t border-line pt-3 text-sm", w.points != null && "grid-cols-[1.4fr_1fr_1fr]")}>
        <div className="min-w-0"><dt className="text-[12.5px] text-muted">{t("Entrega", "Due")}</dt><dd className="font-semibold leading-snug first-letter:uppercase">{w.dueAt ? dueText(w.dueAt, lang, now) : t("Sin fecha", "No date")}</dd></div>
        {w.points != null && <><div><dt className="text-[12.5px] text-muted">{t("Vale", "Worth")}</dt><dd className="font-semibold leading-snug">{points(w.points)} pts</dd></div>
        <div title={need.hint}><dt className="text-[12.5px] text-muted">{t("Necesitas", "You need")}</dt><dd className="font-semibold leading-snug">{need.value}</dd></div></>}
      </dl>
      <div className="mt-4 flex items-center gap-2">
        {w.task && <Button size="sm" icon={Check} onClick={(e) => (burst(e.currentTarget), complete(w.task!, true))}>{t("Hecha", "Done")}</Button>}
        {url && <LinkButton size="sm" kind="ghost" icon={ArrowUpRight} href={url} target="_blank">Moodle</LinkButton>}
        {w.course && w.points != null && <LinkButton size="sm" kind="primary" icon={SlidersHorizontal} href={href("simulator", w.course.id, w.item?.id)} className="ml-auto">{t("Simular", "Simulate")}</LinkButton>}
      </div>
    </article>
  );
}

/** A class today says how long is left when it is on or comes next, and when it is over. */
export function ClassRow({ entry: e, day, narrow }: { entry: ScheduleEntry; day: Date; narrow?: boolean }) {
  const { t } = useT();
  const { now, colorOf, classesOn } = useApp();
  const minute = sameDay(day, new Date(now)) ? new Date(now).getHours() * 60 + new Date(now).getMinutes() : null;
  const [start, end] = [timeToMinutes(e.start_time), timeToMinutes(e.end_time)];
  const on = minute != null && start <= minute && end > minute;
  const over = minute != null && end <= minute;
  const next = minute != null && start > minute && classesOn(day).find((x) => timeToMinutes(x.start_time) > minute)?.id === e.id;
  const room = e.classroom && e.classroom !== "—" ? e.classroom : e.modality;
  const left = (on || next || over) && <span className={cx("text-[13px]", !over && "font-semibold", narrow ? "block" : "shrink-0 text-right")}>{over ? t("Terminó", "Over") : on ? t(`Termina en ${formatDuration(end - minute!)}`, `Ends in ${formatDuration(end - minute!)}`) : t(`En ${formatDuration(start - minute!)}`, `In ${formatDuration(start - minute!)}`)}</span>;
  return (
    <li className={cx("flex items-center gap-3 rounded-ctl px-2.5 py-2", on && "bg-sage text-sage-ink", over && "text-muted")}>
      <Dot color={colorOf(e.course_code)} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{e.course_name}</span>
        <span className={cx("block text-[12.5px]", !on && "text-muted")}>{formatTime(e.start_time)} – {formatTime(e.end_time)}{room && <>, <span className="whitespace-nowrap">{room}</span></>}</span>
        {narrow && left}
        {!over && <ChangeMark entry={e} />}
      </span>
      {!narrow && left}
    </li>
  );
}

/** A course's headline number, always saying which number it is. */
export function outcomeLabel(c: Course, t: T): { label: string; value: string; score: number | null } {
  if (c.a.final) return { label: c.a.final.source === "official" ? t("Nota oficial", "Official grade") : t("Nota final", "Final grade"), value: grade(c.a.final.value, 2, c.a.target), score: c.a.final.value };
  return { label: t("Promedio actual", "Current average"), value: c.a.current == null ? "–" : grade(c.a.current, 1, c.a.target), score: c.a.current };
}
