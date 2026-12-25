"use client";

import { useEffect, useMemo } from "react";
import { Bell, BellRing, KanbanSquare } from "lucide-react";
import { Button, cx, Dot, Empty, Sheet, TONE } from "@/components/ui";
import { ClassChangeRow } from "@/components/calendar/changes";
import type { Change, ChangeKind } from "@/lib/grades/history.ts";
import { recentChanges } from "@/lib/official/timetable.ts";
import { useT } from "@/lib/prefs";
import { href } from "@/lib/route";
import { dueText, relativeDay, shortDate, taskDue } from "@/lib/when.ts";
import { useApp } from "./state";
import { changeText } from "./words";

export function useUnread() {
  const { pulse, homework, schedule, now } = useApp();
  const { changes, readUntil } = pulse.data;
  return changes.filter((c) => c.at > readUntil).length + homework.unseen.length + recentChanges(schedule.record, now).filter((c) => c.at > readUntil).length;
}

/** These are about what to do, so they open the assignment. The rest is about the grade. */
const TO_DO: ChangeKind[] = ["item_added", "due_changed", "asked_changed", "files_changed"];

export function ChangeRow({ change, onOpen, showCourse = true, isNew }: { change: Change; onOpen?: () => void; showCourse?: boolean; isNew?: boolean }) {
  const { t, lang } = useT();
  const { course, pulse, view } = useApp();
  const c = changeText(change, t, lang);
  const of = course(change.courseId);
  const { cmid } = change;
  const look = "-mx-2 flex w-[calc(100%+1rem)] gap-3 rounded-ctl px-2 py-2.5 text-left transition-colors hover:bg-sunken";
  const inside = (
    <>
      <span className={cx("grid h-9 w-9 shrink-0 place-items-center rounded-full", TONE[c.tone])}><c.icon className="h-4 w-4" strokeWidth={2} /></span>
      <span className="min-w-0 flex-1">
        {showCourse && <span className="flex items-center gap-1.5 text-[12.5px] text-muted">{of && <Dot color={of.color} className="h-2 w-2" />}{of?.name ?? change.courseName}</span>}
        <span className="block font-semibold leading-snug">{c.text}</span>
        {c.detail && <span className="block text-[13px] text-muted">{c.detail}</span>}
      </span>
      {isNew && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-sim"><span className="sr-only">{t("Sin leer", "Unread")}</span></span>}
    </>
  );
  if (cmid != null && TO_DO.includes(change.kind) && pulse.data.assignments[cmid]) return <button type="button" onClick={() => (onOpen?.(), view(cmid))} className={look}>{inside}</button>;
  return <a href={href("subjects", change.courseId)} onClick={onOpen} className={look}>{inside}</a>;
}

/** Changes under the day they arrived, newest first. */
export function ChangeList({ changes, unreadAfter = Infinity, onOpen, showCourse }: { changes: Change[]; unreadAfter?: number; onOpen?: () => void; showCourse?: boolean }) {
  const { lang } = useT();
  const { now } = useApp();
  const days = useMemo(() => {
    const out: { key: string; at: number; list: Change[] }[] = [];
    for (const c of changes) {
      const key = new Date(c.at).toDateString();
      const day = out.find((d) => d.key === key);
      if (day) day.list.push(c);
      else out.push({ key, at: c.at, list: [c] });
    }
    return out;
  }, [changes]);
  return (
    <div className="space-y-4">
      {days.map((d) => (
        <section key={d.key}>
          <h3 className="mb-1 text-[13px] font-semibold text-muted first-letter:uppercase">{now - d.at < 7 * 86_400_000 ? relativeDay(d.at, lang, now) : shortDate(d.at, lang, now)}</h3>
          {d.list.map((c) => <ChangeRow key={c.id} change={c} onOpen={onOpen} showCourse={showCourse} isNew={c.at > unreadAfter} />)}
        </section>
      ))}
    </div>
  );
}

export function NewsPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, lang } = useT();
  const { pulse, homework, reminders, subjects, now, about, show, schedule } = useApp();
  const classes = recentChanges(schedule.record, now);
  const newest = classes[0]?.at ?? 0;
  const { markRead } = pulse;
  const { acknowledge } = homework;
  // Read when it closes, so what is new still looks new while it is open.
  useEffect(() => {
    if (!open) return;
    return () => {
      markRead(newest);
      acknowledge();
    };
  }, [open, markRead, acknowledge, newest]);
  const { changes, readUntil } = pulse.data;
  const color = (id: string | null) => subjects.subjects.find((s) => s.id === id)?.color ?? "rgb(var(--muted))";
  return (
    <Sheet open={open} onClose={onClose} title={t("Novedades", "What's new")}>
      {reminders.permission === "default" && (
        <div className="mb-5 flex items-center gap-3 rounded-[18px] bg-blue px-4 py-3 text-blue-ink">
          <BellRing className="h-5 w-5 shrink-0" />
          <p className="flex-1 text-[13px] leading-snug">{t("Recibe un aviso cuando llegue una nota o una tarea venza pronto.", "Get a notice when a grade arrives or something is due soon.")}</p>
          <Button size="sm" kind="primary" onClick={reminders.requestPermission}>{t("Activar", "Turn on")}</Button>
        </div>
      )}
      {homework.unseen.length > 0 && (
        <section className="mb-6">
          <h3 className="mb-1 text-[13px] font-semibold text-muted">{t("Tareas nuevas en tu tablero", "New on your board")}</h3>
          {homework.unseen.map((task) => (
            <button key={task.id} type="button" onClick={() => (onClose(), show(about(task)))} className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-ctl px-2 py-2.5 text-left hover:bg-sunken">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-sage text-sage-ink"><KanbanSquare className="h-4 w-4" /></span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold leading-snug">{task.title}</span>
                <span className="flex items-center gap-1.5 text-[13px] text-muted"><Dot color={color(task.subject_id)} className="h-2 w-2" />{taskDue(task) ? `${t("Vence", "Due")} ${dueText(taskDue(task)!, lang, now)}` : t("Sin fecha", "No date")}</span>
              </span>
            </button>
          ))}
        </section>
      )}
      {classes.length > 0 && (
        <section className="mb-6">
          <h3 className="mb-1 flex items-baseline justify-between text-[13px] font-semibold text-muted">{t("Tu horario", "Your timetable")}<a href={href("calendar", "classes")} onClick={onClose} className="text-soft underline-offset-4 hover:underline">{t("Ver", "View")}</a></h3>
          <ul>{classes.slice(0, 8).map((c) => <ClassChangeRow key={c.id} change={c} isNew={c.at > readUntil} />)}</ul>
        </section>
      )}
      {changes.length ? (
        <ChangeList changes={changes.slice(0, 80)} unreadAfter={readUntil} onOpen={onClose} />
      ) : (
        !homework.unseen.length && !classes.length && <Empty icon={Bell} title={t("Nada nuevo todavía", "Nothing new yet")}>{t("Aquí aparecen las notas, fechas y actividades que cambien desde la última sincronización.", "Grades, dates and activities that change since the last sync show up here.")}</Empty>
      )}
    </Sheet>
  );
}
