"use client";

import { useMemo, useState } from "react";
import { ArrowLeft, ArrowUpRight, ClipboardList, SearchX, SlidersHorizontal } from "lucide-react";
import { ChangeList } from "@/components/app/NewsPanel";
import { TopBar } from "@/components/app/Shell";
import { useApp, type Course } from "@/components/app/state";
import { StatusPill } from "@/components/app/words";
import { Cone, Count, Petals, PointsMeter } from "@/components/charts";
import { Button, Card, cx, Disclosure, Empty, LinkButton, Pill, Stat } from "@/components/ui";
import { currentAverage } from "@/lib/grades/analyze.ts";
import { assumptionText, grade, headline, issueText, needed, points, possible, projectionText, termLabel } from "@/lib/grades/describe.ts";
import { timeline } from "@/lib/grades/history.ts";
import { flatten, weightOptions } from "@/lib/grades/resolve.ts";
import type { ResolvedCategory, ResolvedNode } from "@/lib/grades/types.ts";
import { usePrefs } from "@/lib/prefs";
import { href } from "@/lib/route";
import Categories from "./Categories";
import PlanEditor from "./PlanEditor";
import RecoveryPlan from "./RecoveryPlan";

export default function SubjectDetail({ id }: { id: string }) {
  const { t, lang } = usePrefs();
  const { course, schedule } = useApp();
  const [planning, setPlanning] = useState(false);
  const c = course(id);
  const back = <a href={href("subjects")} aria-label={t("Volver a Materias", "Back to Subjects")} className="tap mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-full border border-line bg-surface text-soft hover:bg-sunken"><ArrowLeft className="h-5 w-5" /></a>;
  if (!c) {
    return (
      <>
        <TopBar back={back} title={t("Materia", "Subject")} />
        <Card className="!p-0"><Empty icon={SearchX} title={t("No encuentro ese curso", "I can't find that course")} action={<LinkButton href={href("subjects")}>{t("Ver todas las materias", "See all subjects")}</LinkButton>} /></Card>
      </>
    );
  }
  const teacher = schedule.courses.find((x) => x.code === c.book.code)?.professor;
  return (
    <>
      <TopBar back={back} title={c.name} sub={[c.book.code, termLabel(c.term, lang), teacher].filter(Boolean).join(", ")} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_390px] xl:items-start">
        <div className="cascade min-w-0 space-y-6">
          <Hero course={c} onPlan={() => setPlanning(true)} />
          <PlanNotice course={c} onPlan={() => setPlanning(true)} />
          {!c.a.final && <RecoveryPlan course={c} />}
          <Categories course={c} />
        </div>
        <Side course={c} />
      </div>
      {planning && <PlanEditor course={c} onClose={() => setPlanning(false)} />}
    </>
  );
}

