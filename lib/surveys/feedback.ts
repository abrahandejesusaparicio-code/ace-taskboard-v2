// The university's "Envíanos tu opinión" surveys, ported from Burden Over
// (src/moodle.rs). Finding them only reads; submitSurvey() sends answers and is only ever
// called from an explicit click on a rating.

import type { Caller, Params } from "../sorter/moodleSource.ts";

export interface Survey {
  id: number;
  courseId: number;
  cmid: number;
  name: string;
  courseName: string;
}

/** The scale the surveys use, best first. The number sent is the position in the list. */
export const RATINGS = [
  { value: 1, es: "Excelente", en: "Excellent" },
  { value: 2, es: "Muy bueno", en: "Very good" },
  { value: 3, es: "Bueno", en: "Good" },
  { value: 4, es: "Satisfactorio", en: "Satisfactory" },
  { value: 5, es: "Puede mejorar", en: "Could improve" },
] as const;

/** Moodle mixes booleans, 0/1 and "0"/"1". */
const truthy = (v: unknown) => v === true || (typeof v === "number" && v !== 0) || (typeof v === "string" && v !== "" && v !== "0" && v !== "false");
const int = (v: unknown) => (typeof v === "number" ? Math.trunc(v) : typeof v === "string" ? parseInt(v, 10) || 0 : 0);

export async function findPendingSurveys(call: Caller, userId: number, courses: { id: number; name: string }[]): Promise<Survey[]> {
  if (!courses.length) return [];
  const names = new Map(courses.map((c) => [c.id, c.name]));
  const { feedbacks = [] } = await call<any>("mod_feedback_get_feedbacks_by_courses", { courseids: courses.map((c) => c.id) });
  const all: Survey[] = feedbacks.map((f: any) => ({ id: int(f.id), courseId: int(f.course), cmid: int(f.coursemodule), name: String(f.name ?? "").split(/\s+/).join(" ").trim(), courseName: names.get(int(f.course)) ?? "" }));

  const withSurveys = [...new Set(all.map((s) => s.courseId))];
  const done = new Set<number>();
  await Promise.all(
    withSurveys.map(async (courseid) => {
      // Without completion data every survey is simply checked one by one.
      const r = await call<any>("core_completion_get_activities_completion_status", { courseid, userid: userId }).catch(() => null);
      for (const s of r?.statuses ?? []) if (int(s.state) === 1 || int(s.state) === 2) done.add(int(s.cmid));
    }),
  );
  const open = await Promise.all(
    all.filter((s) => !done.has(s.cmid)).map(async (s) => {
      const a = await call<any>("mod_feedback_get_feedback_access_information", { feedbackid: s.id, courseid: s.courseId }).catch(() => null);
      return a && !truthy(a.isalreadysubmitted) && !truthy(a.isempty) && truthy(a.cancomplete) && truthy(a.isopen) ? s : null;
    }),
  );
  return open.filter((s): s is Survey => s != null).sort((a, b) => a.courseName.localeCompare(b.courseName, "es") || a.cmid - b.cmid);
}

/** "r>>>>>Excelente|Muy Bueno<<<<<1" → radio buttons, two options. */
export function parseOptions(presentation: string): { type: string; options: string[] } {
  const cut = presentation.indexOf(">>>>>");
  const type = cut < 0 ? "r" : (presentation.slice(0, cut).trim()[0] ?? "r");
  const rest = (cut < 0 ? presentation : presentation.slice(cut + 5)).split("<<<<<")[0];
  const options = rest.split("|").map((o) => {
    const t = o.trim();
    const label = t.includes("####") ? t.slice(t.indexOf("####") + 4) : t;
    return label.replace(/<[^>]*>/g, "").trim();
  });
  return { type, options };
}

export function answerFor(item: any, rating: number): { name: string; value: string }[] {
  const typ = String(item.typ ?? "");
  const name = `${typ}_${int(item.id)}`;
  if (typ === "multichoice" || typ === "multichoicerated") {
    const { type, options } = parseOptions(String(item.presentation ?? ""));
    const pick = Math.min(Math.max(1, rating), Math.max(1, options.length));
    return [{ name: type === "c" ? `${name}[0]` : name, value: String(pick) }];
  }
  if ((typ === "textarea" || typ === "textfield") && truthy(item.required)) return [{ name, value: "Ninguno" }];
  if (typ === "numeric") return [{ name, value: String(Math.trunc(Number(String(item.presentation ?? "").split("|")[0]) || 0)) }];
  return [];
}

/** Answers every page with one rating. Throws with Moodle's own words when it refuses. */
export async function submitSurvey(call: Caller, survey: Survey, rating: number): Promise<void> {
  const base: Params = { feedbackid: survey.id, courseid: survey.courseId };
  let page = Math.max(0, int((await call<any>("mod_feedback_launch_feedback", base)).gopage));
  for (let n = 0; n < 50; n++) {
    const { items = [] } = await call<any>("mod_feedback_get_page_items", { ...base, page });
    const responses = items.filter((i: any) => truthy(i.hasvalue)).flatMap((i: any) => answerFor(i, rating));
    const r = await call<any>("mod_feedback_process_page", { ...base, page, goprevious: 0, responses });
    if (truthy(r.completed)) return;
    const next = int(r.jumpto);
    if (next === page || next < 0) {
      const why = (r.warnings ?? []).map((w: any) => w.message).filter(Boolean).join("; ");
      throw new Error(`Moodle no aceptó la página ${page + 1}. ${why}`.trim());
    }
    page = next;
  }
  throw new Error("La encuesta tiene demasiadas páginas; no la terminé.");
}
