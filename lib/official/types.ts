// The timetable the university publishes, whoever it is read from. Where it comes from is a separate
// piece (source.ts), and this repository builds and works without one.

import type { DayOfWeek } from "../scheduleTypes.ts";

/** One class: a subject, a day and its hours. "" is what the university didn't say. */
export interface OfficialClass {
  code: string;
  name: string;
  group: string;
  day: DayOfWeek;
  start: string;
  end: string;
  classroom: string;
  professor: string;
  modality: string;
  status: string;
}

export interface OfficialReading {
  classes: OfficialClass[];
  /** Rows that couldn't be understood. With any, nothing counts as gone. */
  unread: number;
}

/** A class as it was last published, tied to its row on the board. */
export interface Kept extends OfficialClass {
  id: string;
  /** Since when it, or its classroom, is missing from what the university answers. One look isn't enough to believe it. */
  missing?: number;
  roomless?: number;
}

/** The Moodle course of a subject, and the dates of its term. */
export interface CourseLink {
  courseId: number;
  by: "code" | "name" | "hand";
  term: string | null;
  startsAt: number | null;
  endsAt: number | null;
}

export type ClassChangeKind = "room" | "when" | "professor" | "modality" | "status" | "added" | "removed" | "term";

export interface ClassChange {
  id: string;
  at: number;
  kind: ClassChangeKind;
  code: string;
  name: string;
  /** The row on the board, if it still has one. */
  entry: string | null;
  /** When the class is now. */
  day: DayOfWeek | null;
  start: string | null;
  from: string;
  to: string;
}

export interface PastTerm {
  term: string | null;
  startsAt: number | null;
  endsAt: number | null;
  /** When it stopped being the published one. */
  until: number;
  classes: OfficialClass[];
}

/** What the board knows about the published timetable. It travels with the schedule, so every device compares against the same one. */
export interface OfficialRecord {
  kind: "official";
  version: 1;
  /** Goes up with every change, so the same change seen by two devices is one. */
  rev: number;
  readAt: number;
  classes: Kept[];
  links: Record<string, CourseLink>;
  /** Subjects the student said aren't in Moodle. */
  apart: string[];
  /** Whether Moodle's courses were there to compare with. */
  compared: boolean;
  /** The day the classes start, when the student says it before Moodle does ("2027-01-11"). */
  from: string | null;
  changes: ClassChange[];
  past: PastTerm[];
}
