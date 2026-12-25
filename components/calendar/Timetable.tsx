"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { CalendarClock, FileUp, Pencil, Plus, Trash2 } from "lucide-react";
import { DropPdf } from "@/components/app/DropPdf";
import { useApp } from "@/components/app/state";
import { Button, Card, ConfirmButton, cx, Dot, Empty, Field, SavedInput, Sheet } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { addDays, mondayOf, today } from "@/lib/dateRange";
import { apiPost, READS_PDF } from "@/lib/api";
import { pdfError } from "@/lib/pdfError.ts";
import { usePrefs } from "@/lib/prefs";
import { href, useRoute } from "@/lib/route";
import { DAYS, type DayOfWeek, type ParsedSchedule, type ScheduleEntry } from "@/lib/scheduleTypes";
import { formatDuration, formatTime, timeToMinutes } from "@/lib/scheduleTime";
import { weekday } from "@/lib/when.ts";
import DayTimeline, { hoursOf } from "./DayTimeline";

/** The usual week: which classes, when and where. */
export default function Timetable() {
  const { t, lang } = usePrefs();
  const { schedule, heldOn } = useApp();
  const { entries } = schedule;
  const [editing, setEditing] = useState(false);
  const { sub } = useRoute();
  /** Coming from the sign-in page to bring in the schedule. */
  const [importing, setImporting] = useState(READS_PDF && sub === "import");
  useEffect(() => {
    if (sub === "import") history.replaceState(history.state, "", href("calendar", "classes"));
  }, [sub]);
  const [adding, setAdding] = useState<DayOfWeek | null>(null);
  const hours = useMemo(() => hoursOf(entries), [entries]);
  const monday = mondayOf(today());
  const days = DAYS.map((day, i) => ({ day, name: weekday(addDays(monday, i), lang), list: entries.filter((e) => e.day === day).sort((a, b) => a.start_time.localeCompare(b.start_time)) })).filter((d) => d.list.length || editing);
  const minutes = entries.reduce((s, e) => s + Math.max(0, timeToMinutes(e.end_time) - timeToMinutes(e.start_time)), 0);
  const over = entries.length > 0 && entries.every((e) => e.is_custom || !heldOn(e, today())) && entries.some((e) => !e.is_custom);
  const importer = READS_PDF && <Button kind={over || !entries.length ? "primary" : "outline"} icon={FileUp} onClick={() => setImporting(true)}>{t("Importar PDF", "Import PDF")}</Button>;

  if (!entries.length && !editing) {
    return (
      <>
        <Card className="!p-0">
          <Empty icon={CalendarClock} title={t("Aún no hay horario", "No schedule yet")} action={<>{importer}<Button onClick={() => (setEditing(true), setAdding("monday"))} icon={Plus}>{t("Agregar una clase", "Add a class")}</Button></>}>
            {READS_PDF ? t("Importa el PDF de matrícula de la universidad o agrega tus clases a mano.", "Import your enrollment PDF from the university or add your classes by hand.") : t("Agrega tus clases y saldrán en tu semana.", "Add your classes and they'll show up in your week.")}
          </Empty>
        </Card>
        <ImportSheet open={importing} onClose={() => setImporting(false)} />
      </>
    );
  }
  return (
    <>
      {over && !editing && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-card bg-peach px-5 py-3.5 text-sm text-peach-ink">
          <p className="min-w-0 flex-1 basis-64">{t("Este horario es de un cuatrimestre que ya terminó, así que no sale en la semana.", "This schedule is from a term that already ended, so it isn't shown in the week.")} {READS_PDF ? t("Importa el nuevo cuando lo tengas.", "Import the new one when you have it.") : t("Cámbialo cuando tengas el nuevo.", "Change it when you have the new one.")}</p>
          {importer}
        </div>
      )}
      <Card pad={false} className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-5 sm:px-6">
          <div>
            <h2 className="text-lg">{t("Horario de cada semana", "Weekly schedule")}</h2>
            <p className="text-[13px] text-muted">{t(`${entries.length} ${entries.length === 1 ? "clase" : "clases"}, ${formatDuration(minutes)} en total`, `${entries.length} ${entries.length === 1 ? "class" : "classes"}, ${formatDuration(minutes)} in total`)}</p>
          </div>
          <div className="flex gap-2">
            {!editing && !over && importer}
            <Button kind={editing ? "primary" : "soft"} icon={editing ? undefined : Pencil} onClick={() => setEditing((v) => !v)}>{editing ? t("Listo", "Done") : t("Editar", "Edit")}</Button>
          </div>
        </div>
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
      </Card>
      <Courses editing={editing} />
      {editing && (
        <div className="mt-5 flex flex-wrap gap-2">
          {importer}
          {schedule.profile?.original_snapshot && <ConfirmButton kind="outline" ask={t("¿Descartar tus cambios?", "Discard your changes?")} onConfirm={() => schedule.resetSchedule()}>{t("Volver al PDF original", "Back to the original PDF")}</ConfirmButton>}
          <ConfirmButton kind="ghost" icon={Trash2} ask={t("¿Borrar todo el horario?", "Delete the whole schedule?")} onConfirm={() => (schedule.clearSchedule(), setEditing(false))}>{t("Borrar horario", "Delete schedule")}</ConfirmButton>
        </div>
      )}
      <ImportSheet open={importing} onClose={() => setImporting(false)} />
      {adding && <AddSheet day={adding} onClose={() => setAdding(null)} />}
    </>
  );
}

