// The engine's results in words. Numbers are rounded against the reader's optimism: what
// is needed rounds up, what is possible rounds down, so 70.96 never reads as a 71.

import type { Analysis } from "./analyze.ts";
import { EPS } from "./policy.ts";
import { roundUp } from "./simulate.ts";
import { termLabel } from "./term.ts";
import type { Assumption, CourseStatus, GradePolicy, Issue, ItemState, WeightSource } from "./types.ts";

export type Lang = "es" | "en";
type Text = Record<Lang, string>;

const trim = (s: string) => (s.includes(".") ? s.replace(/\.?0+$/, "") : s);
export const roundDown = (x: number, digits = 1) => Math.floor(x * 10 ** digits + 1e-6) / 10 ** digits;

/**
 * A grade as it is, nothing padded. Next to a line to reach, a miss never reads as a hit:
 * with 71 as the line, 70.96 is written 70.9.
 */
export function grade(x: number, digits = 2, line?: number): string {
  const near = Number(x.toFixed(digits));
  return trim((line != null && near >= line && x < line - EPS ? roundDown(x, digits) : near).toFixed(digits));
}
export const needed = (x: number) => trim(roundUp(x).toFixed(1));
export const possible = (x: number) => trim(roundDown(x).toFixed(1));
/** Final-grade points and weights: one decimal is plenty. */
export const points = (x: number) => trim(x.toFixed(1));

export const STATUS: Record<CourseStatus, Text & { hint: Text }> = {
  secured: { es: "Asegurada", en: "Secured", hint: { es: "Pasas aunque saques 0 en todo lo que falta.", en: "You pass even with 0 on everything left." } },
  on_track: { es: "En camino", en: "On track", hint: { es: "Si sigues como vas, pasas.", en: "Keep going like this and you pass." } },
  recoverable: { es: "Recuperable", en: "Recoverable", hint: { es: "Como vas no alcanza, pero todavía se puede.", en: "Not enough at this pace, but still possible." } },
  critical: { es: "Crítica", en: "Critical", hint: { es: "Todavía se puede pasar, con notas muy altas.", en: "Passing is still possible, with very high scores." } },
  retake_only: { es: "Solo reválida", en: "Reválida only", hint: { es: "Ya no llega directo; queda la reválida.", en: "A direct pass is out of reach; the reválida remains." } },
  unrecoverable: { es: "No alcanza", en: "Out of reach", hint: { es: "Ni el máximo posible llega.", en: "Not even the best outcome is enough." } },
  insufficient: { es: "Faltan datos", en: "Missing data", hint: { es: "Falta información para calcularla.", en: "Not enough information to work it out." } },
};

export const STATE: Record<ItemState, Text> = {
  graded: { es: "Calificada", en: "Graded" },
  submitted: { es: "Entregada, sin nota", en: "Submitted, no grade yet" },
  open: { es: "Por entregar", en: "To do" },
  upcoming: { es: "Más adelante", en: "Upcoming" },
  planned: { es: "Sin publicar", en: "Not published yet" },
  late: { es: "Vencida, Moodle aún la acepta", en: "Overdue, Moodle still accepts it" },
  closed: { es: "Cerrada sin entrega", en: "Closed, not submitted" },
  excluded: { es: "No cuenta", en: "Doesn't count" },
  unknown: { es: "Sin nota ni fecha", en: "No grade or date" },
};

export const SOURCE: Record<WeightSource, Text> = {
  moodle: { es: "Dato de Moodle", en: "From Moodle" },
  manual: { es: "Lo escribiste tú", en: "Entered by you" },
  inferred: { es: "Deducido de los datos", en: "Worked out from the data" },
  assumed: { es: "Supuesto", en: "Assumed" },
  unknown: { es: "Desconocido", en: "Unknown" },
};

