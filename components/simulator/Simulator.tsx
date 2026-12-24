"use client";

// What if…? Nothing here changes a real grade or reaches Moodle. Green is what already
// happened; everything made up is violet.

import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, ClipboardList, FlaskConical, RotateCcw, Scale } from "lucide-react";
import { TopBar } from "@/components/app/Shell";
import { useApp, type Course } from "@/components/app/state";
import PlanEditor from "@/components/subjects/PlanEditor";
import { nameIn } from "@/components/subjects/SubjectDetail";
import { Button, Card, cx, Dot, Empty, NumberField, Segmented } from "@/components/ui";
import { outcomeOf, termAverage } from "@/lib/grades/average.ts";
import { grade, issueText, needed, termLabel } from "@/lib/grades/describe.ts";
import { applyPreset, emptySim, simulate, type CourseSim, type Preset } from "@/lib/grades/simulate.ts";
import { termShort } from "@/lib/grades/term.ts";
import { usePrefs } from "@/lib/prefs";
import { go, href } from "@/lib/route";
import Items from "./Items";
import RealGrades from "./RealGrades";
import { MiniResult, Result } from "./Result";
import Scenarios from "./Scenarios";
import { isTouched, run, useWorking, type Run } from "./working";

/** The course with the least room left is the one worth opening first. */
const tightest = (list: Course[]) => [...list].filter((c) => c.running && (c.a.margin ?? 0) > 0).sort((x, y) => x.a.margin! - y.a.margin!)[0] ?? list[0] ?? null;

