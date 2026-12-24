export type Priority = "high" | "medium" | "low";

export interface Task {
  id: string;
  title: string;
  priority: Priority;
  completed: boolean;
  deadline: string | null;
  subject_id: string | null;
  due_date: string | null; // ISO "YYYY-MM-DD", or null when unscheduled
  due_time: string | null; // 24h "HH:MM", or null when no specific time
  position: number;
  /** Who created it: typed in, PDF import, or the email organizer (moodle/email/chatgpt). */
  source?: TaskSource;
  /** Short note from the organizer, e.g. "Entregada en Moodle". */
  status_note?: string | null;
  /** Moodle's activity behind it: "moodle:<course code>:<normalized title>". */
  external_id?: string | null;
  /** Client-only: the optimistic id a task was created under, kept as its React key. */
  client_key?: string;
  created_at: string;
  updated_at: string;
}

export type TaskSource = "manual" | "pdf" | "moodle" | "email" | "chatgpt";

/** Sources that mean "this arrived on its own", worth announcing. */
export const AUTO_SOURCES: TaskSource[] = ["moodle", "email", "chatgpt"];

export interface Subject {
  id: string;
  name: string;
  color: string; // hex, e.g. "#c0392b"
  position: number;
  created_at: string;
  updated_at: string;
}

/** Shape returned by the AI extraction endpoint before insertion. */
export interface ExtractedTask {
  title: string;
  priority: Priority;
  deadline: string | null;
  /** Predicted subject NAME (resolved to an id client-side at import). */
  subject: string | null;
  /** ISO "YYYY-MM-DD" when the AI can derive a concrete date, else null. */
  due_date: string | null;
}

export const PRIORITIES: Priority[] = ["high", "medium", "low"];

/** Swatches offered for a subject (any other color still works). */
export const SUBJECT_SWATCHES = ["#5b7fa6", "#5f8a72", "#8a78a8", "#a9814a", "#b0664f", "#4f8f96", "#a86a86", "#6f7f78"];
