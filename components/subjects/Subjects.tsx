"use client";

import { useMemo, useState } from "react";
import { BookOpen, ChevronRight, Clock, KanbanSquare, MapPin, Palette } from "lucide-react";
import { CourseTile, outcomeLabel } from "@/components/app/parts";
import { TopBar } from "@/components/app/Shell";
import { useApp, type Course } from "@/components/app/state";
import { useUi } from "@/components/app/ui-state";
import { StatusPill } from "@/components/app/words";
import { PointsMeter, Ring } from "@/components/charts";
import { Button, Card, Empty, Pill, Segmented } from "@/components/ui";
import { termAverage } from "@/lib/grades/average.ts";
import { grade, headline, termLabel } from "@/lib/grades/describe.ts";
import { termShort } from "@/lib/grades/term.ts";
import { usePrefs } from "@/lib/prefs";
import { href } from "@/lib/route";
import { formatTime } from "@/lib/scheduleTime";
import { dueText, weekday } from "@/lib/when.ts";
import SubjectManager from "./SubjectManager";

export default function Subjects() {
  const { t, lang } = usePrefs();
  const { courses, terms, term, subjects, pulse } = useApp();
  const { setPanel } = useUi();
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const [managing, setManaging] = useState(false);
  const shown = picked === undefined || !terms.includes(picked) ? term : picked;
  const list = useMemo(() => courses.filter((c) => c.term === shown), [courses, shown]);
  const avg = useMemo(() => termAverage(list.map((c) => c.a)), [list]);
  // Subjects of the board that no Moodle course stands for: typed by hand, or not open yet.
  const loose = subjects.subjects.filter((s) => !courses.some((c) => c.subject?.id === s.id));
  const manage = <Button kind="outline" icon={Palette} onClick={() => setManaging(true)}>{t("Nombres y colores", "Names and colors")}</Button>;

  return (
    <>
      <TopBar title={t("Materias", "Subjects")} sub={courses.length ? `${termLabel(shown, lang)}${avg.value == null ? "" : `, ${avg.projected ? t("promedio proyectado", "projected average") : t("promedio", "average")} ${grade(avg.value, 1)}`}` : undefined} />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        {terms.length > 1 ? <Segmented label={t("Cuatrimestre", "Term")} value={shown ?? ""} onChange={(v) => setPicked(v || null)} options={terms.map((x) => ({ value: x ?? "", label: termShort(x), title: termLabel(x, lang) }))} /> : <span />}
        {manage}
      </div>
      {list.length ? (
        <div className="grid gap-5 md:grid-cols-2 2xl:grid-cols-3">{list.map((c) => <CourseCard key={c.id} course={c} />)}</div>
      ) : (
        <Card className="!p-0">
          <Empty icon={BookOpen} title={t("Aún no hay cursos de Moodle", "No Moodle courses yet")} action={pulse.access !== "none" && <Button kind="primary" onClick={() => setPanel("sync")}>{t("Conectar o sincronizar", "Connect or sync")}</Button>}>
            {pulse.access === "none" ? t("Las notas solo se ven en la app de tu dispositivo.", "Grades are only shown in the app on your device.") : t("Al sincronizar aparecen aquí con sus notas.", "They show up here with their grades after a sync.")}
          </Empty>
        </Card>
      )}
      {loose.length > 0 && shown === term && (
        <section className="mt-8">
          <h2 className="mb-3 px-1 text-base">{t("Sin curso en Moodle", "Without a Moodle course")}</h2>
          <ul className="flex flex-wrap gap-2.5">{loose.map((s) => <Loose key={s.id} id={s.id} name={s.name} color={s.color} />)}</ul>
        </section>
      )}
      <SubjectManager open={managing} onClose={() => setManaging(false)} />
    </>
  );
}

