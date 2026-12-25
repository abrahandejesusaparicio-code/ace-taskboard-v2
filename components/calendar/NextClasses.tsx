"use client";

import { useMemo } from "react";
import { CalendarClock } from "lucide-react";
import { useApp } from "@/components/app/state";
import { Card, cx, Dot, TONE } from "@/components/ui";
import { addDays, daysBetween, parseISODate, sameDay, toISODate, today } from "@/lib/dateRange";
import { nextClasses } from "@/lib/nextClasses.ts";
import { standingOf } from "@/lib/official/timetable.ts";
import type { OfficialRecord } from "@/lib/official/types.ts";
import { usePrefs } from "@/lib/prefs";
import { href } from "@/lib/route";
import { formatTime } from "@/lib/scheduleTime";
import { capital, monthShort, relativeDay, shortDate, weekday } from "@/lib/when.ts";

const LIMIT = 10;

/** When the published classes start, said by the student while Moodle doesn't know. */
export function StartsOn({ record }: { record: OfficialRecord }) {
  const { t } = usePrefs();
  const { schedule } = useApp();
  const startOn = (day: string) => {
    if (!day || parseISODate(day)) void schedule.changeRecord((r) => ({ ...r, from: day || null }));
  };
  return (
    <label className="flex items-center gap-2.5 text-[13px] font-semibold">
      {t("Empiezan el", "They start on")}
      <input type="date" value={record.from ?? ""} min={toISODate(addDays(today(), -120))} onChange={(e) => startOn(e.target.value)} className="field !w-auto !py-1.5 text-sm" />
    </label>
  );
}

/** The next classes in a row to skim, however far they are. Without any, it says why. Touching one opens its day below. */
export default function NextClasses({ onPick }: { onPick: (day: string) => void }) {
  const { t, lang } = usePrefs();
  const { now, classesOn, colorOf, schedule, movedLately } = useApp();
  const minute = Math.floor(now / 60_000);
  const list = useMemo(() => nextClasses(classesOn, new Date(minute * 60_000), LIMIT), [classesOn, minute]);
  const { record, entries } = schedule;

  if (!list.length) {
    if (schedule.loading) return null;
    const none = !entries.length;
    const waits = record && !Object.keys(record.links).length && standingOf(record, now) === "next";
    return (
      <Card className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-ctl bg-blue text-blue-ink"><CalendarClock className="h-5 w-5" strokeWidth={1.8} /></span>
        <div className="min-w-0 flex-1 basis-52">
          <h2 className="text-[15px]">{none ? t("Tus clases salen aquí", "Your classes show up here") : waits ? t("¿Cuándo empiezan tus clases?", "When do your classes start?") : t("Sin clases por ahora", "No classes for now")}</h2>
          <p className="text-[13px] leading-snug text-muted">{none
            ? t("Todavía no hay horario. Tráelo del portal del estudiante o escríbelo a mano.", "There's no timetable yet. Bring it from the student portal or write it by hand.")
            : waits
            ? t("Ya tengo tu próximo horario, pero Moodle todavía no dice la fecha. Escríbela y tus clases salen aquí.", "I already have your next timetable, but Moodle doesn't say the date yet. Write it and your classes show up here.")
            : t("Tu último horario es de un cuatrimestre que ya terminó. Cuando llegue el próximo, sus clases salen aquí.", "Your last timetable is from a term that is over. When the next one comes in, its classes show up here.")}</p>
        </div>
        {waits ? <StartsOn record={record} /> : <a href={href("calendar", "classes")} className="text-[13px] font-semibold text-soft underline-offset-4 hover:underline">{none ? t("Agregar mi horario", "Add my timetable") : t("Ver el horario", "See the timetable")}</a>}
      </Card>
    );
  }
  const first = list[0].day;
  const away = daysBetween(new Date(now), first);
  return (
    <Card pad={false} className="mb-5 flex flex-col gap-3 overflow-hidden py-4 pl-5 sm:flex-row sm:items-center sm:gap-5 sm:pl-6">
      <div className="shrink-0">
        <h2 className="text-[15px]">{t("Próximas clases", "Next classes")}</h2>
        <p className="text-[13px] text-muted">{away > 6 ? t(`Empiezan el ${shortDate(first, lang)}`, `They start on ${shortDate(first, lang)}`) : capital(relativeDay(first, lang, now))}</p>
      </div>
      <ul className="flex min-w-0 flex-1 gap-2.5 overflow-x-auto pb-1 pr-5 [scrollbar-width:thin]">
        {list.map(({ day, entry: e }) => {
          const room = e.classroom && e.classroom !== "—" ? e.classroom : e.modality;
          // The day below says how it was before.
          const moved = movedLately(e)[0];
          return (
            <li key={`${toISODate(day)} ${e.id}`} className="shrink-0">
              <button type="button" onClick={() => onPick(toISODate(day))} className="tap flex h-full max-w-[250px] items-stretch overflow-hidden rounded-[14px] border border-line bg-surface text-left hover:border-muted/50">
                <span className={cx("flex w-[52px] shrink-0 flex-col items-center justify-center py-1.5", TONE[sameDay(day, new Date(now)) ? "sage" : "neutral"])}><span className="mb-0.5 text-[11.5px] leading-none">{weekday(day, lang, "short")}</span><b className="text-[17px] font-semibold leading-none">{day.getDate()}</b><span className="mt-0.5 text-[11.5px] leading-none">{monthShort(day, lang)}</span></span>
                <span className="min-w-0 px-3 py-2">
                  <span className="flex min-w-0 items-center gap-1.5"><Dot color={colorOf(e.course_code)} className="h-2 w-2" /><span className="truncate text-[13.5px] font-semibold leading-snug">{e.course_name}</span></span>
                  <span className="block truncate text-[12.5px] leading-snug text-muted">{formatTime(e.start_time)}{room && `, ${room}`}</span>
                  {moved && <span className="mt-0.5 block truncate text-[12px] font-semibold leading-snug text-peach-ink">{moved.kind === "room" ? t("Salón nuevo", "New room") : t("Cambió de hora", "It moved")}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** A day's classes on a phone: one small bar for each subject, in its color. */
export function ClassBars({ codes, className }: { codes: string[]; className?: string }) {
  const { colorOf } = useApp();
  return <span aria-hidden className={cx("flex h-1 w-full justify-center gap-0.5 px-1 dark:brightness-150", className)}>{codes.slice(0, 4).map((c) => <span key={c} className="h-1 min-w-0 max-w-[14px] flex-1 rounded-full" style={{ background: colorOf(c) }} />)}</span>;
}

/** What the little marks of a day mean. Only where there is no room to write it. */
export function MarksKey() {
  const { t } = usePrefs();
  return (
    <p aria-hidden className="mt-3 flex items-center justify-center gap-5 text-[12px] text-muted md:hidden">
      <span className="flex items-center gap-1.5"><span className="h-1 w-3.5 rounded-full bg-muted" />{t("Clase", "Class")}</span>
      <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-muted" />{t("Entrega", "Due")}</span>
    </p>
  );
}
