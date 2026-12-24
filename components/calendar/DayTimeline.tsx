"use client";

import { useApp } from "@/components/app/state";
import { cx } from "@/components/ui";
import { useT } from "@/lib/prefs";
import type { ScheduleEntry } from "@/lib/scheduleTypes";
import { formatHourLabel, formatTime, timeToMinutes } from "@/lib/scheduleTime";

/** Hours that fit all the classes given, never shorter than a normal day. */
export function hoursOf(classes: ScheduleEntry[]): [number, number] {
  const starts = classes.map((e) => timeToMinutes(e.start_time) / 60);
  const ends = classes.map((e) => timeToMinutes(e.end_time) / 60);
  return [Math.floor(Math.min(8, ...starts)), Math.ceil(Math.max(18, ...ends))];
}

/** Classes that overlap go on separate rows. */
function lanes(classes: ScheduleEntry[]): ScheduleEntry[][] {
  const rows: ScheduleEntry[][] = [];
  for (const e of classes) {
    const row = rows.find((r) => r[r.length - 1].end_time <= e.start_time);
    if (row) row.push(e);
    else rows.push([e]);
  }
  return rows;
}

/** A day's classes on an hour axis. The same hours are the same place on every day. */
export default function DayTimeline({ classes, hours: [from, to], minute }: { classes: ScheduleEntry[]; hours: [number, number]; minute?: number }) {
  const { t } = useT();
  const { colorOf } = useApp();
  const at = (min: number) => ((min / 60 - from) / (to - from)) * 100;
  const step = to - from > 11 ? 3 : 2;
  const ticks = Array.from({ length: to - from + 1 }, (_, i) => from + i).filter((h) => (h - from) % step === 0);
  return (
    <figure aria-label={classes.map((e) => `${e.course_name}, ${formatTime(e.start_time)} – ${formatTime(e.end_time)}`).join("; ") || t("Sin clases", "No classes")}>
      <div className="relative">
        {ticks.map((h) => <span key={h} aria-hidden className="absolute inset-y-0 w-px bg-line" style={{ left: `${at(h * 60)}%` }} />)}
        <div className="relative space-y-1 rounded-[10px] bg-sunken/70 py-1.5">
          {lanes(classes).map((row, i) => (
            <div key={i} className="relative h-9">
              {row.map((e) => {
                const [start, end] = [timeToMinutes(e.start_time), timeToMinutes(e.end_time)];
                return (
                  <div key={e.id} title={`${e.course_name}, ${formatTime(e.start_time)} – ${formatTime(e.end_time)}${e.classroom && e.classroom !== "—" ? `, ${e.classroom}` : ""}`} className="absolute inset-y-0 overflow-hidden rounded-[8px] bg-surface" style={{ left: `${at(start)}%`, width: `max(6px, calc(${at(end) - at(start)}% - 2px))` }}>
                    <span aria-hidden className="absolute inset-0 opacity-30" style={{ background: colorOf(e.course_code) }} />
                    <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: colorOf(e.course_code) }} />
                    {/* A narrow bar on a phone has no room for a name; the list beside it says it. */}
                    <span className={cx("relative block truncate px-2.5 text-[12.5px] font-semibold leading-9", at(end) - at(start) < 26 && "max-sm:hidden")}>{e.course_name}</span>
                  </div>
                );
              })}
            </div>
          ))}
          {!classes.length && <div className="h-9" />}
        </div>
        {minute != null && minute >= from * 60 && minute <= to * 60 && <span aria-hidden className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-ink" style={{ left: `${at(minute)}%` }} />}
      </div>
      <div aria-hidden className="relative mt-1.5 h-4 text-[11.5px] text-muted">
        {ticks.map((h, i) => <span key={h} className={cx("absolute whitespace-nowrap", i === 0 ? "" : at(h * 60) > 97 ? "-translate-x-full" : "-translate-x-1/2")} style={{ left: `${at(h * 60)}%` }}>{formatHourLabel(h)}</span>)}
      </div>
    </figure>
  );
}