function Loose({ id, name, color }: { id: string; name: string; color: string }) {
  const { t } = usePrefs();
  const { tasks } = useApp();
  const open = tasks.tasks.filter((x) => x.subject_id === id && !x.completed).length;
  return (
    <li className="flex items-center gap-3 rounded-full border border-line bg-surface py-1.5 pl-1.5 pr-4">
      <CourseTile course={{ name, color }} size={34} />
      <span className="font-semibold">{name}</span>
      <span className="text-[13px] text-muted">{open ? t(`${open} ${open === 1 ? "pendiente" : "pendientes"}`, `${open} open`) : t("sin pendientes", "nothing open")}</span>
    </li>
  );
}

/** Next class in words: "Lunes, 6:00 PM". */
function useNextClass(c: Course) {
  const { schedule, classesOn, now } = useApp();
  return useMemo(() => {
    if (!c.running) return null;
    for (let i = 0; i < 7; i++) {
      const day = new Date(now);
      day.setDate(day.getDate() + i);
      const minute = i ? -1 : new Date(now).getHours() * 60 + new Date(now).getMinutes();
      const e = classesOn(day).find((x) => x.course_code === c.book.code && Number(x.start_time.slice(0, 2)) * 60 + Number(x.start_time.slice(3)) > minute);
      if (e) return { day, today: i === 0, entry: e };
    }
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c, classesOn, schedule.entries, Math.floor(now / 600_000)]);
}

function CourseCard({ course: c }: { course: Course }) {
  const { t, lang } = usePrefs();
  const { tasks, work, now } = useApp();
  const out = outcomeLabel(c, t);
  const next = work.filter((w) => w.course?.id === c.id && w.dueAt).sort((a, b) => a.dueAt! - b.dueAt!)[0];
  const open = tasks.tasks.filter((x) => !x.completed && x.subject_id && x.subject_id === c.subject?.id).length;
  const meet = useNextClass(c);
  return (
    <a href={href("subjects", c.id)} className="group flex flex-col rounded-card border border-line bg-surface p-5 shadow-card transition duration-150 hover:-translate-y-0.5 hover:shadow-lift sm:p-6">
      <div className="flex items-start gap-3.5">
        <CourseTile course={c} size={46} />
        <div className="min-w-0 flex-1">
          <h2 className="text-[17px] leading-snug">{c.name}</h2>
          <p className="text-[13px] text-muted">{c.book.code}</p>
        </div>
        <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" />
      </div>
      <div className="mt-5 flex items-end justify-between gap-3">
        <div>
          <p className="text-[42px] font-medium leading-none tracking-[-0.04em]">{out.value}</p>
          <p className="mt-1.5 text-[13px] text-muted">{out.label}</p>
        </div>
        <Ring score={out.score} passing={c.a.target} retakeFrom={c.a.course.policy.retakeFrom} size={52} />
      </div>
      <PointsMeter a={c.a} className="mt-4" />
      <div className="mt-3 flex flex-wrap items-start gap-2.5">
        <StatusPill a={c.a} />
        {c.gone && <Pill title={t("Moodle ya no lista este curso; es su última copia.", "Moodle no longer lists this course; this is its last copy.")}>{t("Archivada", "Archived")}</Pill>}
      </div>
      <p className="mt-2 text-[13.5px] leading-snug text-soft">{headline(c.a, lang)}</p>
      {c.running && (
        <ul className="mt-auto space-y-1.5 border-t border-line pt-4 text-[13px] text-muted [&]:mt-4">
          {next && <li className="flex items-center gap-2"><Clock className="h-4 w-4 shrink-0" /><span className="truncate"><b className="font-semibold text-soft">{next.title}</b>, {dueText(next.dueAt!, lang, now, false)}</span></li>}
          {meet && <li className="flex items-center gap-2"><MapPin className="h-4 w-4 shrink-0" />{meet.today ? t("Hoy", "Today") : weekday(meet.day, lang)}, {formatTime(meet.entry.start_time)}{meet.entry.classroom && meet.entry.classroom !== "—" ? `, ${meet.entry.classroom}` : ""}</li>}
          {open > 0 && <li className="flex items-center gap-2"><KanbanSquare className="h-4 w-4 shrink-0" />{t(`${open} ${open === 1 ? "tarea pendiente" : "tareas pendientes"}`, `${open} open ${open === 1 ? "task" : "tasks"}`)}</li>}
        </ul>
      )}
    </a>
  );
}