function Hero({ course: c, onPlan }: { course: Course; onPlan: () => void }) {
  const { t, lang } = usePrefs();
  const { a } = c;
  const main = a.final?.value ?? a.current;
  const need = a.aim.required;
  const goal = a.aim.target === a.target ? grade(a.target) : t(`la reválida (${grade(a.aim.target)})`, `the reválida (${grade(a.aim.target)})`);
  // A part whose weight is unknown can't say what it cost.
  const cost = a.course.roots
    .map((r) => ({ name: r.name, lost: (r.weight ?? 0) * (100 - (scoreOf(r) ?? 100)) }))
    .filter((x) => x.lost >= 0.05)
    .sort((x, y) => y.lost - x.lost)[0];
  const graded = flatten(a.course.roots).filter((l) => l.state === "graded" && (l.weight ?? 1) > 0);
  const top = [...graded].sort((x, y) => y.score! - x.score!)[0];
  const low = [...graded].sort((x, y) => x.score! - y.score!)[0];
  const extremes = (
    <>
      <Stat label={t("Actividades con nota", "Graded activities")} value={graded.length} />
      {top && <Stat label={low.score === top.score ? t("Todas con", "All of them") : t("La más alta", "Highest")} value={grade(top.score!)} note={low.score === top.score ? undefined : top.name} />}
      {top && low.score !== top.score && <Stat label={t("La más baja", "Lowest")} value={grade(low.score!)} note={low.name} />}
    </>
  );
  return (
    <Card className="!p-0">
      <div className="grid items-center gap-x-10 gap-y-6 px-5 pb-6 pt-6 sm:px-7 lg:grid-cols-[auto_minmax(0,1fr)]">
        <div>
          <p className="text-[76px] font-medium leading-[0.88] tracking-[-0.05em] sm:text-[92px]">{main == null ? "–" : <Count value={main} format={(x) => grade(x, a.final ? 2 : 1, a.target)} />}</p>
          <p className="mt-3 text-sm text-muted">{a.final ? (a.final.source === "official" ? t("Nota oficial", "Official grade") : a.final.source === "moodle" ? t("Nota final en Moodle", "Final grade in Moodle") : t("Nota final calculada", "Calculated final grade")) : t("Promedio de lo que ya tiene nota", "Average of what is graded")}</p>
        </div>
        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <StatusPill a={a} />
            {!a.final && a.confidence !== "insufficient" && <Pill title={a.confidence === "exact" ? t("Todos los pesos se conocen.", "Every weight is known.") : t("Parte del cálculo se apoya en supuestos: míralos abajo.", "Part of this rests on assumptions, listed below.")}>{a.confidence === "exact" ? t("Cálculo exacto", "Exact") : t("Estimado", "Estimate")}</Pill>}
          </div>
          <p className="max-w-xl text-[19px] font-semibold leading-snug tracking-[-0.01em]">{headline(a, lang)}</p>
          {!a.final && <PointsMeter a={a} tall legend className="mt-5" />}
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-5 gap-y-4 border-t border-line px-5 py-5 sm:px-7 lg:grid-cols-4 lg:divide-x lg:divide-line lg:[&>*+*]:pl-5">
        {a.final ? (
          <>
            {cost && <Stat label={t("Donde más perdiste", "Where you lost the most")} value={`${points(cost.lost)} pts`} note={cost.name} />}
            {extremes}
          </>
        ) : a.worst == null && a.course.phase === "ended" ? (
          extremes
        ) : a.worst == null ? (
          <>
            <Stat label={t("Así vas a cerrar en", "At this pace you finish at")} value={a.projection == null ? "–" : grade(a.projection, 1, a.target)} note={a.projection == null ? undefined : projectionText(a.course.policy, lang)} />
            <Stat label={t("Actividades con nota", "Graded activities")} value={graded.length} />
            <Stat label={t("Por hacer", "Left to do")} value={a.opportunities.length} />
          </>
        ) : (
          <>
            <Stat label={t("Necesitas", "You need")} value={need == null ? "–" : need <= 0 ? "0" : need > 100 ? t("Más de 100", "Over 100") : needed(need)} note={t(`de promedio en lo que falta, para ${goal}`, `on average in what's left, for ${goal}`)} />
            <Stat label={t("Así vas a cerrar en", "At this pace you finish at")} value={a.projection == null ? "–" : grade(a.projection, 1, a.target)} note={a.projection == null ? undefined : projectionText(a.course.policy, lang)} />
            <Stat label={t("Puedes terminar entre", "You can finish between")} value={`${grade(a.worst, 1, a.target)} – ${grade(a.best!, 1, a.target)}`} note={t("con 0 o con 100 en todo", "with 0 or 100 on everything")} />
            <Stat label={t("Puedes perder", "You can lose")} value={a.margin == null ? "–" : a.margin > 0 ? `${possible(a.margin)} pts` : "0"} note={a.margin == null ? undefined : a.margin > 0 ? t(`antes de que ${grade(a.target)} se vuelva imposible`, `before ${grade(a.target)} becomes impossible`) : t(`${grade(a.target)} ya no es posible`, `${grade(a.target)} is no longer possible`)} />
          </>
        )}
      </dl>
      <div className="flex flex-wrap gap-2 border-t border-line px-5 py-4 sm:px-7">
        <LinkButton kind="primary" icon={SlidersHorizontal} href={href("simulator", c.id)}>{a.final ? t("¿Y si…?", "What if…?") : t("Simular", "Simulate")}</LinkButton>
        <Button icon={ClipboardList} onClick={onPlan}>{t("Plan del curso", "Course plan")}</Button>
        <LinkButton kind="ghost" icon={ArrowUpRight} href={c.book.url} target="_blank">{t("Ver en Moodle", "Open in Moodle")}</LinkButton>
      </div>
    </Card>
  );
}

