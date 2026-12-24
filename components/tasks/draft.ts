import type { CourseWork, Draft } from "@/components/app/state";
import { toISODate } from "@/lib/dateRange";
import { externalId } from "@/lib/sorter/moodle.ts";

/** A board task for something Moodle lists. It keeps Moodle's id, so the sync won't add it twice. */
export function draftFor(w: Pick<CourseWork, "title" | "course" | "item" | "dueAt" | "points">): Draft {
  const at = w.dueAt == null ? null : new Date(w.dueAt);
  return {
    title: w.title,
    subject_id: w.course?.subject?.id ?? null,
    due_date: at && toISODate(at),
    due_time: at && `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`,
    external_id: w.course && w.item ? externalId({ code: w.course.book.code }, w.item.name) : null,
    priority: (w.points ?? 0) >= 10 ? "high" : "medium",
  };
}
