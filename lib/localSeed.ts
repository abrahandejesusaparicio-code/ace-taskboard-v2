// Starting data for local mode: the courses and the Moodle assignments from
// October 2026, so the board has something real-looking to show. Edited data
// is kept in .ace-local/db.json (lib/ace-ops/fileStore.ts); resetting the local
// data returns here.

type Row = Record<string, unknown>;

const T = "2026-10-12T12:00:00.000Z";
const stamp = { created_at: T, updated_at: T };

const SUBJECTS: Row[] = [
  { id: "sub-fis2", name: "Física Aplicada II", color: "#2f9e7f", position: 0, ...stamp },
  { id: "sub-circ1", name: "Circuitos Eléctricos I", color: "#d08a1d", position: 1, ...stamp },
  { id: "sub-prog2", name: "Programación II", color: "#1e3a5f", position: 2, ...stamp },
];

const task = (
  id: string,
  title: string,
  subject_id: string,
  priority: "high" | "medium" | "low",
  due_date: string | null,
  due_time: string | null,
  completed: boolean,
  position: number,
): Row => ({ id, title, subject_id, priority, due_date, due_time, completed, deadline: null, position, ...stamp });

const TASKS: Row[] = [
  task("t-potencial", "Taller Potencial Eléctrico", "sub-fis2", "high", "2026-10-16", "18:00", true, 0),
  task("t-modular4", "Programación Modular Asignación No. 4", "sub-prog2", "high", "2026-10-20", "12:00", true, 1),
  task("t-taller4", "Taller 4 — desarrollar a mano y subir PDF", "sub-circ1", "high", "2026-10-20", "23:59", false, 2),
  task("t-taller6", "Taller 6 (guía para el examen)", "sub-circ1", "medium", "2026-10-16", "00:00", false, 0),
  task("t-arreglo2d", "Programa C++ con arreglo de dos dimensiones", "sub-prog2", "medium", null, null, false, 1),
  task("t-integradora", "Actividad Integradora: Agua y territorio", "sub-fis2", "low", null, null, false, 0),
];

const COURSES: Row[] = [
  { id: "c-fis2", code: "FIS-014A", name: "Física Aplicada II", course_group: "G2", modality: "Virtual", professor: "", status: "", position: 0, ...stamp },
  { id: "c-circ1", code: "IMP-08", name: "Circuitos Eléctricos I", course_group: "G1", modality: "Virtual", professor: "Orlando Pérez", status: "", position: 1, ...stamp },
  { id: "c-prog2", code: "FIS-009", name: "Programación II", course_group: "G1", modality: "Virtual", professor: "Rogelio Medrano", status: "", position: 2, ...stamp },
];

// A SAMPLE week of classes so the weekly schedule has something to show locally.
// The times are placeholders, not the real ULatina schedule: import the real one
// from the board (Horario → subir PDF) or use production data.
const entry = (id: string, code: string, name: string, professor: string, day: string, start: string, end: string, position: number): Row => ({
  id,
  course_code: code,
  course_name: name,
  professor,
  classroom: "Virtual",
  day,
  start_time: start,
  end_time: end,
  course_group: "",
  modality: "Virtual",
  position,
  is_custom: false,
  ...stamp,
});

const SCHEDULE_ENTRIES: Row[] = [
  entry("e-fis-lun", "FIS-014A", "Física Aplicada II", "", "monday", "18:00", "19:40", 0),
  entry("e-fis-mie", "FIS-014A", "Física Aplicada II", "", "wednesday", "18:00", "19:40", 0),
  entry("e-prog-mar", "FIS-009", "Programación II", "Rogelio Medrano", "tuesday", "18:00", "19:40", 0),
  entry("e-prog-vie", "FIS-009", "Programación II", "Rogelio Medrano", "friday", "18:00", "19:40", 0),
  entry("e-circ-jue", "IMP-08", "Circuitos Eléctricos I", "Orlando Pérez", "thursday", "19:50", "21:30", 0),
  entry("e-circ-sab", "IMP-08", "Circuitos Eléctricos I", "Orlando Pérez", "saturday", "08:00", "10:30", 0),
];

const SCHEDULE_PROFILE: Row[] = [
  { id: "profile", singleton: true, university: "Universidad Latina de Panamá", student_name: "Ace", student_id: "", degree: "", original_snapshot: null, ...stamp },
];

export const LOCAL_SEED: Record<string, Row[]> = {
  subjects: SUBJECTS,
  tasks: TASKS,
  courses: COURSES,
  schedule_entries: SCHEDULE_ENTRIES,
  schedule_profile: SCHEDULE_PROFILE,
};
