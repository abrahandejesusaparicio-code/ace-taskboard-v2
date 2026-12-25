// A made-up term, always halfway through no matter when it is opened, with one course in
// every situation the app knows about. Nothing here comes from a real student.

import type { Fields } from "../ace-ops/store.ts";
import type { Change } from "../grades/history.ts";
import { DEFAULT_POLICY } from "../grades/policy.ts";
import type { CourseOverrides, Gradebook, GradeCategory, GradeItem } from "../grades/types.ts";
import type { ClassChange, OfficialRecord } from "../official/types.ts";
import type { DayOfWeek } from "../scheduleTypes.ts";
import { externalId } from "../sorter/moodle.ts";
import { demoAssignments } from "./demoAssignments.ts";
import { emptyData, type PulseData } from "./storage.ts";
import type { Outcome } from "./sync.ts";

const DAY = 86_400_000;

interface Spec {
  name: string;
  /** Grade already in, and how many days ago it arrived. */
  g?: number;
  ago?: number;
  /** Days from today until it is due. */
  due?: number;
  module?: string;
  submitted?: boolean;
  /** Quiz attempts: [allowed, used]. */
  tries?: [number, number];
  /** Days from today until it closes for good; by default it never does. */
  closes?: number;
  max?: number;
}
type CategorySpec = [name: string, percent: number, items: Spec[], expected?: number];
interface CourseSpec {
  id: number;
  code: string;
  name: string;
  color: string;
  /** Days since it ended; running when missing. */
  ended?: number;
  plan: boolean;
  credits?: number;
  cats: CategorySpec[];
}