export default function Simulator({ id, focus }: { id: string | null; focus: string | null }) {
  const { t, lang } = usePrefs();
  const { courses, course, term, terms, pulse, now } = useApp();
  const { w, setW, setCourse, load, clear } = useWorking();
  const [everywhere, setEverywhere] = useState(false);
  const [planning, setPlanning] = useState(false);
  const target = w.target ?? pulse.data.policy.passing;

  const asked = course(id);
  const shown = asked ? asked.term : term;
  const list = useMemo(() => courses.filter((c) => c.term === shown), [courses, shown]);
  const c = asked ?? tightest(list);
  const runs = useMemo(() => new Map(list.map((x) => [x.id, run(x, w.courses[x.id], target, pulse.data, now)])), [list, w.courses, target, pulse.data, now]);
  const now_ = c ? (runs.get(c.id) ?? null) : null;

  if (!c) {
    return (
      <>
        <TopBar title={t("Simulador", "Simulator")} />
        <Card className="!p-0"><Empty icon={BookOpen} title={t("Aún no hay cursos para simular", "No courses to simulate yet")}>{t("Sincroniza Moodle y prueba aquí qué notas necesitas.", "Sync Moodle and try here what scores you need.")}</Empty></Card>
      </>
    );
  }

  const change = (f: (s: CourseSim) => CourseSim) => setCourse(c.id, f);
  const scope = everywhere ? list.filter((x) => runs.get(x.id)?.r.adjustable.length) : [c];
  const fill = (preset: Preset) =>
    setW((x) => ({
      ...x,
      courses: scope.reduce((all, k) => {
        const r = runs.get(k.id);
        const next = r && applyPreset(r.course, r.sim, preset, target);
        return next ? { ...all, [k.id]: next } : all;
      }, x.courses),
    }));
  const reset = () => setW((x) => ({ ...x, courses: Object.fromEntries(Object.entries(x.courses).filter(([k]) => !scope.some((s) => String(s.id) === k))) }));

  const simulated = termAverage(list.map((x) => x.a), (a) => { const r = runs.get(a.course.courseId); return r?.touched ? r.final : outcomeOf(a); });
  const real = termAverage(list.map((x) => x.a));
  const anything = list.some((x) => runs.get(x.id)?.touched);

  return (
    <>
      <TopBar title={t("Simulador", "Simulator")} sub={t("Prueba notas sin cambiar nada en Moodle.", "Try scores without changing anything in Moodle.")} />
      {terms.length > 1 && <Segmented className="mb-4" label={t("Cuatrimestre", "Term")} value={shown ?? ""} onChange={(v) => { const first = tightest(courses.filter((x) => (x.term ?? "") === v)); if (first) go("simulator", first.id); }} options={terms.map((x) => ({ value: x ?? "", label: termShort(x), title: termLabel(x, lang) }))} />}
      <nav aria-label={t("Materias", "Subjects")} className="relative -mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
        {list.map((x) => <Tab key={x.id} course={x} run={runs.get(x.id) ?? null} on={x.id === c.id} target={target} />)}
      </nav>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_390px] xl:items-start">
        <div className="min-w-0 space-y-5">
          <Card className="!p-4 sm:!p-5">
            <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
              <Goal value={target} passing={pulse.data.policy.passing} onChange={(v) => setW((x) => ({ ...x, target: v }))} />
              {now_ && now_.r.adjustable.length > 0 && <Fill run={now_} target={target} onFill={fill} />}
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3.5">
              <label className="flex cursor-pointer items-center gap-2.5 text-[13.5px] text-soft">
                <input type="checkbox" checked={everywhere} onChange={(e) => setEverywhere(e.target.checked)} className="h-4 w-4 accent-[rgb(var(--sim))]" />
                {t("Aplicar a todas las materias", "Apply to every subject")}
              </label>
              <Button size="sm" kind="ghost" icon={RotateCcw} disabled={!scope.some((x) => isTouched(w.courses[x.id]) || w.courses[x.id]?.locked.length)} onClick={reset}>{t("Reiniciar", "Start over")}</Button>
            </div>
          </Card>

          {now_ ? (
            <>
              <MiniResult run={now_} target={target} className="xl:hidden" />
              {now_.sim.equalWeights && (
                <div className="flex flex-wrap items-center gap-3 rounded-card bg-lavender px-5 py-3.5 text-sm text-lavender-ink">
                  <FlaskConical className="h-4 w-4 shrink-0" />
                  <p className="min-w-0 flex-1 basis-56">{t("Todas las partes con el mismo peso, solo para esta prueba.", "Every part weighs the same, only for this try.")}</p>
                  <Button size="sm" kind="outline" onClick={() => change(() => emptySim())}>{t("Quitar", "Undo")}</Button>
                </div>
              )}
              <Items run={now_} target={target} change={change} focus={focus} />
              <RealGrades run={now_} change={change} />
            </>
          ) : (
            <Card className="!border-transparent !bg-blue text-blue-ink">
              <h2 className="text-lg">{t(`Faltan los pesos de ${c.name}`, `The weights of ${c.name} are missing`)}</h2>
              {c.a.issues.filter((i) => i.blocking).map((i) => <p key={i.code + (i.target ?? "")} className="mt-1 text-sm">{issueText(i, lang, nameIn(c.a.course.roots))}</p>)}
              <div className="mt-4 flex flex-wrap gap-2">
                <Button kind="primary" icon={ClipboardList} onClick={() => setPlanning(true)}>{t("Escribir los pesos", "Enter the weights")}</Button>
                {c.book.categories.length > 1 && <Button kind="outline" icon={Scale} className="text-ink" onClick={() => change((s) => ({ ...s, equalWeights: true }))}>{t("Probar con pesos iguales", "Try with equal weights")}</Button>}
              </div>
              {c.book.categories.length > 1 && <p className="mt-3 text-[13px]">{t("Los pesos iguales valen solo aquí; no cambian el plan del curso.", "Equal weights only count here; they don't change the course plan.")}</p>}
            </Card>
          )}
        </div>

        <aside className="min-w-0 space-y-5 xl:sticky xl:top-6">
          {now_ && <Result run={now_} target={target} />}
          {list.length > 1 && real.value != null && (
            <Card className="!py-4">
              <p className="text-[13px] text-muted">{shown === term ? t("Promedio del cuatrimestre", "Term average") : termLabel(shown, lang)}</p>
              <p className="mt-1 flex items-baseline gap-2.5">
                <span className={cx("text-[28px] font-semibold leading-none tracking-tight", anything && "text-lavender-ink")}>{simulated.value == null ? "–" : grade(simulated.value, 1)}</span>
                {anything && <span className="text-sm text-muted">{t(`hoy va en ${grade(real.value, 1)}`, `today it's at ${grade(real.value, 1)}`)}</span>}
              </p>
              <p className="mt-1.5 text-[13px] text-muted">{real.method === "credits" ? t("Ponderado por créditos", "Weighted by credits") : t("Promedio simple: todas cuentan igual", "Simple average: every course counts the same")}</p>
            </Card>
          )}
          <Scenarios working={w} target={target} setWorking={setW} load={load} clear={clear} />
        </aside>
      </div>
      {planning && <PlanEditor course={c} onClose={() => setPlanning(false)} />}
    </>
  );
}

