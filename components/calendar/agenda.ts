"use client";

import { useMemo } from "react";
import { useApp, type CourseWork } from "@/components/app/state";
import { toISODate } from "@/lib/dateRange";
import { isSettled } from "@/lib/pulse/work.ts";

export const isDone = (w: CourseWork) => !!w.task?.completed;

/** Every dated thing by day: the board's tasks and what only Moodle lists. */
export function useAgenda() {
  const { tasks, about, work } = useApp();
  return useMemo(() => {
    const all = [...tasks.tasks.map(about), ...work.filter((w) => !w.task)];
    const days = new Map<string, CourseWork[]>();
    for (const w of all) {
      if (w.dueAt == null) continue;
      const day = toISODate(new Date(w.dueAt));
      days.set(day, [...(days.get(day) ?? []), w]);
    }
    for (const list of days.values()) list.sort((a, b) => Number(isSettled(a)) - Number(isSettled(b)) || a.dueAt! - b.dueAt!);
    return {
      on: (d: Date) => days.get(toISODate(d)) ?? [],
      undated: all.filter((w) => w.task && w.dueAt == null && !isSettled(w)),
      coming: (from: number, to: number) => all.filter((w) => w.dueAt != null && w.dueAt >= from && w.dueAt < to && !isSettled(w)).sort((a, b) => a.dueAt! - b.dueAt!),
    };
  }, [tasks.tasks, about, work]);
}