const COURSES: CourseSpec[] = [
  {
    id: 9001, code: "MAT-012A", name: "Cálculo Integral", color: "#5b7fa6", plan: true, credits: 4,
    cats: [
      ["Talleres", 20, [{ name: "Taller 1: Antiderivadas", g: 78, ago: 45 }, { name: "Taller 2: Sustitución", g: 65, ago: 30 }, { name: "Taller 3: Integración por partes", due: 3 }], 5],
      ["Parciales", 40, [{ name: "Parcial 1", g: 58, ago: 36, module: "manual" }, { name: "Parcial 2", g: 62, ago: 2, module: "manual" }], 3],
      ["Quices", 10, [{ name: "Quiz 1: Regla de la cadena", g: 80, ago: 20, module: "quiz", due: 5, closes: 5, tries: [2, 1] }, { name: "Quiz 2: Sumas de Riemann", g: 70, ago: 12, module: "quiz", due: -13, closes: -13, tries: [2, 2] }, { name: "Quiz 3: Áreas entre curvas", module: "quiz", due: 1, closes: 1, tries: [2, 0] }]],
      ["Examen final", 30, [{ name: "Examen final", due: 31 }]],
    ],
  },
  {
    id: 9002, code: "FIS-015A", name: "Física Aplicada III", color: "#b0664f", plan: true, credits: 4,
    cats: [
      ["Reportes de laboratorio", 30, [{ name: "Reporte 1: Óptica geométrica", g: 70, ago: 40 }, { name: "Reporte 2: Difracción", g: 0, ago: 25 }, { name: "Reporte 3: Interferencia", submitted: true, due: -4 }, { name: "Reporte 4: Polarización", due: 6 }]],
      ["Parciales", 40, [{ name: "Parcial 1", g: 52, ago: 34, module: "manual" }, { name: "Parcial 2", g: 65, ago: 9, module: "manual" }], 3],
      ["Examen final", 30, [{ name: "Examen final", due: 33 }]],
    ],
  },
  {
    id: 9003, code: "MAT-030", name: "Estadística", color: "#8a78a8", plan: true, credits: 3,
    cats: [
      ["Foros", 10, [{ name: "Foro 1: Variables", g: 100, ago: 44, module: "forum" }, { name: "Foro 2: Muestreo", g: 90, ago: 23, module: "forum" }, { name: "Foro 3: Probabilidad", module: "assign", due: 2 }]],
      ["Tareas", 30, [{ name: "Tarea 1: Tablas de frecuencia", g: 88, ago: 38 }, { name: "Tarea 2: Medidas de dispersión", g: 92, ago: 24 }, { name: "Tarea 3: Distribución normal", g: 79, ago: 6 }, { name: "Tarea 4: Intervalos de confianza", due: 8 }]],
      ["Proyecto", 25, [{ name: "Proyecto: Encuesta estudiantil", due: 24 }]],
      ["Parciales", 35, [{ name: "Parcial 1", g: 84, ago: 27, module: "manual" }, { name: "Parcial 2", due: -3 }, { name: "Parcial 3", due: 11 }], 3],
    ],
  },
  {
    id: 9004, code: "FIS-012", name: "Programación III", color: "#5f8a72", plan: true, credits: 3,
    cats: [
      ["Prácticas", 40, [{ name: "Práctica 1: Clases", g: 98, ago: 42 }, { name: "Práctica 2: Herencia", g: 100, ago: 31 }, { name: "Práctica 3: Colecciones", g: 95, ago: 19 }, { name: "Práctica 4: Archivos", g: 100, ago: 7 }]],
      ["Proyecto", 35, [{ name: "Proyecto: Sistema de inventario", g: 96, ago: 4 }]],
      ["Examen final", 25, [{ name: "Examen final", due: 22 }]],
    ],
  },
  {
    id: 9005, code: "IMP-031", name: "Dibujo Asistido", color: "#a9814a", plan: true, credits: 2,
    cats: [
      ["Láminas", 50, [{ name: "Lámina 1", g: 60, ago: 41 }, { name: "Lámina 2", g: 48, ago: 28 }, { name: "Lámina 3", g: 35, ago: 17 }, { name: "Lámina 4", g: 70, ago: 5 }]],
      ["Parcial", 25, [{ name: "Parcial práctico", g: 44, ago: 15, module: "manual" }]],
      ["Proyecto final", 25, [{ name: "Proyecto final: Pieza mecánica", due: 14 }]],
    ],
  },
  {
    id: 9006, code: "EDU-110", name: "Ética Profesional", color: "#6f7f78", plan: false, credits: 2,
    cats: [
      ["Foros", 30, [{ name: "Foro 1: Dilemas", g: 90, ago: 33, module: "forum" }, { name: "Foro 2: Código de ética", g: 85, ago: 11, module: "forum" }]],
      ["Ensayo", 45, [{ name: "Ensayo: Responsabilidad social", g: 88, ago: 10 }]],
      ["Estudio de caso", 25, [{ name: "Estudio de caso final", due: 17 }]],
    ],
  },
  { id: 8001, code: "MAT-011A", name: "Cálculo Diferencial", color: "#5b7fa6", ended: 95, plan: false, credits: 4, cats: [["Talleres", 30, [{ name: "Taller 1", g: 82, ago: 170 }, { name: "Taller 2", g: 76, ago: 140 }]], ["Parciales", 40, [{ name: "Parcial 1", g: 61, ago: 150 }, { name: "Parcial 2", g: 74, ago: 115 }]], ["Examen final", 30, [{ name: "Examen final", g: 78, ago: 97 }]]] },
  { id: 8002, code: "FIS-014A", name: "Física Aplicada II", color: "#b0664f", ended: 95, plan: false, credits: 4, cats: [["Laboratorios", 25, [{ name: "Reporte 1", g: 90, ago: 160 }, { name: "Reporte 2", g: 94, ago: 130 }]], ["Parciales", 45, [{ name: "Parcial 1", g: 72, ago: 145 }, { name: "Parcial 2", g: 81, ago: 110 }]], ["Examen final", 30, [{ name: "Examen final", g: 80, ago: 98 }]]] },
  { id: 8003, code: "FIS-009", name: "Programación II", color: "#5f8a72", ended: 95, plan: false, credits: 3, cats: [["Prácticas", 60, [{ name: "Práctica 1", g: 100, ago: 155 }, { name: "Práctica 2", g: 92, ago: 125 }]], ["Proyecto", 40, [{ name: "Proyecto", g: 95, ago: 100 }]]] },
];

