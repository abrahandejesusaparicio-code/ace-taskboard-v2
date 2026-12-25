"use client";

import { useMemo, useState, type FormEvent } from "react";
import { ArchiveRestore, CalendarCheck, CalendarClock, CalendarPlus, CircleAlert, Pencil, PlugZap, Plus, RefreshCw, Trash2 } from "lucide-react";
import { ChangeMark, PublishedNews } from "@/components/calendar/changes";
import { useApp } from "@/components/app/state";
import { Button, Card, ConfirmButton, cx, Dot, Empty, Field, LinkButton, Pill, SavedInput, Sheet, type Tone } from "@/components/ui";
import { addDays, mondayOf, parseISODate, toISODate, today } from "@/lib/dateRange";
import { termLabel } from "@/lib/grades/describe.ts";
import { dayName } from "@/lib/official/often.ts";
import { standingOf, unlinked, type Standing } from "@/lib/official/timetable.ts";
import type { OfficialRecord, PastTerm } from "@/lib/official/types.ts";
import { usePrefs } from "@/lib/prefs";
import { inEnglish } from "@/lib/said.ts";
import { href } from "@/lib/route";
import { DAYS, type DayOfWeek, type ScheduleEntry } from "@/lib/scheduleTypes";
import { formatDuration, formatTime, timeToMinutes } from "@/lib/scheduleTime";
import { ago, shortDate, weekday } from "@/lib/when.ts";
import DayTimeline, { hoursOf } from "./DayTimeline";