function Line({ entry: e }: { entry: ScheduleEntry }) {
  const { colorOf } = useApp();
  const room = e.classroom && e.classroom !== "—" ? e.classroom : null;
  return (
    <li className="flex items-baseline gap-2.5 text-sm">
      <Dot color={colorOf(e.course_code)} className="translate-y-px" />
      <span className="min-w-0 flex-1"><b className="font-semibold">{e.course_name}</b>{room && <span className="text-muted">, <span className="whitespace-nowrap">{room}</span></span>}</span>
      <span className="whitespace-nowrap text-[13px] tabular-nums text-soft">{formatTime(e.start_time)} – {formatTime(e.end_time)}</span>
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

/** Claude reads the enrollment PDF; the schedule is replaced only after looking at the result. */
function ImportSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, lang } = usePrefs();
  const { schedule } = useApp();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<ParsedSchedule | null>(null);
  const monday = mondayOf(today());
  const close = () => (onClose(), setFound(null), setError(null));
  const read = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await apiPost("/api/schedule/extract", body);
      const json = (await res.json()) as { schedule?: ParsedSchedule; error?: string };
      if (!res.ok || !json.schedule) throw new Error(json.error ?? "");
      setFound(json.schedule);
    } catch (e) {
      setError(pdfError((e as Error).message, t));
    } finally {
      setBusy(false);
    }
  };
  const use = async () => {
    setBusy(true);
    const ok = await schedule.importSchedule(found!);
    setBusy(false);
    if (!ok) return;
    toast(t("Horario importado", "Schedule imported"));
    close();
  };
  const replaces = schedule.entries.length > 0;
  return (
    <Sheet
      open={open}
      onClose={close}
      title={t("Importar el horario", "Import the schedule")}
      subtitle={found ? t("Esto es lo que leí. Revísalo antes de usarlo.", "This is what I read. Check it before using it.") : undefined}
      footer={found && <><Button kind="ghost" onClick={() => setFound(null)}>{t("Otro PDF", "Another PDF")}</Button><Button kind="primary" busy={busy} disabled={!found.entries.length} onClick={use}>{replaces ? t("Reemplazar el horario", "Replace the schedule") : t("Usar este horario", "Use this schedule")}</Button></>}
    >
      {!found ? (
        <DropPdf title={t("Suelta aquí el PDF de tu matrícula", "Drop your enrollment PDF here")} note={t("Claude lee las materias, los días, las horas y los salones. El archivo se envía al servidor de la app solo para leerlo.", "Claude reads the courses, days, times and rooms. The file is sent to the app's server only to be read.")} busy={busy} error={error} onFile={read} />
      ) : (
        <>
          {replaces && <p className="mb-4 rounded-ctl bg-peach px-4 py-2.5 text-[13px] text-peach-ink">{t("Reemplaza el horario actual, con los cambios que le hayas hecho.", "It replaces the current schedule and any change you made to it.")}</p>}
          {!found.entries.length && <p className="text-muted">{t("No encontré clases en ese PDF.", "I found no classes in that PDF.")}</p>}
          <div className="space-y-4">
            {DAYS.map((d, i) => {
              const list = found.entries.filter((e) => e.day === d).sort((a, b) => a.startTime.localeCompare(b.startTime));
              return list.length > 0 && (
                <div key={d}>
                  <h3 className="mb-1 text-[13px] text-muted">{weekday(addDays(monday, i), lang)}</h3>
                  <ul className="space-y-1.5">{list.map((e, k) => <li key={k} className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0"><b className="font-semibold">{e.courseName}</b>{e.classroom && <span className="text-muted">, {e.classroom}</span>}</span><span className="whitespace-nowrap tabular-nums text-soft">{formatTime(e.startTime)} – {formatTime(e.endTime)}</span></li>)}</ul>
                </div>
              );
            })}
          </div>
        </>
      )}
    </Sheet>
  );
}
