"use client";

import { useEffect } from "react";
import { toISODate } from "./dateRange";
import { disk } from "./disk";
import { notify, type Permission } from "./notify";
import { DEMO } from "./pulse/demoFlag.ts";
import type { ScheduleEntry } from "./scheduleTypes";
import { formatDuration, formatTime, timeToMinutes } from "./scheduleTime";

/** Minutes before the start at which to notify. */
export const REMINDER_OFFSETS = [120, 90, 10, 5] as const;

/** Minutes a reminder may be late: a minimized window is checked less often, and a laptop sleeps. */
const GRACE = 3;

const KEY = "class-reminders-fired";

/**
 * A notification 2 h, 1 h 30, 10 and 5 minutes before each of today's classes, while the
 * app is open. Each one fires once per day, even across reloads.
 */
export function useClassReminders(todayEntries: ScheduleEntry[], permission: Permission, t: (es: string, en: string) => string) {
  useEffect(() => {
    if (DEMO || permission !== "granted" || !todayEntries.length) return;
    const check = () => {
      const now = new Date();
      const minute = now.getHours() * 60 + now.getMinutes();
      const day = toISODate(now);
      let fired: { day: string; keys: string[] };
      try {
        fired = JSON.parse(disk.getItem(KEY) ?? "null") ?? { day, keys: [] };
      } catch {
        fired = { day, keys: [] };
      }
      if (fired.day !== day) fired = { day, keys: [] };
      for (const entry of todayEntries) {
        const left = timeToMinutes(entry.start_time) - minute;
        for (const offset of REMINDER_OFFSETS) {
          const key = `${entry.id}-${offset}`;
          if (left > offset || left <= offset - GRACE || fired.keys.includes(key)) continue;
          fired.keys.push(key);
          const room = entry.classroom && entry.classroom !== "—" ? ` · ${entry.classroom}` : "";
          notify(t(`${entry.course_name} empieza en ${formatDuration(left)}`, `${entry.course_name} starts in ${formatDuration(left)}`), `${formatTime(entry.start_time)}${room}`, key);
        }
      }
      disk.setItem(KEY, JSON.stringify(fired));
    };
    check();
    const timer = setInterval(check, 30_000);
    return () => clearInterval(timer);
  }, [permission, todayEntries, t]);
}