/** What is missing to trust the numbers, with the shortest way to fix it. */
function PlanNotice({ course: c, onPlan }: { course: Course; onPlan: () => void }) {
  const { t, lang } = usePrefs();
  const { pulse } = useApp();
  const { a } = c;
  if (a.final && a.final.source !== "calculated") return null;
  const name = nameIn(a.course.roots);
  const blocking = a.issues.filter((i) => i.blocking && i.code !== "empty");
  const review = a.issues.filter((i) => ["moodle_changed", "plan_outgrown", "manual_vs_moodle"].includes(i.code));
  if (blocking.length) {
    const options = weightOptions(a.course);
    return (
      <Card className="!border-transparent !bg-blue text-blue-ink">
        <h2 className="text-base">{t("Falta el plan de este curso", "This course is missing its plan")}</h2>
        {blocking.map((i) => <p key={i.code + (i.target ?? "")} className="mt-1 text-sm">{issueText(i, lang, name)}</p>)}
        {options.length > 0 && (
          <>
            <p className="mt-3 text-sm">{t("Estos repartos coinciden con las proporciones de Moodle. ¿Cuál dice tu programa?", "These splits match Moodle's proportions. Which one is in your syllabus?")}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {options.slice(0, 4).map((o) => {
                const text = Object.entries(o).map(([k, v]) => `${name(k)} ${v} %`).join(", ");
                return <Button key={text} kind="outline" className="h-auto whitespace-normal !py-2 text-left text-ink" onClick={() => pulse.setOverrides(c.id, (x) => ({ ...x, weights: o, seen: seenWeights(c) }))}>{text}</Button>;
              })}
            </div>
          </>
        )}
        {a.course.phase === "ended" && <p className="mt-1 text-sm">{t("Si ya publicaron tu nota oficial, basta con escribirla.", "If your official grade is out, entering it is enough.")}</p>}
        <Button kind="primary" icon={ClipboardList} className="mt-4" onClick={onPlan}>{a.course.phase === "ended" ? t("Completar el plan", "Complete the plan") : t("Escribir los pesos", "Enter the weights")}</Button>
      </Card>
    );
  }
  if (review.length || (!a.course.complete && c.running)) {
    return (
      <div className={cx("flex flex-wrap items-center gap-x-4 gap-y-2 rounded-card px-5 py-3.5 text-sm", review.length ? "bg-peach text-peach-ink" : "bg-sunken text-soft")}>
        <p className="min-w-0 flex-1 basis-64 leading-snug">{review.length ? issueText(review[0], lang, name) : t("Cuento solo con lo que Moodle ya publicó. Si el programa trae más actividades, dilo en el plan.", "I only count what Moodle has published. If the syllabus has more activities, say so in the plan.")}</p>
        <Button size="sm" kind={review.length ? "primary" : "outline"} onClick={onPlan}>{t("Revisar el plan", "Review the plan")}</Button>
      </div>
    );
  }
  return null;
}