/** The one sentence a course card leads with. */
export function headline(a: Analysis, lang: Lang): string {
  const es = lang === "es";
  const T = grade(a.target);
  if (a.final) {
    // The grade itself is always next to this line, so it says how far from passing it was.
    const gap = Math.abs(a.final.value - a.target);
    const pts = gap < 0.1 ? (es ? "menos de 0.1 puntos" : "less than 0.1 points") : `${grade(gap, 1)} ${gap >= 0.95 && gap < 1.05 ? (es ? "punto" : "point") : es ? "puntos" : "points"}`;
    if (a.status === "secured") return gap < 0.1 ? (es ? "Pasaste justo." : "You just passed.") : es ? `Pasaste con ${pts} de sobra.` : `You passed with ${pts} to spare.`;
    if (a.borderline) return es ? `Te faltaron ${pts}. Si la universidad redondea, es ${T}: confírmalo.` : `You were ${pts} short. If the university rounds, that's ${T}: check.`;
    if (a.status === "retake_only") return es ? `Te faltaron ${pts}: quedas para reválida, si el curso la ofrece.` : `You were ${pts} short: reválida, if the course offers one.`;
    return es ? `Te faltaron ${pts} para llegar a ${T}.` : `You were ${pts} short of ${T}.`;
  }
  const blocking = a.issues.find((i) => i.blocking);
  if (blocking) {
    switch (blocking.code) {
      case "weights_hidden":
        return es ? "Moodle no muestra cuánto vale cada parte. Escríbelo y calculo todo." : "Moodle hides what each part is worth. Enter it and I'll do the rest.";
      case "weights_missing":
        return es ? "Falta saber cuánto vale lo que aún no tiene nota." : "I still need to know what the ungraded parts are worth.";
      case "manual_sum":
        return es ? `Los pesos que escribiste suman ${blocking.values?.sum} %, no 100 %.` : `The weights you entered add up to ${blocking.values?.sum}%, not 100%.`;
      case "inner_unknown":
        return es ? "Las actividades de una categoría pesan distinto y Moodle no dice cuánto." : "Activities in a category weigh differently and Moodle doesn't say how much.";
      default:
        return es ? "Este curso no tiene nada que calificar en Moodle." : "This course has nothing graded in Moodle.";
    }
  }
  const need = a.required;
  const floor = a.worst == null ? "" : grade(a.worst, 1, a.target);
  if (a.status === "insufficient") return es ? `Aún no hay notas. Con ${T} de promedio en todo, pasas.` : `No grades yet. An average of ${T} on everything passes.`;
  if (a.status === "secured") return es ? `Aunque saques 0 en lo que falta, cierras en ${floor}.` : `Even with 0 on what's left, you finish at ${floor}.`;
  if (a.ifComplete === "secured") return es ? `Ya tienes ${floor} puntos. Confirma el plan del curso para darla por asegurada.` : `You already have ${floor} points. Confirm the course plan to call it secured.`;
  if (a.status === "retake_only" || a.status === "unrecoverable") {
    const max = grade(a.best! + a.retakeGain, 1, a.target);
    const left = a.aim.required;
    if (a.status === "retake_only" && left != null && left > 0 && left <= 100) return es ? `Ya no llega a ${T}. Para la reválida necesitas ${needed(left)} de promedio en lo que falta.` : `${T} is out of reach. For the reválida you need an average of ${needed(left)} on what's left.`;
    return a.status === "retake_only"
      ? es ? `Lo máximo posible es ${max}: no llega a ${T}, pero sí a reválida.` : `The most you can get is ${max}: not ${T}, but enough for the reválida.`
      : es ? `Lo máximo posible es ${max}.` : `The most you can get is ${max}.`;
  }
  if (a.ifComplete) return es ? `Con lo publicado hasta hoy no llegas a ${T}. ¿Falta algo por publicar? Revisa el plan.` : `What is published today can't reach ${T}. Is something still to come? Check the plan.`;
  if (need == null) return es ? `Llevas ${floor} y no hay nada pendiente.` : `You have ${floor} and nothing pending.`;
  if (need > 100) return es ? `Solo llegas a ${T} si mejoras un quiz que aún acepta intentos.` : `You only reach ${T} by improving a quiz that still takes attempts.`;
  if (need <= 0) return es ? `Ya tienes los ${T} puntos; lo que falta solo suma.` : `You already have the ${T} points; the rest only adds.`;
  return es ? `Necesitas ${needed(need)} de promedio en lo que falta para llegar a ${T}.` : `You need an average of ${needed(need)} on what's left to reach ${T}.`;
}