/** 23:59 in Panama, `days` from today. */
const dueAt = (now: number, days: number) => {
  const day = new Date(now - 5 * 3_600_000 + days * DAY).toISOString().slice(0, 10);
  return Date.parse(`${day}T23:59:00-05:00`);
};

function termOf(at: number) {
  const d = new Date(at);
  return `${String(d.getFullYear() % 100).padStart(2, "0")}-0${Math.floor(d.getMonth() / 4) + 1}`;
}

/** What Moodle does after every grade: weights only count what is graded so far. */
function aggregate(c: CourseSpec, book: Omit<Gradebook, "categories" | "total">): Gradebook {
  const scoresIn = (k: number) => book.items.filter((i) => i.categoryId === `${c.id}${k}` && i.score != null).map((i) => i.score!);
  const live = c.cats.reduce((s, [, pct], k) => s + (scoresIn(k).length ? pct : 0), 0);
  const categories: GradeCategory[] = c.cats.map(([name, pct], k) => {
    const known = scoresIn(k);
    const score = known.length ? known.reduce((s, x) => s + x, 0) / known.length : null;
    return { id: `${c.id}${k}`, name, parentId: null, score, weight: score == null ? 0 : pct / live, weightStatus: score == null ? "novalue" : null };
  });
  const items = book.items.map((i) => {
    const n = scoresIn(Number(i.categoryId!.slice(String(c.id).length))).length;
    return { ...i, weight: i.score == null ? 0 : 1 / n, weightStatus: i.score == null ? ("novalue" as const) : null };
  });
  const score = categories.reduce((s, k) => s + (k.score ?? 0) * (k.weight ?? 0), 0);
  const max = c.cats.length * 100;
  return { ...book, items, categories, total: { raw: (score / 100) * max, min: 0, max, score } };
}

function toBook(c: CourseSpec, now: number): Gradebook {
  const items: GradeItem[] = [];
  let n = 0;
  c.cats.forEach(([, , list], k) => {
    const id = `${c.id}${k}`;
    for (const i of list) {
      n++;
      const kind = i.module ?? "assign";
      const due = i.due == null ? null : dueAt(now, i.due);
      items.push({
        id: `${c.id}-${n}`, name: i.name, module: kind, instance: null, cmid: kind === "manual" ? null : c.id * 100 + n, categoryId: id,
        min: 0, max: i.max ?? 100, raw: i.g ?? null, score: i.g ?? null,
        weight: null, weightStatus: null, hidden: false,
        gradedAt: i.g != null ? now - (i.ago ?? 1) * DAY : null, opensAt: null, dueAt: due, closesAt: i.closes == null ? null : dueAt(now, i.closes),
        submitted: i.g != null || i.submitted === true, online: kind !== "forum",
        attempts: i.tries ? { allowed: i.tries[0], used: i.tries[1], method: "highest" } : null, url: null,
      });
    }
  });
  const endsAt = c.ended ? now - c.ended * DAY : now + 38 * DAY;
  return aggregate(c, { courseId: c.id, code: c.code, name: c.name, term: termOf(c.ended ? now - 125 * DAY : now), startsAt: endsAt - 105 * DAY, endsAt, url: "", items, fetchedAt: now });
}