const scoreOf = (r: ResolvedNode) => (r.kind === "item" ? r.score : (currentAverage(r.children) ?? r.category.score));
export const seenWeights = (c: Course) => Object.fromEntries(c.book.categories.filter((x) => x.weight != null).map((x) => [x.id, x.weight!]));
export function nameIn(roots: ResolvedNode[]): (id: string) => string {
  const all = new Map<string, string>();
  const walk = (nodes: ResolvedNode[]) => nodes.forEach((n) => (all.set(n.id, n.name), n.kind === "category" && walk(n.children)));
  walk(roots);
  return (id) => all.get(id) ?? "";
}

function Side({ course: c }: { course: Course }) {
  const { t, lang } = usePrefs();
  const { pulse, now } = useApp();
  const { a } = c;
  const [all, setAll] = useState(false);
  const line = useMemo(() => timeline(a.course, pulse.data.seenAt), [a.course, pulse.data.seenAt]);
  const petals = useMemo(
    () =>
      a.course.roots
        .filter((r): r is ResolvedCategory => r.kind === "category" && r.weight !== 0)
        .map((r) => {
          const score = scoreOf(r);
          return { id: r.id, name: r.name, score, note: r.weight == null ? t("peso desconocido", "unknown weight") : t(`vale ${points(r.weight * 100)} % del curso`, `worth ${points(r.weight * 100)}% of the course`) };
        }),
    [a.course.roots, t],
  );
  const history = pulse.data.changes.filter((x) => x.courseId === c.id);
  const name = nameIn(a.course.roots);
  const notes = [...a.issues.filter((i) => !i.blocking).map((i) => issueText(i, lang, name)), ...(a.final ? [] : a.assumptions.map((x) => assumptionText(x, lang, name)))];
  const scored = petals.filter((p) => p.score != null).length;
  return (
    <aside className="cascade min-w-0 space-y-6">
      {petals.length >= 3 && petals.length <= 9 && scored > 1 && (
        <Card>
          <h2 className="text-base">{t("Cómo vas en cada parte", "How each part is going")}</h2>
          <p className="mb-2 text-[13px] text-muted">{t("Cuanto más lleno el pétalo, mejor el promedio.", "The fuller the petal, the better the average.")}</p>
          <Petals petals={petals} />
        </Card>
      )}
      {/* A finished course graded all on one day has no history to draw. */}
      {line.length > (a.final ? 2 : 1) && (
        <Card>
          <h2 className="mb-1 text-base">{t("Cómo se fue cerrando tu nota", "How your grade closed in")}</h2>
          <p className="mb-4 text-[13px] text-muted">{t("Cada nota acorta lo que todavía puede pasar.", "Every grade narrows what can still happen.")}</p>
          <Cone line={line} target={a.target} until={a.final ? line[line.length - 1].at : now} />
        </Card>
      )}
      {notes.length > 0 && (
        <Card className="!py-3">
          <Disclosure title={<span className="font-semibold">{t("En qué me baso", "What this is based on")} <span className="font-medium text-muted">{notes.length}</span></span>} open={a.confidence === "estimated" && notes.length < 4}>
            <ul className="space-y-2 text-[13.5px] leading-snug text-soft">{notes.map((n) => <li key={n} className="flex gap-2.5"><span aria-hidden className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-muted/60" />{n}</li>)}</ul>
          </Disclosure>
        </Card>
      )}
      {history.length > 0 && (
        <Card>
          <h2 className="mb-3 text-base">{t("Historial", "History")}</h2>
          <ChangeList changes={all ? history : history.slice(0, 5)} showCourse={false} unreadAfter={pulse.data.readUntil} />
          {history.length > 5 && <Button size="sm" kind="ghost" className="mt-2" onClick={() => setAll((v) => !v)}>{all ? t("Ver menos", "Show less") : t(`Ver los ${history.length}`, `See all ${history.length}`)}</Button>}
        </Card>
      )}
    </aside>
  );
}
