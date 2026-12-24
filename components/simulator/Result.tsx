"use client";

import { CircleCheck, CircleX, FlaskConical, RotateCcw } from "lucide-react";
import { SimMeter } from "@/components/charts";
import { nameIn } from "@/components/subjects/SubjectDetail";
import { Card, cx, Disclosure, Pill, type Icon, type Tone } from "@/components/ui";
import { assumptionText, grade, issueText, needed, possible, projectionText } from "@/lib/grades/describe.ts";
import { reaches } from "@/lib/grades/policy.ts";
import { usePrefs } from "@/lib/prefs";
import type { Run } from "./working";

type T = (es: string, en: string) => string;

/** Distance to the target, rounded so that "0 missing" is never shown for a miss. */
function verdict(run: Run, target: number, t: T): { tone: Tone; icon: Icon; label: string } | null {
  const { final, course, r } = run;
  if (final == null) return null;
  const goal = grade(target);
  if (reaches(final, target, course.policy.rounding)) {
    const over = r.gap == null || !run.touched ? final - target : r.gap;
    return { tone: "sage", icon: CircleCheck, label: over < 0.05 ? t(`Llega justo a ${goal}`, `Just reaches ${goal}`) : t(`${possible(over)} por encima de ${goal}`, `${possible(over)} above ${goal}`) };
  }
  const short = t(`Faltan ${needed(target - final)} para ${goal}`, `${needed(target - final)} short of ${goal}`);
  const retake = target <= course.policy.passing && course.policy.retakeOffered && reaches(final, course.policy.retakeFrom, course.policy.rounding);
  return retake ? { tone: "peach", icon: RotateCcw, label: `${short}: ${t("reválida", "reválida")}` } : { tone: "terracotta", icon: CircleX, label: short };
}

const amounts = ({ r }: Run) => ({ real: r.real, set: Math.max(0, r.worst - r.real), expected: Math.max(0, (r.final ?? r.worst) - r.worst) });

export function Result({ run, target }: { run: Run; target: number }) {
  const { t, lang } = usePrefs();
  const { course, r, final, touched, c } = run;
  const says = verdict(run, target, t);
  const open = r.adjustable.filter((i) => run.sim.scores[i.id] == null);
  const expected = r.adjustable.some((i) => r.valueOf(i).origin === "expected");
  const name = nameIn(course.roots);
  const notes = [
    ...(expected ? [t(`Lo que no has movido cuenta así: ${projectionText(course.policy, "es")}.`, `What you haven't moved counts like this: ${projectionText(course.policy, "en")}.`)] : []),
    ...course.issues.filter((i) => !i.blocking).map((i) => issueText(i, lang, name)),
    ...course.assumptions.map((x) => assumptionText(x, lang, name)),
  ];
  return (
    <Card>
      <p className={cx("flex items-center gap-2 text-[13px] font-semibold", touched ? "text-lavender-ink" : "text-soft")}>
        {touched && <FlaskConical className="h-4 w-4" />}
        {touched ? t("Con lo que pusiste, cierras en", "With what you set, you finish at") : c.a.final ? t("Nota final", "Final grade") : t("Como vas, cierras en", "At this pace, you finish at")}
      </p>
      <p className={cx("mt-1 text-[72px] font-medium leading-none tracking-[-0.05em] tabular-nums", touched ? "text-lavender-ink" : "text-ink")}>{final == null ? "–" : grade(final, 1, target)}</p>
      {says ? <Pill tone={says.tone} icon={says.icon} className="mt-3 !text-[13px]"><span aria-live="polite">{says.label}</span></Pill> : <p className="mt-2 text-sm text-muted">{t("Aún no hay notas para estimar el resto: pon un número en cada actividad.", "There are no grades to estimate the rest yet: set a number on each activity.")}</p>}
      <SimMeter {...amounts(run)} target={target} legend className="mt-5" />
      {r.adjustable.length > 0 && (
        <dl className="mt-5 space-y-2 border-t border-line pt-4 text-sm">
          {r.best - r.worst > 0.05 && <Line label={t("Puedes terminar entre", "You can finish between")} value={`${grade(r.worst, 1, target)} – ${grade(r.best, 1, target)}`} />}
          {open.length > 0 && r.required != null && <Line label={t(`Para ${grade(target)}, en lo que no has movido`, `For ${grade(target)}, on what you haven't moved`)} value={r.required > 100 + 1e-9 ? t("ni con 100", "not even 100") : r.required <= 0 ? t("ya llegas", "already there") : needed(r.required)} />}
          {touched && c.a.projection != null && <Line label={t("Hoy, sin suposiciones", "Today, without what-ifs")} value={grade(c.a.projection, 1, target)} />}
        </dl>
      )}
      {notes.length > 0 && !c.a.final && (
        <Disclosure className="mt-3 border-t border-line pt-2" title={<span className="text-[13px] font-semibold text-soft">{t("Es un estimado. ¿En qué se basa?", "It's an estimate. What is it based on?")}</span>}>
          <ul className="space-y-1.5 text-[13px] leading-snug text-soft">{notes.map((n) => <li key={n} className="flex gap-2.5"><span aria-hidden className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-muted/60" />{n}</li>)}</ul>
        </Disclosure>
      )}
    </Card>
  );
}

const Line = ({ label, value }: { label: string; value: string }) => <div className="flex items-baseline justify-between gap-4"><dt className="text-muted">{label}</dt><dd className="whitespace-nowrap font-semibold tabular-nums">{value}</dd></div>;

/** On a phone the answer stays in view while the sliders move. */
export function MiniResult({ run, target, className }: { run: Run; target: number; className?: string }) {
  const { t } = usePrefs();
  const says = verdict(run, target, t);
  return (
    <div className={cx("sticky top-[max(0.5rem,var(--safe-top))] z-20 flex items-center gap-4 rounded-[18px] border border-line bg-surface/95 px-4 py-3 shadow-lift backdrop-blur", className)}>
      <p className={cx("w-[78px] shrink-0 text-[34px] font-medium leading-none tracking-[-0.04em] tabular-nums", run.touched && "text-lavender-ink")}>{run.final == null ? "–" : grade(run.final, 1, target)}</p>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 truncate text-[13px] font-semibold">{says && <says.icon className="h-4 w-4 shrink-0" />}{says?.label ?? t("Pon un número en cada una", "Set a number on each")}</p>
        <SimMeter {...amounts(run)} target={target} className="mt-0.5" />
      </div>
    </div>
  );
}