export function demoData(now = Date.now()): PulseData {
  const books = Object.fromEntries(COURSES.map((c) => [c.id, toBook(c, now)]));
  const overrides: Record<string, CourseOverrides> = {};
  for (const c of COURSES) {
    if (!c.plan) continue;
    overrides[c.id] = {
      complete: true, credits: c.credits, updatedAt: now - 40 * DAY,
      weights: Object.fromEntries(c.cats.map(([, pct], k) => [`${c.id}${k}`, pct])),
      expected: Object.fromEntries(c.cats.map(([, , list, expected], k) => [`${c.id}${k}`, expected ?? list.length])),
    };
  }
  const change = (days: number, courseId: number, item: string, points: number, from: number | null = null): Change => {
    const book = books[courseId];
    const it = book.items.find((i) => i.name === item)!;
    return { id: `${courseId}:graded:${it.id}`, at: now - days * DAY, kind: from == null ? "graded" : "regraded", courseId, courseName: book.name, itemId: it.id, itemName: it.name, from, to: it.score, points };
  };
  const assignments = demoAssignments(Object.values(books), now - 12 * 60_000);
  const guide = assignments.find((a) => a.title.startsWith("Taller 3"))!;
  return {
    ...emptyData(),
    books, overrides, policy: DEFAULT_POLICY,
    assignments: Object.fromEntries(assignments.map((a) => [a.cmid, a])),
    changes: [
      { id: `${guide.courseId}:files_changed:${guide.cmid}`, at: now - DAY, kind: "files_changed", courseId: guide.courseId, courseName: books[guide.courseId].name, itemName: guide.title, cmid: guide.cmid, from: null, to: guide.files[0].name },
      { id: "9004:status", at: now - 4 * DAY + 1, kind: "status_changed", courseId: 9004, courseName: "Programación III", from: "on_track", to: "secured" },
      change(2, 9001, "Parcial 2", 8.3),
      change(4, 9004, "Proyecto: Sistema de inventario", 33.6),
      change(5, 9005, "Lámina 4", 8.8),
      change(6, 9003, "Tarea 3: Distribución normal", 5.9),
    ].sort((a, b) => b.at - a.at) as Change[],
    effort: { "9001-3": 3, "9002-4": 4, "9003-8": 12 },
    surveys: [
      { id: 1, courseId: 9001, cmid: 1, name: "Envíanos tu opinión: Módulo 3", courseName: "Cálculo Integral" },
      { id: 2, courseId: 9003, cmid: 2, name: "Envíanos tu opinión: Módulo 2", courseName: "Estadística" },
      { id: 3, courseId: 9003, cmid: 3, name: "Envíanos tu opinión: Módulo 3", courseName: "Estadística" },
    ],
    sync: Object.fromEntries((["tasks", "grades", "surveys"] as const).map((p) => [p, { state: "ok", at: now - 12 * 60_000, tried: now - 12 * 60_000, message: null, auth: false }])) as PulseData["sync"],
    readUntil: now - 5 * DAY,
  };
}

/** Grades that "arrive" one by one each time the demo is synced. */
const ARRIVALS: [courseId: number, item: string, score: number][] = [
  [9002, "Reporte 3: Interferencia", 96],
  [9003, "Foro 3: Probabilidad", 95],
  [9001, "Quiz 3: Áreas entre curvas", 88],
];

/** A made-up run of the sync, through the same door as a real one. */
export function demoRun(data: PulseData, now = Date.now()): Outcome {
  const next = ARRIVALS.find(([id, name]) => data.books[id]?.items.some((i) => i.name === name && i.score == null));
  const books = Object.values(data.books)
    .filter((b) => b.courseId >= 9000)
    .map((b) => {
      if (b.courseId !== next?.[0]) return { ...b, fetchedAt: now };
      const items = b.items.map((i) => (i.name === next[1] ? { ...i, raw: next[2], score: next[2], gradedAt: now, submitted: true } : i));
      return aggregate(COURSES.find((c) => c.id === b.courseId)!, { ...b, items, fetchedAt: now });
    });
  return {
    at: now, tasks: { ok: true, value: [] }, surveys: { ok: true, value: data.surveys },
    grades: { ok: true, value: { userId: 0, books, assignments: demoAssignments(books, now), listed: Object.keys(data.books).map(Number), failed: [], partial: false } },
  };
}

