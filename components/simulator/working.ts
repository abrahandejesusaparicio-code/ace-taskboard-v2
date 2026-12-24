"use client";

// The what-if being tried right now. It survives moving to another screen, not closing the
// app: what should last is saved as a scenario, on purpose.

import { useCallback, useEffect, useState } from "react";
import type { Course } from "@/components/app/state";
import { canSimulate, emptySim, simulate, withEqualWeights, type CourseSim, type Scenario, type SimResult } from "@/lib/grades/simulate.ts";
import type { PulseData } from "@/lib/pulse/storage.ts";
import type { ResolvedCourse } from "@/lib/grades/types.ts";

export interface Working {
  /** The saved scenario it comes from. */
  id: string | null;
  name: string;
  /** null = the passing grade. */
  target: number | null;
  courses: Record<string, CourseSim>;
  createdAt: number | null;
}
const blank = (): Working => ({ id: null, name: "", target: null, courses: {}, createdAt: null });
let kept: Working | null = null;

export const isTouched = (s?: CourseSim) => !!s && (Object.keys(s.scores).length > 0 || s.reopened.length > 0 || !!s.equalWeights);

export function useWorking() {
  const [w, setW] = useState<Working>(() => kept ?? blank());
  useEffect(() => void (kept = w), [w]);
  const setCourse = useCallback((id: number, change: (s: CourseSim) => CourseSim) => setW((x) => ({ ...x, courses: { ...x.courses, [id]: change(x.courses[id] ?? emptySim()) } })), []);
  const load = useCallback((s: Scenario) => setW({ id: s.id, name: s.name, target: s.target, courses: s.courses, createdAt: s.createdAt }), []);
  return { w, setW, setCourse, load, clear: useCallback(() => setW(blank()), []) };
}

export interface Run {
  c: Course;
  course: ResolvedCourse;
  sim: CourseSim;
  r: SimResult;
  touched: boolean;
  /** The final this what-if gives; the real one while nothing was changed. */
  final: number | null;
}

/** null when the weights are missing and the student didn't ask for equal ones. */
export function run(c: Course, sim: CourseSim = emptySim(), target: number, data: PulseData, now: number): Run | null {
  const course = sim.equalWeights ? withEqualWeights(c.book, data.overrides[c.id] ?? {}, data.policy, now) : c.a.course;
  if (!canSimulate(course)) return null;
  const r = simulate(course, sim, target);
  const touched = isTouched(sim);
  return { c, course, sim, r, touched, final: touched ? r.final : (c.a.final?.value ?? r.final) };
}
