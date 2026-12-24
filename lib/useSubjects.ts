"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { keepCopy, lastCopy } from "./cloud";
import { supabase } from "./supabaseClient";
import type { Subject } from "./types";

const SELECT = "id, name, color, position, created_at, updated_at";

export function useSubjects(onFail: (message: string) => void) {
  const [subjects, setSubjects] = useState<Subject[]>(() => lastCopy<Subject[]>("subjects") ?? []);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // After a local write we briefly ignore the realtime echo to avoid flicker.
  const suppressUntil = useRef(0);
  const touch = () => {
    suppressUntil.current = Date.now() + 600;
  };
  const failRef = useRef(onFail);
  failRef.current = onFail;

  const fetchAll = useCallback(async () => {
    const { data, error } = await supabase
      .from("subjects")
      .select(SELECT)
      .order("position", { ascending: true })
      .order("created_at", { ascending: true });
    if (error) {
      setError(error.message);
    } else {
      setError(null);
      setSubjects((data as Subject[]) ?? []);
      keepCopy("subjects", data ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchAll();

    const channel = supabase
      .channel("subjects-realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "subjects" },
        () => {
          if (Date.now() < suppressUntil.current) return;
          fetchAll();
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchAll]);

  /** A change that could not be saved: say so and go back to what is stored. */
  const failed = useCallback(
    (error: { message: string } | null) => {
      if (!error) return;
      failRef.current(error.message);
      fetchAll();
    },
    [fetchAll],
  );

  const maxPosition = () =>
    subjects.reduce((m, s) => Math.max(m, s.position), -1);

  const addSubject = useCallback(
    async (name: string, color: string) => {
      const clean = name.trim();
      if (!clean) return;
      touch();
      const position = maxPosition() + 1;
      const { data, error } = await supabase
        .from("subjects")
        .insert({ name: clean, color, position })
        .select(SELECT)
        .single();
      if (error) failed(error);
      else if (data) setSubjects((prev) => [...prev, data as Subject]);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [subjects],
  );

  const renameSubject = useCallback(async (id: string, name: string) => {
    const clean = name.trim();
    if (!clean) return;
    touch();
    setSubjects((prev) => prev.map((s) => (s.id === id ? { ...s, name: clean } : s)));
    const { error } = await supabase.from("subjects").update({ name: clean }).eq("id", id);
    failed(error);
  }, [failed]);

  const setColor = useCallback(async (id: string, color: string) => {
    touch();
    setSubjects((prev) => prev.map((s) => (s.id === id ? { ...s, color } : s)));
    const { error } = await supabase.from("subjects").update({ color }).eq("id", id);
    failed(error);
  }, [failed]);

  const removeSubject = useCallback(async (id: string) => {
    touch();
    setSubjects((prev) => prev.filter((s) => s.id !== id));
    // tasks.subject_id is ON DELETE SET NULL, so affected tasks just lose their chip.
    const { error } = await supabase.from("subjects").delete().eq("id", id);
    failed(error);
  }, [failed]);

  return {
    subjects,
    loading,
    error,
    addSubject,
    renameSubject,
    setColor,
    removeSubject,
  };
}
