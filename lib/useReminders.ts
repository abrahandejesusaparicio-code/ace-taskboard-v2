"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { daysBetween, parseISODate, toISODate, today } from "./dateRange";
import { disk } from "./disk";
import { askPermission, notify, permission as readPermission, turnOff, type Permission } from "./notify";
import { DEMO } from "./pulse/demoFlag.ts";
import type { Task } from "./types";

export type ReminderKind = "overdue" | "today" | "soon" | "high";

export interface Reminder {
  task: Task;
  kind: ReminderKind;
}

const DUE_SOON_DAYS = 2; // due within the next N days counts as "soon"

/** Rank reminders: overdue → due today → high priority → due soon. */
const ORDER: Record<ReminderKind, number> = { overdue: 0, today: 1, high: 2, soon: 3 };

/**
 * What to remind about (overdue, due today, due soon, high priority), plus one summary
 * notification per day when the app opens.
 */
export function useReminders(tasks: Task[], t: (es: string, en: string) => string) {
  const [permission, setPermission] = useState<Permission>(readPermission);

  const reminders = useMemo<Reminder[]>(() => {
    const t0 = today();
    const out: Reminder[] = [];
    for (const task of tasks) {
      if (task.completed) continue;
      let kind: ReminderKind | null = null;
      const due = task.due_date ? parseISODate(task.due_date) : null;
      if (due) {
        const delta = daysBetween(t0, due); // <0 overdue, 0 today, >0 future
        kind = delta < 0 ? "overdue" : delta === 0 ? "today" : delta <= DUE_SOON_DAYS ? "soon" : null;
      }
      // High priority always surfaces, even without a date.
      if (!kind && task.priority === "high") kind = "high";
      if (kind) out.push({ task, kind });
    }
    return out.sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
  }, [tasks]);

  const requestPermission = useCallback(async () => setPermission(await askPermission(t("Así se verán los avisos.", "This is how notifications will look."))), [t]);
  const silence = useCallback(() => setPermission(turnOff()), []);

  const count = reminders.length;
  useEffect(() => {
    if (DEMO || permission !== "granted" || !count) return;
    const key = "reminders-shown-on";
    const day = toISODate(today());
    if (disk.getItem(key) === day) return;
    disk.setItem(key, day);
    notify(t("Tareas que piden atención", "Tasks that need attention"), t(`${count} ${count === 1 ? "tarea vencida, próxima o importante" : "tareas vencidas, próximas o importantes"}.`, `${count} ${count === 1 ? "task is" : "tasks are"} overdue, due soon or important.`), "reminders");
  }, [permission, count, t]);

  return { reminders, permission, requestPermission, silence };
}
