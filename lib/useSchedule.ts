"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { whose } from "./account/account.ts";
import { keepCopy, lastCopy } from "./cloud";
import { follow } from "./live";
import { supabase } from "./supabaseClient";
import {
  courseColor,
  type Course,
  type CourseColor,
  type DayOfWeek,
  type ScheduleEntry,
  type ScheduleProfile,
} from "./scheduleTypes";
import type { Gradebook } from "./grades/types.ts";
import { isRecord, take } from "./official/timetable.ts";
import type { ClassChange, OfficialReading, OfficialRecord } from "./official/types.ts";

const PROFILE_SELECT =
  "id, university, student_name, student_id, degree, original_snapshot, created_at, updated_at";
const COURSE_SELECT =
  "id, code, name, course_group, modality, professor, status, position, created_at, updated_at";
const ENTRY_SELECT =
  "id, course_code, course_name, professor, classroom, day, start_time, end_time, course_group, modality, position, is_custom, created_at, updated_at";

/** A class block ready to insert (no id/timestamps yet). */
export interface NewEntry {
  course_code: string;
  course_name: string;
  professor: string;
  classroom: string;
  day: DayOfWeek;
  start_time: string;
  end_time: string;
  course_group: string;
  modality: string;
  is_custom: boolean;
}

/** Another device put the same row there a moment before. */
const repeated = (error: { message: string } | null) => (error as { code?: string } | null)?.code === "23505";
/** With nothing new to say, the date of the last look is shared now and then. */
const SAID_AGAIN = 6 * 3_600_000;

interface Copy {
  profile: ScheduleProfile | null;
  courses: Course[];
  entries: ScheduleEntry[];
}