/** The board's tables for the same term: tasks, subjects and a week of classes. */
export function demoTables(now = Date.now()): Record<string, Fields[]> {
  const running = COURSES.filter((c) => !c.ended);
  const iso = (at: number) => new Date(at - 5 * 3_600_000).toISOString();
  const subjects: Fields[] = running.map((c, i) => ({ id: `s${c.id}`, name: c.name, color: c.color, position: i }));
  const tasks: Fields[] = running.flatMap((c) =>
    c.cats.flatMap(([, , list]) =>
      list.filter((i) => i.due != null && (i.g == null || i.ago! < 8)).map((i) => {
        const at = iso(dueAt(now, i.due!));
        const done = i.g != null || i.submitted === true;
        return {
          id: `t${c.id}-${i.name}`, title: i.name, subject_id: `s${c.id}`, completed: done, due_date: at.slice(0, 10), due_time: at.slice(11, 16),
          priority: i.due! <= 3 ? "high" : i.due! <= 10 ? "medium" : "low", source: "moodle", external_id: externalId({ code: c.code }, i.name),
          status_note: done ? "Entregada en Moodle" : null,
        };
      }),
    ),
  );
  const own = (title: string, days: number | null, priority: string, subject: string | null, completed = false) => ({
    title, priority, completed, subject_id: subject, due_date: days == null ? null : iso(dueAt(now, days)).slice(0, 10), due_time: null, source: "manual",
  });
  tasks.push(own("Repasar series antes del parcial", 4, "medium", "s9001"), own("Pedir los apuntes de difracción", 0, "medium", "s9002"), own("Renovar el carnet estudiantil", null, "low", null), own("Leer el capítulo 6", -1, "medium", "s9006", true));
  tasks.forEach((t, i) => (t.position = i));

  const week: [number, DayOfWeek, string, string, string][] = [
    [9001, "monday", "08:00", "09:40", "B-204"], [9002, "monday", "10:00", "11:40", "Lab 3"], [9003, "tuesday", "08:00", "09:40", "Virtual"],
    [9004, "tuesday", "13:00", "15:30", "C-110"], [9001, "wednesday", "08:00", "09:40", "B-204"], [9005, "wednesday", "18:00", "20:30", "Taller 1"],
    [9002, "thursday", "10:00", "11:40", "B-108"], [9006, "thursday", "19:00", "20:40", "Virtual"], [9003, "friday", "08:00", "09:40", "Virtual"], [9004, "saturday", "08:00", "10:30", "C-110"],
  ];
  const spec = (id: number) => running.find((c) => c.id === id)!;
  const id = (i: number) => `c${i}`;
  // Published by the university, with one class that moved to another room and one that starts later.
  const change = (i: number, kind: ClassChange["kind"], days: number, from: string, to: string): ClassChange => {
    const [course, day, start] = week[i];
    return { id: `cambio-${i}`, at: now - days * DAY, kind, code: spec(course).code, name: spec(course).name, entry: id(i), day, start, from, to };
  };
  const official: OfficialRecord = {
    kind: "official", version: 1, rev: 3, readAt: now - 25 * 60_000, compared: true, from: null, apart: [], past: [],
    classes: week.map(([course, day, start, end, classroom], i) => ({ id: id(i), code: spec(course).code, name: spec(course).name, group: "1", day, start, end, classroom, professor: "", modality: classroom === "Virtual" ? "Virtual" : "Presencial", status: "Matriculada" })),
    links: Object.fromEntries(running.map((c) => [c.code, { courseId: c.id, by: "code" as const, term: null, startsAt: now - 60 * DAY, endsAt: now + 45 * DAY }])),
    changes: [change(6, "room", 1, "Lab 3", "B-108"), change(9, "when", 4, "saturday 07:30-10:00", "saturday 08:00-10:30")],
  };
  return {
    subjects, tasks,
    courses: running.map((c, i) => ({ code: c.code, name: c.name, course_group: "G1", modality: "Presencial", professor: "", position: i })),
    schedule_entries: week.map(([course, day, start_time, end_time, classroom], i) => ({ id: id(i), course_code: spec(course).code, course_name: spec(course).name, professor: "", classroom, day, start_time, end_time, course_group: "G1", modality: classroom === "Virtual" ? "Virtual" : "Presencial", position: i })),
    schedule_profile: [{ singleton: true, university: "Universidad de ejemplo", student_name: "Estudiante de ejemplo", student_id: "", degree: "Ingeniería", original_snapshot: official as unknown as Fields }],
    sync_status: [{ id: "moodle", last_run_at: new Date(now - 12 * 60_000).toISOString(), ok: true, summary: "sin cambios" }],
  };
}
