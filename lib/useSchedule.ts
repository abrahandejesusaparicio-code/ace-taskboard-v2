"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { keepCopy, lastCopy } from "./cloud";
import { supabase } from "./supabaseClient";
import {
  courseColor,
  todayDow,
  type Course,
  type CourseColor,
  type DayOfWeek,
  type ParsedSchedule,
  type ScheduleEntry,
  type ScheduleProfile,
} from "./scheduleTypes";
import { nowHHMM, timeToMinutes } from "./scheduleTime";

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

  const fetchAll = useCallback(async () => {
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
    if (firstError) {
      setError(firstError.message);
    } else {
      setError(null);
      setProfile((p.data as ScheduleProfile) ?? null);
      setCourses((c.data as Course[]) ?? []);
      setEntries((e.data as ScheduleEntry[]) ?? []);
      keepCopy("schedule", { profile: p.data ?? null, courses: c.data ?? [], entries: e.data ?? [] });
    }
    setLoading(false);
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

  useEffect(() => {
    fetchAll();

    const channel = supabase
      .channel("schedule-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "schedule_profile" }, () => {
        if (Date.now() < suppressUntil.current) return;
        fetchAll();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "courses" }, () => {
        if (Date.now() < suppressUntil.current) return;
        fetchAll();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "schedule_entries" }, () => {
        if (Date.now() < suppressUntil.current) return;
        fetchAll();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchAll]);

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

  const todayEntries = useMemo(
    () =>
      entries
        .filter((e) => e.day === todayDow())
        .sort((a, b) => a.start_time.localeCompare(b.start_time)),
    [entries],
  );

  const currentEntry = useMemo(() => {
    const t = nowHHMM();
    return todayEntries.find((e) => e.start_time <= t && e.end_time > t) ?? null;
  }, [todayEntries]);

  const nextEntry = useMemo(() => {
    const t = nowHHMM();
    return todayEntries.find((e) => e.start_time > t) ?? null;
  }, [todayEntries]);

  const maxPosition = (day: DayOfWeek) =>
    entries.filter((e) => e.day === day).reduce((m, e) => Math.max(m, e.position), -1);

  // ── Import (replace everything) ───────────────────────────────────
  const importSchedule = useCallback(async (parsed: ParsedSchedule) => {
    touch();
    setLoading(true);

    // Wipe any existing schedule first (single-user, single schedule). If even that fails,
    // stop there: without a connection nothing gets lost.
    for (const table of ["schedule_entries", "courses", "schedule_profile"]) {
      const { error } = await supabase.from(table).delete().not("id", "is", null);
      if (!error) continue;
      setLoading(false);
      failed(error);
      return false;
    }

    const { data: profData, error: profErr } = await supabase
      .from("schedule_profile")
      .insert({
        singleton: true,
        university: parsed.university,
        student_name: parsed.studentName,
        student_id: parsed.studentId,
        degree: parsed.degree,
        original_snapshot: parsed,
      })
      .select(PROFILE_SELECT)
      .single();
    if (profErr) {
      setLoading(false);
      failed(profErr);
      return false;
    }

    const courseRows = parsed.courses.map((c, i) => ({
      code: c.code,
      name: c.name,
      course_group: c.group,
      modality: c.modality,
      professor: c.professor,
      status: c.status,
      position: i,
    }));
    const entryRows = parsed.entries
      .slice()
      .sort((a, b) => a.startTime.localeCompare(b.startTime))
      .map((e, i) => ({
        course_code: e.courseCode,
        course_name: e.courseName,
        professor: e.professor,
        classroom: e.classroom,
        day: e.day,
        start_time: e.startTime,
        end_time: e.endTime,
        course_group: e.group,
        modality: e.modality,
        position: i,
        is_custom: false,
      }));

    const [cRes, eRes] = await Promise.all([
      courseRows.length
        ? supabase.from("courses").insert(courseRows).select(COURSE_SELECT)
        : Promise.resolve({ data: [], error: null }),
      supabase.from("schedule_entries").insert(entryRows).select(ENTRY_SELECT),
    ]);
    if (cRes.error || eRes.error) {
      setLoading(false);
      failed(cRes.error || eRes.error);
      return false;
    } else {
      setProfile(profData as ScheduleProfile);
      setCourses((cRes.data as Course[]) ?? []);
      setEntries((eRes.data as ScheduleEntry[]) ?? []);
      setError(null);
    }
    setLoading(false);
    return true;
  }, [failed]);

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

  /** Restore the original imported schedule, discarding all manual edits. */
  const resetSchedule = useCallback(async () => {
    const snapshot = profile?.original_snapshot;
    if (!snapshot) return;
    await importSchedule(snapshot);
  }, [profile, importSchedule]);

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
    hasSchedule: !!profile && entries.length > 0,
    colorFor,
    entriesForDay,
    todayEntries,
    currentEntry,
    nextEntry,
    importSchedule,
    renameCourse,
    setCourseProfessor,
    setEntryTime,
    setEntryClassroom,
    addEntry,
    deleteEntry,
    reorderDay,
    setProfileField,
    resetSchedule,
    clearSchedule,
  };
}