export function useSchedule(onFail: (message: string) => void) {
  const [profile, setProfile] = useState<ScheduleProfile | null>(() => lastCopy<Copy>("schedule")?.profile ?? null);
  const [courses, setCourses] = useState<Course[]>(() => lastCopy<Copy>("schedule")?.courses ?? []);
  const [entries, setEntries] = useState<ScheduleEntry[]>(() => lastCopy<Copy>("schedule")?.entries ?? []);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Briefly ignore the realtime echo after a local write (avoids flicker).
  const suppressUntil = useRef(0);
  const touch = () => {
    suppressUntil.current = Date.now() + 700;
  };

  /** Reads it all. What it says when it can't is told as a text. */
  const fetchAll = useCallback(async (): Promise<Copy | string> => {
    const [p, c, e] = await Promise.all([
      supabase.from("schedule_profile").select(PROFILE_SELECT).maybeSingle(),
      supabase.from("courses").select(COURSE_SELECT).order("position", { ascending: true }),
      supabase
        .from("schedule_entries")
        .select(ENTRY_SELECT)
        .order("position", { ascending: true })
        .order("start_time", { ascending: true }),
    ]);
    const firstError = p.error || c.error || e.error;
    setLoading(false);
    if (firstError) {
      setError(firstError.message);
      return firstError.message;
    }
    const now: Copy = { profile: (p.data as ScheduleProfile) ?? null, courses: (c.data as Course[]) ?? [], entries: (e.data as ScheduleEntry[]) ?? [] };
    setError(null);
    setProfile(now.profile);
    setCourses(now.courses);
    setEntries(now.entries);
    keepCopy("schedule", now);
    return now;
  }, []);

  const failRef = useRef(onFail);
  failRef.current = onFail;
  /** A change that could not be saved: say so and go back to what is stored. */
  const failed = useCallback(
    (error: { message: string } | null | undefined) => {
      if (!error) return;
      failRef.current(error.message);
      fetchAll();
    },
    [fetchAll],
  );

  const here = useRef<{ id: string }[]>([]);
  here.current = [...courses, ...entries, ...(profile ? [profile] : [])];
  useEffect(() => follow("schedule-realtime", ["schedule_profile", "courses", "schedule_entries"], fetchAll, suppressUntil, (id) => here.current.some((x) => x.id === id)), [fetchAll]);

  // ── Color resolution ──────────────────────────────────────────────
  // Course code → palette index, by imported order, so colors are stable.
  const colorOrder = useMemo(() => {
    const map = new Map<string, number>();
    courses.forEach((c, i) => {
      if (c.code) map.set(c.code, i);
    });
    // Custom-only codes that aren't in the course list still get a slot.
    let next = courses.length;
    for (const e of entries) {
      if (e.course_code && !map.has(e.course_code)) map.set(e.course_code, next++);
    }
    return map;
  }, [courses, entries]);

  const colorFor = useCallback(
    (code: string): CourseColor => courseColor(code, colorOrder),
    [colorOrder],
  );

  // ── Derived schedule reads ────────────────────────────────────────
  const entriesForDay = useCallback(
    (day: DayOfWeek): ScheduleEntry[] =>
      entries
        .filter((e) => e.day === day)
        .sort((a, b) =>
          a.position !== b.position
            ? a.position - b.position
            : a.start_time.localeCompare(b.start_time),
        ),
    [entries],
  );

  const maxPosition = (day: DayOfWeek) =>
    entries.filter((e) => e.day === day).reduce((m, e) => Math.max(m, e.position), -1);

  // ── The published timetable (lib/official) ────────────────────────
  const record = useMemo(() => (isRecord(profile?.original_snapshot) ? profile.original_snapshot : null), [profile]);

  const keepRecord = async (row: ScheduleProfile | null, next: OfficialRecord) => {
    const { error } = row
      ? await supabase.from("schedule_profile").update({ original_snapshot: next }).eq("id", row.id)
      : await supabase.from("schedule_profile").insert({ singleton: true, university: "", student_name: "", student_id: "", degree: "", original_snapshot: next });
    return repeated(error) ? null : error;
  };

  /** One at a time: two at once would both start from the same board. */
  const turn = useRef<Promise<unknown>>(Promise.resolve());
  const inTurn = useCallback(<T,>(work: () => Promise<T>): Promise<T> => {
    const mine = turn.current.then(work, work);
    turn.current = mine.catch(() => {});
    return mine;
  }, []);

  /**
   * Puts on the board what the university answered. It compares with what is stored now, because another
   * device may have done it already. What is new goes first and what is over is erased last, with the
   * record in between: cut at any point, no class is missing and the next look finishes. null: the answer says nothing to go by.
   */
  const applyOfficial = useCallback(
    (reading: OfficialReading, books: Gradebook[]): Promise<ClassChange[] | null> =>
      inTurn(async () => {
        const now = await fetchAll();
        if (typeof now === "string") throw new Error(now);
        const was = isRecord(now.profile?.original_snapshot) ? now.profile.original_snapshot : null;
        const steps = take({ record: was, entries: now.entries, courses: now.courses, whose: whose() }, reading, books, Date.now());
        if (!steps) return null;
        const { entries, courses } = steps;
        suppressUntil.current = Date.now() + 15_000;
        try {
          const does = async (all: PromiseLike<{ error: { message: string } | null }>[]) => {
            const bad = (await Promise.all(all)).find((r) => r.error && !repeated(r.error))?.error;
            if (bad) throw new Error(bad.message);
          };
          await does([
            ...entries.add.map((row) => supabase.from("schedule_entries").insert(row)),
            ...courses.add.map((row) => supabase.from("courses").insert(row)),
            ...entries.change.map(({ id, patch }) => supabase.from("schedule_entries").update(patch).eq("id", id)),
            ...courses.change.map(({ code, patch }) => supabase.from("courses").update(patch).eq("code", code)),
          ]);
          const said = (r: OfficialRecord | null) => JSON.stringify({ ...r, readAt: 0 });
          if (!was || said(was) !== said(steps.record) || steps.record.readAt - was.readAt > SAID_AGAIN) {
            const error = await keepRecord(now.profile, steps.record);
            if (error) throw new Error(error.message);
          }
          await does([
            ...entries.remove.map((id) => supabase.from("schedule_entries").delete().eq("id", id)),
            ...courses.remove.map((code) => supabase.from("courses").delete().eq("code", code)),
          ]);
          return steps.news;
        } finally {
          suppressUntil.current = 0;
          await fetchAll();
        }
      }),
    [fetchAll, inTurn],
  );

  /** What the student says about it: which course is which, or when it starts. */
  const changeRecord = useCallback(
    (change: (r: OfficialRecord) => OfficialRecord) =>
      inTurn(async () => {
        const now = await fetchAll();
        if (typeof now === "string") return failRef.current(now);
        const was = isRecord(now.profile?.original_snapshot) ? now.profile.original_snapshot : null;
        const next = was && change(was);
        if (!next || next === was) return;
        failed(await keepRecord(now.profile, next));
        await fetchAll();
      }),
    [fetchAll, inTurn, failed],
  );

  // ── Edits ─────────────────────────────────────────────────────────
  /** Rename a course everywhere it appears (course list + its entries). */
  const renameCourse = useCallback(async (code: string, name: string) => {
    const clean = name.trim();
    if (!clean) return;
    touch();
    setCourses((prev) => prev.map((c) => (c.code === code ? { ...c, name: clean } : c)));
    setEntries((prev) =>
      prev.map((e) => (e.course_code === code ? { ...e, course_name: clean } : e)),
    );
    const [a, b] = await Promise.all([
      supabase.from("courses").update({ name: clean }).eq("code", code),
      supabase.from("schedule_entries").update({ course_name: clean }).eq("course_code", code),
    ]);
    failed(a.error || b.error);
  }, [failed]);

  const setCourseProfessor = useCallback(async (code: string, professor: string) => {
    const clean = professor.trim();
    touch();
    setCourses((prev) => prev.map((c) => (c.code === code ? { ...c, professor: clean } : c)));
    setEntries((prev) =>
      prev.map((e) => (e.course_code === code ? { ...e, professor: clean } : e)),
    );
    const [a, b] = await Promise.all([
      supabase.from("courses").update({ professor: clean }).eq("code", code),
      supabase.from("schedule_entries").update({ professor: clean }).eq("course_code", code),
    ]);
    failed(a.error || b.error);
  }, [failed]);

  const setEntryTime = useCallback(
    async (id: string, start_time: string, end_time: string) => {
      touch();
      setEntries((prev) =>
        prev.map((e) => (e.id === id ? { ...e, start_time, end_time } : e)),
      );
      const { error } = await supabase
        .from("schedule_entries")
        .update({ start_time, end_time })
        .eq("id", id);
      failed(error);
    },
    [failed],
  );

  const setEntryClassroom = useCallback(async (id: string, classroom: string) => {
    touch();
    setEntries((prev) => prev.map((e) => (e.id === id ? { ...e, classroom } : e)));
    const { error } = await supabase
      .from("schedule_entries")
      .update({ classroom })
      .eq("id", id);
    failed(error);
  }, [failed]);

  const addEntry = useCallback(
    async (entry: NewEntry) => {
      touch();
      const position = maxPosition(entry.day) + 1;
      const { data, error } = await supabase
        .from("schedule_entries")
        .insert({ ...entry, position })
        .select(ENTRY_SELECT)
        .single();
      if (error) failed(error);
      else if (data) setEntries((prev) => [...prev, data as ScheduleEntry]);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entries],
  );

  const deleteEntry = useCallback(async (id: string) => {
    touch();
    setEntries((prev) => prev.filter((e) => e.id !== id));
    const { error } = await supabase.from("schedule_entries").delete().eq("id", id);
    failed(error);
  }, [failed]);

  /** Persist a new ordering of a day's entries (drag-and-drop). */
  const reorderDay = useCallback(async (orderedIds: string[]) => {
    if (orderedIds.length === 0) return;
    touch();
    const posById = new Map(orderedIds.map((id, i) => [id, i]));
    setEntries((prev) =>
      prev.map((e) => (posById.has(e.id) ? { ...e, position: posById.get(e.id) as number } : e)),
    );
    const results = await Promise.all(
      orderedIds.map((id, i) =>
        supabase.from("schedule_entries").update({ position: i }).eq("id", id),
      ),
    );
    failed(results.find((r) => r.error)?.error);
  }, [failed]);

  const setProfileField = useCallback(
    async (field: "university" | "student_name" | "student_id" | "degree", value: string) => {
      if (!profile) return;
      const clean = value.trim();
      touch();
      setProfile((prev) => (prev ? { ...prev, [field]: clean } : prev));
      const { error } = await supabase
        .from("schedule_profile")
        .update({ [field]: clean })
        .eq("id", profile.id);
      failed(error);
    },
    [profile, failed],
  );

  /** Delete the entire schedule (profile, courses, entries). */
  const clearSchedule = useCallback(async () => {
    touch();
    setProfile(null);
    setCourses([]);
    setEntries([]);
    const results = await Promise.all([
      supabase.from("schedule_entries").delete().not("id", "is", null),
      supabase.from("courses").delete().not("id", "is", null),
      supabase.from("schedule_profile").delete().not("id", "is", null),
    ]);
    failed(results.find((r) => r.error)?.error);
  }, [failed]);

  return {
    profile,
    courses,
    entries,
    loading,
    error,
    colorFor,
    entriesForDay,
    record,
    applyOfficial,
    changeRecord,
    renameCourse,
    setCourseProfessor,
    setEntryTime,
    setEntryClassroom,
    addEntry,
    deleteEntry,
    reorderDay,
    setProfileField,
    clearSchedule,
  };
}
