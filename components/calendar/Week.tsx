"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useApp } from "@/components/app/state";
import { Button, Card, cx, Dot, IconButton } from "@/components/ui";
import { addDays, mondayOf, parseISODate, sameDay, toISODate, today } from "@/lib/dateRange";
import { usePrefs } from "@/lib/prefs";
import { isSettled } from "@/lib/pulse/work.ts";
import { formatTime } from "@/lib/scheduleTime";
import { shortDate, weekday } from "@/lib/when.ts";
import { useAgenda } from "./agenda";
import DayPanel from "./DayPanel";
import { ClassBars, MarksKey } from "./NextClasses";

/** Seven days side by side; the chosen one opens below. */
export default function Week({ open }: { open: { day: string } | null }) {
  const { t, lang } = usePrefs();
  const { classesOn, colorOf, subjectOf } = useApp();
  const agenda = useAgenda();
  const now = today();
  const [picked, setPicked] = useState(() => toISODate(now));
  useEffect(() => void (open && setPicked(open.day)), [open]);
  const day = parseISODate(picked)!;
  const monday = mondayOf(day);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const thisWeek = sameDay(monday, mondayOf(now));
  const away = Math.round((monday.getTime() - mondayOf(now).getTime()) / (7 * 86_400_000));
  const jump = (weeks: number) => {
    const to = addDays(monday, weeks * 7);
    setPicked(toISODate(sameDay(to, mondayOf(now)) ? now : to));
  };
  const label = away === 0 ? t("Esta semana", "This week") : away === 1 ? t("La próxima semana", "Next week") : away === -1 ? t("La semana pasada", "Last week") : away > 0 ? t(`En ${away} semanas`, `In ${away} weeks`) : t(`Hace ${-away} semanas`, `${-away} weeks ago`);

  return (
    <Card pad={false} className="overflow-hidden">
      <div className="px-4 pb-5 pt-5 sm:px-6">
        <div className="mb-4 flex items-center gap-2">
          <IconButton icon={ChevronLeft} label={t("Semana anterior", "Previous week")} onClick={() => jump(-1)} className="border border-line" />
          <div className="min-w-0 px-1.5">
            <h2 className="text-[15px] leading-tight">{label}</h2>
            <p className="text-[13px] text-muted">{shortDate(monday, lang)} – {shortDate(days[6], lang)}</p>
          </div>
          <IconButton icon={ChevronRight} label={t("Semana siguiente", "Next week")} onClick={() => jump(1)} className="border border-line" />
          {!thisWeek && <Button size="sm" onClick={() => setPicked(toISODate(now))} className="ml-auto">{t("Hoy", "Today")}</Button>}
        </div>
        <div role="tablist" aria-label={t("Días de la semana", "Days of the week")} className="grid grid-cols-7 gap-1 sm:gap-2">
          {days.map((d, i) => {
            const iso = toISODate(d);
            const on = iso === picked;
            const isToday = sameDay(d, now);
            const classes = classesOn(d);
            const due = agenda.on(d).filter((w) => !isSettled(w));
            return (
              <button
                key={iso}
                type="button"
                role="tab"
                aria-selected={on}
                tabIndex={on ? 0 : -1}
                aria-label={`${weekday(d, lang)} ${d.getDate()}: ${t(`${classes.length} clases, ${due.length} entregas`, `${classes.length} classes, ${due.length} due`)}`}
                onClick={() => setPicked(iso)}
                onKeyDown={(e) => {
                  const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
                  if (!step) return;
                  e.preventDefault();
                  setPicked(toISODate(addDays(d, step)));
                  (e.currentTarget.parentElement?.children[(i + step + 7) % 7] as HTMLElement | undefined)?.focus();
                }}
                className={cx("flex min-w-0 flex-col rounded-[14px] border px-1 py-2 text-left max-md:items-center [--give:0.96] md:min-h-[132px] md:px-3 md:py-2.5", on ? "border-ink/70 bg-surface shadow-card" : isToday ? "border-transparent bg-blue/70 hover:bg-blue" : "border-transparent bg-sunken/60 hover:bg-sunken")}
              >
                <span className="flex w-full items-center gap-1.5 text-[12px] text-muted max-md:justify-center">
                  <span className="md:hidden">{weekday(d, lang).slice(0, 1)}</span><span className="max-md:hidden">{weekday(d, lang, "short")}</span>
                  {isToday && <span className="rounded-full bg-ink px-1.5 py-0.5 text-[10.5px] font-semibold leading-none text-canvas max-md:hidden">{t("Hoy", "Today")}</span>}
                </span>
                <span className={cx("mt-0.5 text-lg font-semibold leading-tight max-md:grid max-md:h-8 max-md:w-8 max-md:place-items-center max-md:rounded-full md:text-[22px]", isToday && "max-md:bg-ink max-md:text-canvas")}>{d.getDate()}</span>
                {/* Phone: a bar for each class and a dot for each thing due. Bigger screens: what and when. */}
                <ClassBars codes={[...new Set(classes.map((e) => e.course_code))]} className="mt-1.5 md:hidden" />
                <span aria-hidden className="mt-1 flex h-1.5 gap-1 md:hidden">{due.slice(0, 3).map((w) => <span key={w.key} className="h-1.5 w-1.5 rounded-full" style={{ background: subjectOf(w)?.color ?? "rgb(var(--muted))" }} />)}</span>
                <span className="mt-1.5 hidden w-full min-w-0 flex-col gap-0.5 text-[12.5px] leading-snug text-soft md:flex">
                  {classes.slice(0, 2).map((e) => <span key={e.id} className="flex min-w-0 items-center gap-1.5"><Dot color={colorOf(e.course_code)} className="!h-2 !w-2" /><span className="truncate">{formatTime(e.start_time)}</span></span>)}
                  {classes.length > 2 && <span className="text-muted">{t(`+${classes.length - 2} clases`, `+${classes.length - 2} classes`)}</span>}
                  {due.slice(0, 2).map((w) => <span key={w.key} className="flex min-w-0 items-center gap-1.5 font-semibold text-ink"><span aria-hidden className="h-2 w-2 shrink-0 rounded-[3px]" style={{ background: subjectOf(w)?.color ?? "rgb(var(--muted))" }} /><span className="truncate">{w.title}</span></span>)}
                  {due.length > 2 && <span className="text-muted">{t(`+${due.length - 2} entregas`, `+${due.length - 2} due`)}</span>}
                </span>
              </button>
            );
          })}
        </div>
        <MarksKey />
      </div>
      <DayPanel key={picked} day={day} timeline className="animate-fade border-t border-line px-4 py-5 sm:px-6" />
    </Card>
  );
}
