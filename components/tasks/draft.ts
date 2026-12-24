import type { CourseWork, Draft } from "@/components/app/state";
import { toISODate } from "@/lib/dateRange";
import type { Assignment } from "@/lib/moodle/assignments.ts";
import { boardKey } from "@/lib/pulse/link.ts";

/** A board task for something Moodle lists. It keeps Moodle's id, so the sync won't add it twice. */
export function draftFor(w: Pick<CourseWork, "title" | "course" | "cmid" | "dueAt" | "points">, assignments: Assignment[]): Draft {
  const at = w.dueAt == null ? null : new Date(w.dueAt);
  return {
    title: w.title,
    subject_id: w.course?.subject?.id ?? null,
    due_date: at && toISODate(at),
    due_time: at && `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`,
    external_id: w.course && w.cmid != null ? boardKey(w.course.book, w, assignments) : null,
    priority: (w.points ?? 0) >= 10 ? "high" : "medium",
  };
}