/** `name` turns a component id into its name. */
export function issueText(issue: Issue, lang: Lang, name: (id: string) => string = () => ""): string {
  const es = lang === "es";
  const where = issue.target ? name(issue.target) : "";
  const v = issue.values ?? {};
  switch (issue.code) {
    case "weights_hidden":
      return es ? "Moodle oculta los pesos de este curso. Cópialos del programa." : "Moodle hides this course's weights. Copy them from the syllabus.";
    case "weights_missing":
      return es ? "Moodle solo reparte el 100 % entre lo que ya tiene nota. Escribe cuánto vale lo que falta." : "Moodle spreads 100% only over what is already graded. Enter what the rest is worth.";
    case "manual_sum":
      return es ? `Los pesos${where ? ` de ${where}` : ""} suman ${v.sum} %. Deben sumar 100 %.` : `The weights${where ? ` in ${where}` : ""} add up to ${v.sum}%. They should add up to 100%.`;
    case "manual_vs_moodle":
      return es ? "Tus pesos no guardan la proporción que usa Moodle. Uso los tuyos; revisa el programa." : "Your weights don't match Moodle's proportions. I'm using yours; check the syllabus.";
    case "moodle_changed":
      return es ? "Moodle cambió los pesos después de que escribiste los tuyos. Revísalos." : "Moodle changed its weights after you entered yours. Review them.";
    case "inner_unknown":
      return es ? `En ${where} las actividades pesan distinto y Moodle no dice cuánto valen las que faltan.` : `Activities in ${where} weigh differently, and Moodle doesn't say what the pending ones are worth.`;
    case "plan_outgrown":
      return es ? `${where} ya tiene ${v.published} actividades y tu plan decía ${v.planned}. Actualiza el plan.` : `${where} already has ${v.published} activities and your plan said ${v.planned}. Update the plan.`;
    case "total_mismatch":
      return es ? `Mi cálculo da ${grade(Number(v.ours))} y Moodle muestra ${grade(Number(v.moodle))}. Hay una regla que no veo: tómalo como estimado.` : `I get ${grade(Number(v.ours))} and Moodle shows ${grade(Number(v.moodle))}. There's a rule I can't see, so treat this as an estimate.`;
    case "total_scale":
      return es ? `Moodle muestra ${grade(Number(v.shown))} % porque su total está en otra escala. La nota real es ${grade(Number(v.real))}.` : `Moodle shows ${grade(Number(v.shown))}% because its total uses another scale. The real grade is ${grade(Number(v.real))}.`;
    case "no_grades":
      return es ? "Todavía no hay ninguna nota." : "There are no grades yet.";
    case "empty":
      return es ? "Este curso no tiene actividades calificables en Moodle." : "This course has no graded activities in Moodle.";
  }
}

export function assumptionText(a: Assumption, lang: Lang, name: (id: string) => string = () => ""): string {
  const es = lang === "es";
  const where = a.target ? name(a.target) : "";
  const n = a.count ?? 0;
  switch (a.code) {
    case "equal_split":
      return es ? `En ${where} todas las actividades valen lo mismo, como las que ya tienen nota.` : `Every activity in ${where} counts the same, like the graded ones.`;
    case "equal_split_guess":
      return es ? `Supongo que en ${where} todas valen lo mismo; con una sola nota no se puede comprobar.` : `I assume everything in ${where} counts the same; one grade can't prove it.`;
    case "natural_split":
      return es ? `En ${where} cada actividad pesa según su puntaje máximo.` : `In ${where}, each activity weighs as much as its maximum score.`;
    case "pool_split":
      return es ? `Reparto por igual el peso de ${n} partes que faltan; juntas, el total es exacto.` : `I split the weight of ${n} pending parts equally; together, the total is exact.`;
    case "closed_zero":
      return es ? `${n === 1 ? "Una actividad cerró" : `${n} actividades cerraron`} sin entrega y ${n === 1 ? "cuenta" : "cuentan"} como 0, aunque Moodle aún no lo diga.` : `${n === 1 ? "One activity" : `${n} activities`} closed without a submission and ${n === 1 ? "counts" : "count"} as 0, even if Moodle hasn't said so.`;
    case "no_more_items":
      return es ? "Cuento solo con lo publicado: si el profe agrega actividades, esto cambia." : "I only count what is published: new activities would change this.";
    case "running":
      return es ? "La asistencia puede seguir cambiando." : "Attendance can still change.";
    case "drop_lowest":
      return es ? `En ${where} no cuenta${n === 1 ? " la nota más baja" : `n las ${n} notas más bajas`}.` : `The lowest ${n === 1 ? "score" : `${n} scores`} in ${where} ${n === 1 ? "doesn't" : "don't"} count.`;
    case "extra_credit":
      return es ? `${where || "Una actividad"} es puntaje extra: solo suma.` : `${where || "One activity"} is extra credit: it only adds.`;
    case "undated":
      return es ? `${n === 1 ? "Una actividad no tiene" : `${n} actividades no tienen`} nota ni fecha; ${n === 1 ? "la cuento" : "las cuento"} como pendiente${n === 1 ? "" : "s"}.` : `${n === 1 ? "One activity has" : `${n} activities have`} no grade or date; I count ${n === 1 ? "it" : "them"} as pending.`;
  }
}

export const projectionText = (policy: GradePolicy, lang: Lang) =>
  ({
    category: { es: "si en lo que falta sacas tu promedio de cada categoría", en: "if what's left matches your average in each category" },
    overall: { es: "si en lo que falta sacas tu promedio del curso", en: "if what's left matches your course average" },
    recent: { es: "si en lo que falta sacas como en tus 3 últimas notas", en: "if what's left matches your last 3 grades" },
  })[policy.projection][lang];

export { termLabel };
