// Exams are often taken in class: Moodle has nothing handed in, goes on listing them, and one day the
// teacher writes the score. So an exam whose date passed is waiting for its grade. It isn't late, and
// not having handed anything in is never a zero.

const EXAM = /\b(parcial(es)?|prcial|exam(en|enes|s)?|semestral(es)?|midterms?|finals?)\b/;
/** Named after an exam without being one: a study guide, the practice before it. */
const ABOUT = /^(guia|practica|repaso|taller|tarea|laboratorio|lab|informe|reporte|proyecto|trabajo|simulacro|ejercicios?|temario|foro|homework|project|review|study|practice|avance|entrega|presentacion)\b/;
const DAY = 86_400_000;
/** While Moodle still takes files, it could be one that has to be uploaded. */
const STILL_UPLOADS = 2 * DAY;

export function isExam(title: string): boolean {
  const said = title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  return EXAM.test(said) && !ABOUT.test(said);
}

/** An exam that already happened, as far as its dates say. `takes`: Moodle still accepts files for it. */
export function awaitsGrade(title: string, { dueAt, closesAt, takes }: { dueAt: number | null; closesAt: number | null; takes: boolean }, now: number): boolean {
  if (!isExam(title)) return false;
  if (closesAt != null && closesAt < now) return true;
  return dueAt != null && dueAt < now && (!takes || now - dueAt > STILL_UPLOADS);
}