function Tab({ course: c, run: r, on, target }: { course: Course; run: Run | null; on: boolean; target: number }) {
  const { t } = usePrefs();
  const ref = useRef<HTMLAnchorElement>(null);
  // On a phone the row scrolls sideways: the open course is always in view.
  useEffect(() => {
    const [tab, row] = [ref.current, ref.current?.parentElement];
    if (on && tab && row && row.scrollWidth > row.clientWidth) row.scrollTo({ left: tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2 });
  }, [on]);
  const value = r?.final ?? outcomeOf(c.a);
  return (
    <a ref={ref} href={href("simulator", c.id)} aria-current={on ? "page" : undefined} className={cx("flex h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-[13.5px] font-semibold transition duration-150", on ? "border-ink bg-ink text-canvas" : "border-line bg-surface text-soft hover:border-muted/50 hover:text-ink")}>
      <Dot color={c.color} />
      {c.name}
      <span title={r?.touched ? t("Con lo que pusiste", "With what you set") : c.a.final ? t("Nota final", "Final grade") : t("Como vas", "At this pace")} className={cx("tabular-nums", r?.touched ? "rounded-full bg-lavender px-2 py-0.5 text-lavender-ink" : on ? "text-canvas/75" : "text-muted")}>{value == null ? "–" : grade(value, 1, target)}</span>
    </a>
  );
}

function Goal({ value, passing, onChange }: { value: number; passing: number; onChange: (v: number | null) => void }) {
  const { t } = usePrefs();
  const fixed = [...new Set([passing, 80, 90])];
  const [other, setOther] = useState(!fixed.includes(value));
  return (
    <div>
      <p className="mb-2 text-[13px] font-semibold text-soft">{t("Mi meta", "My target")}</p>
      <div className="flex items-center gap-2">
        <Segmented
          label={t("Mi meta", "My target")}
          value={other ? "other" : String(value)}
          onChange={(v) => (v === "other" ? setOther(true) : (setOther(false), onChange(Number(v) === passing ? null : Number(v))))}
          options={[...fixed.map((x) => ({ value: String(x), label: grade(x), title: x === passing ? t("Para pasar", "To pass") : undefined })), { value: "other", label: t("Otra", "Other") }]}
        />
        {other && <NumberField autoFocus value={value} onValue={(v) => v != null && onChange(v)} min={1} digits={1} aria-label={t("Otra meta", "Another target")} className="!w-[72px]" />}
      </div>
    </div>
  );
}

function Fill({ run: { course, sim }, target, onFill }: { run: Run; target: number; onFill: (p: Preset) => void }) {
  const { t } = usePrefs();
  const after = (p: Preset) => {
    const s = applyPreset(course, sim, p, target);
    return s && { sim: s, final: simulate(course, s, target).final };
  };
  const least = after("minimum");
  const reaches = least?.final != null && least.final >= target - 0.5 && simulate(course, least.sim, target).gap! >= -1e-4;
  const score = least && Math.max(0, ...simulate(course, least.sim, target).adjustable.filter((i) => !sim.locked.includes(i.id)).map((i) => least.sim.scores[i.id] ?? 0));
  const usual = after("expected");
  const full = after("perfect");
  const options: { key: Preset; label: string; note: string; off?: boolean }[] = [
    { key: "minimum", label: t(`Lo mínimo para ${grade(target)}`, `Just enough for ${grade(target)}`), note: reaches ? t(`${needed(score!)} en cada una`, `${needed(score!)} on each`) : t("no alcanza", "not enough"), off: !reaches },
    { key: "expected", label: t("Como vengo", "As I've been doing"), note: usual?.final == null ? t("aún sin notas", "no grades yet") : t(`cierras en ${grade(usual.final, 1, target)}`, `you finish at ${grade(usual.final, 1, target)}`), off: !usual },
    { key: "perfect", label: t("Todo 100", "All 100"), note: full?.final == null ? "" : t(`cierras en ${grade(full.final, 1, target)}`, `you finish at ${grade(full.final, 1, target)}`) },
  ];
  return (
    <div className="min-w-0 flex-1 basis-80">
      <p className="mb-2 text-[13px] font-semibold text-soft">{t("Llenar lo que falta con", "Fill what's left with")}</p>
      <div className="grid grid-cols-3 gap-2">
        {options.map((o) => (
          <button key={o.key} type="button" disabled={o.off} onClick={() => onFill(o.key)} className="rounded-[14px] bg-lavender px-3 py-2 text-left text-lavender-ink transition duration-150 hover:brightness-95 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-55">
            <span className="block text-[13.5px] font-semibold leading-snug">{o.label}</span>
            <span className="block text-[12.5px] leading-snug">{o.note}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