/** The usual week: which classes, when and where. */
export default function Timetable() {
  const { t, lang } = usePrefs();
  const { schedule, heldOn, official, now } = useApp();
  const { entries, record } = schedule;
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState<DayOfWeek | null>(null);
  /** An earlier term being looked at. */
  const [past, setPast] = useState<number | null>(null);
  const hours = useMemo(() => hoursOf(entries), [entries]);
  const monday = mondayOf(today());
  const days = DAYS.map((day, i) => ({ day, name: weekday(addDays(monday, i), lang), list: entries.filter((e) => e.day === day).sort((a, b) => a.start_time.localeCompare(b.start_time)) })).filter((d) => d.list.length || editing);
  const minutes = entries.reduce((s, e) => s + Math.max(0, timeToMinutes(e.end_time) - timeToMinutes(e.start_time)), 0);
  /** Added by hand or from a PDF, and its courses ended. */
  const over = !record && entries.length > 0 && entries.every((e) => e.is_custom || !heldOn(e, today())) && entries.some((e) => !e.is_custom);
  const connect = official.source && official.state && !official.state.on;

  if (!entries.length && !editing) {
    return (
      <Card className="!p-0">
        <Empty
          icon={CalendarClock}
          title={t("Aún no hay horario", "No schedule yet")}
          action={
            <>
              {connect && <LinkButton kind="primary" icon={PlugZap} href={href("settings", "connections")}>{t("Conectar el portal", "Connect the portal")}</LinkButton>}
              {official.state?.on && <Button kind="primary" icon={RefreshCw} busy={official.looking} onClick={official.look}>{t("Leer mi horario", "Read my timetable")}</Button>}
              <Button onClick={() => (setEditing(true), setAdding("monday"))} icon={Plus}>{t("Agregar una clase", "Add a class")}</Button>
            </>
          }
        >
          {official.state?.on ? emptyText(official.looks.trouble, t) : connect ? t("Tu horario puede llegar solo desde el portal del estudiante, con sus salones y sus cambios. También puedes escribirlo a mano.", "Your timetable can come in on its own from the student portal, with its rooms and its changes. You can also write it by hand.") : t("Agrega tus clases y saldrán en tu semana.", "Add your classes and they'll show up in your week.")}
        </Empty>
      </Card>
    );
  }
  return (
    <>
      {over && !editing && (
        <p className="mb-5 rounded-card bg-peach px-5 py-3.5 text-sm text-peach-ink">{t("Este horario es de un cuatrimestre que ya terminó, así que no sale en la semana.", "This schedule is from a term that already ended, so it isn't shown in the week.")} {connect ? t("Conecta el portal y el nuevo llega solo.", "Connect the portal and the new one comes in on its own.") : t("Cámbialo cuando tengas el nuevo.", "Change it when you have the new one.")}</p>
      )}
      {record && <Published record={record} />}
      <Card pad={false} className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-5 sm:px-6">
          <div>
            <h2 className="text-lg">{past == null ? t("Horario de cada semana", "Weekly schedule") : pastName(record!.past[past], lang, t)}</h2>
            <p className="text-[13px] text-muted">{past == null ? t(`${entries.length} ${entries.length === 1 ? "clase" : "clases"}, ${formatDuration(minutes)} en total`, `${entries.length} ${entries.length === 1 ? "class" : "classes"}, ${formatDuration(minutes)} in total`) : t("Se guarda como estaba. No sale en la semana.", "It's kept as it was. It isn't shown in the week.")}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {!!record?.past.length && !editing && (
              <select aria-label={t("Cuatrimestre", "Term")} value={past ?? ""} onChange={(e) => setPast(e.target.value === "" ? null : Number(e.target.value))} className="field !w-auto cursor-pointer !py-2 text-sm">
                <option value="">{t("El último horario", "The latest one")}</option>
                {record.past.map((p, i) => <option key={p.until} value={i}>{pastName(p, lang, t)}</option>)}
              </select>
            )}
            {past == null && <Button kind={editing ? "primary" : "soft"} icon={editing ? undefined : Pencil} onClick={() => setEditing((v) => !v)}>{editing ? t("Listo", "Done") : t("Editar", "Edit")}</Button>}
          </div>
        </div>
        {past != null ? <Past term={record!.past[past]} /> : (
          <ul className={"grid gap-px border-t border-line bg-line lg:grid-cols-2"}>
            {days.map(({ day, name, list }, i) => (
              <li key={day} className={cx("bg-surface px-5 py-5 sm:px-6", i === days.length - 1 && days.length % 2 === 1 && "lg:col-span-2")}>
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h3 className="text-[15px]">{name}</h3>
                  {editing ? <Button size="sm" icon={Plus} onClick={() => setAdding(day)}>{t("Agregar", "Add")}</Button> : <span className="rounded-full bg-sunken px-2.5 py-1 text-xs font-semibold leading-none text-soft">{t(`${list.length} ${list.length === 1 ? "clase" : "clases"}`, `${list.length} ${list.length === 1 ? "class" : "classes"}`)}</span>}
                </div>
                {editing ? (
                  <ul className="divide-y divide-line">{list.map((e) => <EditRow key={e.id} entry={e} />)}{!list.length && <li className="py-1 text-[13px] text-muted">{t("Sin clases", "No classes")}</li>}</ul>
                ) : (
                  <>
                    <ul className="mb-3.5 space-y-1">{list.map((e) => <Line key={e.id} entry={e} />)}</ul>
                    <DayTimeline classes={list} hours={hours} />
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {past == null && <Courses editing={editing} />}
      {editing && (
        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
          <ConfirmButton kind="ghost" icon={Trash2} ask={t("¿Borrar todo el horario?", "Delete the whole schedule?")} onConfirm={() => (schedule.clearSchedule(), setEditing(false))}>{t("Borrar horario", "Delete schedule")}</ConfirmButton>
          {official.state?.on && <p className="text-[13px] text-muted">{t("Lo que cambies aquí se queda, salvo que la universidad cambie eso mismo. Si lo borras todo, vuelve con la próxima lectura.", "What you change here stays, unless the university changes that same thing. If you delete it all, it comes back with the next read.")}</p>}
        </div>
      )}
      {record && past == null && !editing && <PublishedNews record={record} now={now} />}
      {adding && <AddSheet day={adding} onClose={() => setAdding(null)} />}
    </>
  );
}

type T = (es: string, en: string) => string;
const pastName = (p: PastTerm, lang: "es" | "en", t: T) => (p.term ? termLabel(p.term, lang) : t(`Hasta el ${shortDate(p.until, lang)}`, `Until ${shortDate(p.until, lang)}`));
const emptyText = (trouble: { kind: string; message: string } | null, t: T) =>
  trouble?.kind === "empty" ? t("El portal todavía no muestra clases. Cuando las publique, llegan solas.", "The portal shows no classes yet. When it publishes them, they come in on their own.")
  : trouble?.kind === "board" ? t(trouble.message, inEnglish(trouble.message))
  : trouble ? t("No se pudo leer el portal. Se intenta otra vez solo.", "The portal couldn't be read. It tries again on its own.")
  : t("Todavía no se ha leído el portal.", "The portal hasn't been read yet.");

/** What the university publishes: from when it is, whether it is on, and what is left for the student to say. */
function Published({ record }: { record: OfficialRecord }) {
  const { t, lang } = usePrefs();
  const { official, now, pulse, schedule } = useApp();
  const books = useMemo(() => Object.values(pulse.data.books), [pulse.data.books]);
  const standing = standingOf(record, now);
  const links = Object.values(record.links);
  const term = links.sort((a, b) => (b.endsAt ?? 0) - (a.endsAt ?? 0))[0]?.term ?? null;
  const starts = links.map((l) => l.startsAt).filter((x): x is number => !!x).sort((a, b) => a - b)[0] ?? (record.from ? parseISODate(record.from)!.getTime() : null);
  const { trouble } = official.looks;
  // The board's date is the last one any device shared; this one may have looked later.
  const at = Math.max(record.readAt, official.looks.at ?? 0);
  const STANDING: Record<Standing, { tone: Tone; label: string }> = {
    now: { tone: "sage", label: t("En curso", "On now") },
    next: { tone: "blue", label: t("Próximo", "Next") },
    over: { tone: "neutral", label: t("Terminado", "Over") },
    unknown: { tone: "neutral", label: t("Sin comparar", "Not compared") },
  };
  /** Without Moodle's dates, the student can say when it starts, and change it. */
  const byHand = record.compared && !links.length;
  const loose = standing === "over" ? [] : unlinked(record, books, now);
  const startOn = (day: string) => {
    if (!day || parseISODate(day)) void schedule.changeRecord((r) => ({ ...r, from: day || null }));
  };
  const link = (code: string, to: string) =>
    schedule.changeRecord((r) => {
      if (to === "apart") return { ...r, apart: [...r.apart, code] };
      const book = books.find((b) => b.courseId === Number(to));
      return book ? { ...r, links: { ...r.links, [code]: { courseId: book.courseId, by: "hand", term: book.term, startsAt: book.startsAt, endsAt: book.endsAt } } } : r;
    });
  return (
    <Card className="mb-5" aria-label={t("Horario oficial", "Official timetable")}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-ctl bg-blue text-blue-ink"><CalendarCheck className="h-5 w-5" strokeWidth={1.8} /></span>
        <div className="min-w-0 flex-1 basis-52">
          <h2 className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-base">{t("Horario oficial", "Official timetable")}<Pill tone={STANDING[standing].tone}>{STANDING[standing].label}</Pill></h2>
          <p className="text-[13px] text-muted">{[term && termLabel(term, lang), t(`Leído ${ago(at, lang, now)}`, `Read ${ago(at, lang, now)}`)].filter(Boolean).join(" · ")}</p>
        </div>
        {official.state?.on && <Button kind="outline" icon={RefreshCw} busy={official.looking} onClick={official.look}>{t("Revisar ahora", "Look now")}</Button>}
        {official.source && official.state && !official.state.on && <LinkButton kind="outline" icon={PlugZap} href={href("settings", "connections")}>{official.state.ended ? t("Entrar otra vez", "Sign in again") : t("Conectar el portal", "Connect the portal")}</LinkButton>}
      </div>
      {trouble && trouble.kind !== "empty" && <p className="mt-3 flex items-start gap-2 rounded-ctl bg-peach px-3.5 py-2.5 text-[13px] leading-snug text-peach-ink"><CircleAlert className="mt-px h-4 w-4 shrink-0" />{trouble.kind === "ended" ? t("El portal pide entrar otra vez. Tu horario sigue aquí, con la fecha de su última lectura.", "The portal wants you to sign in again. Your timetable is still here, with the date it was last read.") : trouble.kind === "board" ? t(trouble.message, inEnglish(trouble.message)) : t("La última revisión falló. Tu horario sigue aquí, con la fecha de su última lectura.", "The last look failed. Your timetable is still here, with the date it was last read.")}</p>}
      {trouble?.kind === "empty" && <p className="mt-3 text-[13px] text-soft">{t("Ahora mismo el portal no muestra clases. Se conserva lo último que publicó.", "The portal shows no classes right now. The last ones it published are kept.")}</p>}
      {standing === "over" && <p className="mt-3 text-[13px] leading-snug text-soft">{t("Ese cuatrimestre ya terminó, así que sus clases no salen en la semana. Cuando el portal publique el próximo, aparece aquí solo.", "That term is over, so its classes aren't shown in the week. When the portal publishes the next one, it shows up here on its own.")}</p>}
      {(standing === "next" || byHand) && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-ctl bg-sunken px-3.5 py-3">
          <p className="min-w-0 flex-1 basis-56 text-[13px] leading-snug text-soft">{standing === "now" ? t("Moodle todavía no abre estas materias, así que salen en la semana desde el día que dijiste.", "Moodle hasn't opened these courses yet, so they show in the week from the day you said.") : starts ? t(`Sus clases empiezan a salir en la semana el ${shortDate(starts, lang)}.`, `Its classes start showing in the week on ${shortDate(starts, lang)}.`) : t("Moodle todavía no abre estas materias, así que no se sabe cuándo empiezan. Cuando las abra, salen solas en la semana.", "Moodle hasn't opened these courses yet, so it isn't known when they start. Once it does, they show up in the week on their own.")}</p>
          {byHand && (
            <label className="flex items-center gap-2.5 text-[13px] font-semibold">
              {t("Empiezan el", "They start on")}
              <input type="date" value={record.from ?? ""} min={toISODate(addDays(today(), -120))} onChange={(e) => startOn(e.target.value)} className="field !w-auto !py-1.5 text-sm" />
            </label>
          )}
        </div>
      )}
      {loose.length > 0 && links.length > 0 && (
        <ul className="mt-3 space-y-2 border-t border-line pt-3">
          {loose.map((c) => (
            <li key={c.code} className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <span className="min-w-0 flex-1 basis-48"><b className="font-semibold">{c.name}</b><span className="block text-[13px] text-muted">{t("Todavía no tiene su curso de Moodle", "Its Moodle course isn't linked yet")}</span></span>
              <select aria-label={t(`Curso de Moodle de ${c.name}`, `Moodle course for ${c.name}`)} value="" onChange={(e) => void link(c.code, e.target.value)} className="field !w-auto max-w-full cursor-pointer !py-1.5 text-sm">
                <option value="" disabled>{t("Elegir curso", "Choose a course")}</option>
                {c.options.map((b) => <option key={b.courseId} value={b.courseId}>{b.name}</option>)}
                <option value="apart">{t("No está en Moodle", "It isn't in Moodle")}</option>
              </select>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** A term that was put away. */
function Past({ term }: { term: PastTerm }) {
  const { lang } = usePrefs();
  const days = DAYS.map((day) => ({ day, list: term.classes.filter((c) => c.day === day).sort((a, b) => a.start.localeCompare(b.start)) })).filter((d) => d.list.length);
  return (
    <ul className="grid gap-px border-t border-line bg-line lg:grid-cols-2">
      {days.map(({ day, list }, i) => (
        <li key={day} className={cx("bg-surface px-5 py-5 sm:px-6", i === days.length - 1 && days.length % 2 === 1 && "lg:col-span-2")}>
          <h3 className="mb-2 flex items-center gap-2 text-[15px] first-letter:uppercase"><ArchiveRestore className="h-4 w-4 text-muted" aria-hidden />{dayName(day, lang).replace(/^./, (x) => x.toUpperCase())}</h3>
          <ul className="space-y-1">{list.map((c, k) => <li key={k} className="flex items-baseline gap-2.5 text-sm text-soft"><span className="min-w-0 flex-1">{c.name}{c.classroom && <span className="text-muted">, {c.classroom}</span>}</span><span className="whitespace-nowrap text-[13px] tabular-nums">{formatTime(c.start)} – {formatTime(c.end)}</span></li>)}</ul>
        </li>
      ))}
    </ul>
  );
}

function Line({ entry: e }: { entry: ScheduleEntry }) {
  const { t } = usePrefs();
  const { colorOf, schedule } = useApp();
  const room = e.classroom && e.classroom !== "—" ? e.classroom : null;
  return (
    <li className="text-sm">
      <span className="flex items-baseline gap-2.5">
        <Dot color={colorOf(e.course_code)} className="translate-y-px" />
        <span className="min-w-0 flex-1"><b className="font-semibold">{e.course_name}</b>{room && <span className="text-muted">, <span className="whitespace-nowrap">{room}</span></span>}{schedule.record && e.is_custom && <CalendarPlus aria-label={t("Agregada por ti", "Added by you")} className="ml-1.5 inline h-3.5 w-3.5 -translate-y-px text-muted" />}</span>
        <span className="whitespace-nowrap text-[13px] tabular-nums text-soft">{formatTime(e.start_time)} – {formatTime(e.end_time)}</span>
      </span>
      <ChangeMark entry={e} className="ml-5" />
    </li>
  );
}

function EditRow({ entry: e }: { entry: ScheduleEntry }) {
  const { t } = usePrefs();
  const { schedule, colorOf } = useApp();
  const [times, setTimes] = useState<[string, string] | null>(null);
  const [start, end] = times ?? [e.start_time, e.end_time];
  const wrong = !start || !end || end <= start;
  const save = () => {
    if (!times) return;
    if (!wrong && (start !== e.start_time || end !== e.end_time)) schedule.setEntryTime(e.id, start, end);
    if (!wrong) setTimes(null);
  };
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
      <span className="flex min-w-0 flex-1 basis-52 items-center gap-2.5 font-semibold"><Dot color={colorOf(e.course_code)} /><span className="truncate">{e.course_name}</span></span>
      <span className="flex items-center gap-1.5" onBlur={(ev) => ev.currentTarget.contains(ev.relatedTarget) || save()}>
        <input type="time" value={start} aria-label={t(`${e.course_name}: empieza`, `${e.course_name}: starts`)} aria-invalid={wrong} onChange={(ev) => setTimes([ev.target.value, end])} className={cx("field !w-[112px] !py-1.5 text-sm tabular-nums", wrong && "!border-terracotta-ink")} />
        <span aria-hidden>–</span>
        <input type="time" value={end} aria-label={t(`${e.course_name}: termina`, `${e.course_name}: ends`)} aria-invalid={wrong} onChange={(ev) => setTimes([start, ev.target.value])} className={cx("field !w-[112px] !py-1.5 text-sm tabular-nums", wrong && "!border-terracotta-ink")} />
      </span>
      <SavedInput value={e.classroom === "—" ? "" : e.classroom} placeholder={t("Salón", "Room")} aria-label={t(`Salón de ${e.course_name}`, `Room for ${e.course_name}`)} onSave={(v) => schedule.setEntryClassroom(e.id, v || "—")} className="min-w-0 !flex-1 basis-32 !py-1.5 text-sm" />
      <ConfirmButton size="sm" icon={Trash2} aria-label={t(`Quitar ${e.course_name} de este día`, `Remove ${e.course_name} from this day`)} ask={t("¿Quitar?", "Remove?")} onConfirm={() => schedule.deleteEntry(e.id)}>{null}</ConfirmButton>
      {wrong && <p role="alert" className="w-full text-[13px] text-terracotta-ink">{t("Debe terminar después de empezar.", "It has to end after it starts.")}</p>}
    </li>
  );
}

function Courses({ editing }: { editing: boolean }) {
  const { t } = usePrefs();
  const { schedule, colorOf } = useApp();
  if (!schedule.courses.length) return null;
  return (
    <Card className="mt-5">
      <h2 className="mb-3 text-base">{t("Materias del horario", "Courses in the schedule")}</h2>
      <ul className={cx("grid gap-x-8 gap-y-3.5", !editing && "sm:grid-cols-2 xl:grid-cols-3")}>
        {schedule.courses.map((c) => (
          <li key={c.id} className="flex items-start gap-3">
            <Dot color={colorOf(c.code)} className="mt-1.5" />
            {editing ? (
              <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
                <SavedInput value={c.name} aria-label={t(`Nombre de ${c.code}`, `Name of ${c.code}`)} onSave={(v) => v && schedule.renameCourse(c.code, v)} className="!py-1.5 text-sm" />
                <SavedInput value={c.professor} placeholder={t("Docente", "Teacher")} aria-label={t(`Docente de ${c.name}`, `Teacher of ${c.name}`)} onSave={(v) => schedule.setCourseProfessor(c.code, v)} className="!py-1.5 text-sm" />
              </div>
            ) : (
              <div className="min-w-0">
                <p className="font-semibold leading-snug">{c.name}</p>
                <p className="text-[13px] leading-snug text-muted">{[c.code, c.course_group && t(`grupo ${c.course_group}`, `group ${c.course_group}`), c.modality].filter(Boolean).join(", ")}</p>
                {c.professor && <p className="text-[13px] leading-snug text-muted">{c.professor}</p>}
              </div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

const OTHER = "";

function AddSheet({ day: first, onClose }: { day: DayOfWeek; onClose: () => void }) {
  const { t, lang } = usePrefs();
  const { schedule } = useApp();
  const [code, setCode] = useState(schedule.courses[0]?.code ?? OTHER);
  const [name, setName] = useState("");
  const [day, setDay] = useState(first);
  const [start, setStart] = useState("08:00");
  const [end, setEnd] = useState("09:40");
  const [room, setRoom] = useState("");
  const monday = mondayOf(today());
  const course = schedule.courses.find((c) => c.code === code);
  const wrong = !start || !end || end <= start;
  const ready = !wrong && (course || name.trim());
  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    await schedule.addEntry({
      course_code: course?.code ?? "ACT", course_name: course?.name ?? name.trim(), professor: course?.professor ?? "", classroom: room.trim() || "—", day, start_time: start, end_time: end,
      course_group: course?.course_group || "01", modality: course ? course.modality || "Presencial" : "Activity", is_custom: true,
    });
    onClose();
  };
  return (
    <Sheet open onClose={onClose} title={t("Agregar al horario", "Add to the schedule")} footer={<><Button kind="ghost" onClick={onClose}>{t("Cancelar", "Cancel")}</Button><Button kind="primary" type="submit" form="add-class" disabled={!ready}>{t("Agregar", "Add")}</Button></>}>
      <form id="add-class" onSubmit={add} className="space-y-4">
        <Field label={t("Qué es", "What it is")}>
          <select value={code} onChange={(e) => setCode(e.target.value)} className="field cursor-pointer">
            {schedule.courses.map((c) => <option key={c.id} value={c.code}>{c.name}</option>)}
            <option value={OTHER}>{t("Otra cosa (trabajo, gimnasio…)", "Something else (work, gym…)")}</option>
          </select>
        </Field>
        {!course && <Field label={t("Nombre", "Name")}><input value={name} onChange={(e) => setName(e.target.value)} className="field" autoFocus data-first /></Field>}
        <Field label={t("Día", "Day")}><select value={day} onChange={(e) => setDay(e.target.value as DayOfWeek)} className="field cursor-pointer">{DAYS.map((d, i) => <option key={d} value={d}>{weekday(addDays(monday, i), lang)}</option>)}</select></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("Empieza", "Starts")}><input type="time" value={start} onChange={(e) => setStart(e.target.value)} className="field" /></Field>
          <Field label={t("Termina", "Ends")}><input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className="field" /></Field>
        </div>
        {wrong && <p role="alert" className="text-[13px] text-terracotta-ink">{t("Debe terminar después de empezar.", "It has to end after it starts.")}</p>}
        <Field label={t("Salón", "Room")}><input value={room} onChange={(e) => setRoom(e.target.value)} placeholder={t("Opcional", "Optional")} className="field" /></Field>
      </form>
    </Sheet>
  );
}
