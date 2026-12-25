"use client";

import { useEffect, useRef } from "react";
import { CircleCheck, Lock, LockOpen, RotateCcw } from "lucide-react";
import { STATE_LOOK } from "@/components/app/words";
import { useApp } from "@/components/app/state";
import { Card, cx, IconButton, NumberField, Pill } from "@/components/ui";
import { grade, needed, points, STATE } from "@/lib/grades/describe.ts";
import { flatten } from "@/lib/grades/resolve.ts";
import { roundUp, solveFor, type CourseSim } from "@/lib/grades/simulate.ts";
import type { ResolvedItem } from "@/lib/grades/types.ts";
import { usePrefs } from "@/lib/prefs";
import { dueText } from "@/lib/when.ts";
import type { Run } from "./working";

const drop = (map: Record<string, number>, id: string) => Object.fromEntries(Object.entries(map).filter(([k]) => k !== id));
type Change = (f: (s: CourseSim) => CourseSim) => void;

/** Everything that can still be moved, grouped like the gradebook. */
export default function Items({ run, target, change, focus }: { run: Run; target: number; change: Change; focus: string | null }) {
  const { t } = usePrefs();
  const { course, r } = run;
  const free = new Set(r.adjustable.map((i) => i.id));
  const groups = course.roots
    .map((root) => ({ root, items: flatten([root]).filter((i) => free.has(i.id)).sort((a, b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity)) }))
    .filter((g) => g.items.length);
  if (!groups.length) {
    return (
      <Card>
        <p className="font-semibold">{run.c.a.final ? t(`Este curso ya cerró con ${grade(run.c.a.final.value)}.`, `This course already finished with ${grade(run.c.a.final.value)}.`) : t("No queda nada por definir en este curso.", "Nothing is left to decide in this course.")}</p>
        <p className="mt-1 text-sm text-muted">{t("Abre una nota real aquí abajo para ver qué habría pasado con otra.", "Open a real grade below to see what another one would have changed.")}</p>
      </Card>
    );
  }
  return (
    <Card className="!pb-2">
      <h2 className="text-lg">{t("Lo que falta por definir", "What is still open")}</h2>
      {groups.map(({ root, items }) => (
        <section key={root.id} className="mt-5">
          {root.kind === "category" && <h3 className="flex items-baseline justify-between gap-3 border-b border-line pb-2 text-[13px] text-soft"><span>{root.name}</span><span className="font-medium text-muted">{t(`${points((root.weight ?? 0) * 100)} % del curso`, `${points((root.weight ?? 0) * 100)}% of the course`)}</span></h3>}
          <ul className="divide-y divide-line">{items.map((i) => <Row key={i.id} item={i} run={run} target={target} change={change} focused={focus === i.id} />)}</ul>
        </section>
      ))}
    </Card>
  );
}

function Row({ item: i, run, target, change, focused }: { item: ResolvedItem; run: Run; target: number; change: Change; focused: boolean }) {
  const { t, lang } = usePrefs();
  const { now } = useApp();
  const { course, sim, r } = run;
  const { value, origin } = r.valueOf(i);
  const ref = useRef<HTMLLIElement>(null);
  const locked = sim.locked.includes(i.id);
  const reopened = sim.reopened.includes(i.id);
  const weight = i.weight ?? 0;
  const need = solveFor(course, sim, i.id, target);
  const exact = need == null ? null : roundUp(need);
  const goal = grade(target);

  useEffect(() => {
    if (!focused) return;
    // One frame later: a new screen first goes back to its top.
    const frame = requestAnimationFrame(() => {
      ref.current?.scrollIntoView({ block: "center" });
      ref.current?.querySelector("input")?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [focused]);

  const set = (v: number | null) => change((s) => ({ ...s, scores: v == null ? drop(s.scores, i.id) : { ...s.scores, [i.id]: v } }));
  const undo = () => change((s) => ({ ...s, scores: drop(s.scores, i.id), locked: s.locked.filter((x) => x !== i.id), reopened: s.reopened.filter((x) => x !== i.id) }));
  // A lock keeps a number, so locking something untouched fixes what it shows.
  const lock = () => change((s) => ({ ...s, locked: locked ? s.locked.filter((x) => x !== i.id) : [...s.locked, i.id], scores: !locked && s.scores[i.id] == null && value != null ? { ...s.scores, [i.id]: Math.round(value * 10) / 10 } : s.scores }));

  const v = value ?? 0;
  const look = STATE_LOOK[i.state];
  return (
    <li ref={ref} className="relative py-4">
      {focused && <span aria-hidden className="absolute -inset-x-3 inset-y-1 rounded-[18px] bg-lavender/45" />}
      <div className="relative flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold leading-snug">
            {i.name}
            {reopened ? <Pill tone="sage" icon={CircleCheck}>{t(`Nota real: ${grade(i.score ?? 0)}`, `Real grade: ${grade(i.score ?? 0)}`)}</Pill> : i.state !== "open" && <Pill tone={look.tone} icon={look.icon}>{STATE[i.state][lang]}</Pill>}
          </p>
          <p className="mt-0.5 text-[13px] text-muted">{[t(`Vale ${points(weight * 100)} %`, `Worth ${points(weight * 100)}%`), !reopened && i.dueAt && dueText(i.dueAt, lang, now, false)].filter(Boolean).join(", ")}</p>
        </div>
        <IconButton icon={locked ? Lock : LockOpen} active={locked} label={locked ? t(`Soltar ${i.name}`, `Unlock ${i.name}`) : t(`Fijar ${i.name}: no la tocan los llenados rápidos`, `Lock ${i.name}: quick fills leave it alone`)} aria-pressed={locked} onClick={lock} />
        <IconButton icon={RotateCcw} label={reopened ? t(`Volver a la nota real de ${i.name}`, `Back to the real grade of ${i.name}`) : t(`Quitar lo que puse en ${i.name}`, `Clear what I set on ${i.name}`)} disabled={origin !== "set" && !reopened && !locked} onClick={undo} />
      </div>
      <div className="relative mt-1.5 flex items-center gap-4">
        <input
          type="range"
          min={0}
          max={100}
          step="any"
          value={v}
          onChange={(e) => set(Math.round(Number(e.target.value)))}
          aria-label={t(`Nota supuesta de ${i.name}`, `Assumed score for ${i.name}`)}
          aria-valuetext={`${grade(v, 1)}${origin === "expected" ? t(", según tu promedio", ", from your average") : ""}`}
          data-origin={origin === "none" ? "expected" : origin}
          className="what-if min-w-0 flex-1"
          style={{ "--v": `calc(11px + (100% - 22px) * ${v / 100})` } as React.CSSProperties}
        />
        <NumberField value={origin === "set" || origin === "real" ? value : null} onValue={set} digits={1} placeholder={value == null ? "–" : grade(value, 1)} aria-label={t(`Nota supuesta de ${i.name}`, `Assumed score for ${i.name}`)} className={cx("!w-[78px]", origin === "set" && "border-sim/60 font-semibold text-lavender-ink")} />
      </div>
      <div className="relative mt-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[13px] text-muted">
        <span>{value == null ? t("Sin nota supuesta", "No assumed score") : t(`Suma ${points(weight * v)} de ${points(weight * 100)} puntos`, `Adds ${points(weight * v)} of ${points(weight * 100)} points`)}{origin === "expected" && t(", según tu promedio", ", from your average")}</span>
        {need != null && !locked && (
          need <= 0 ? <span>{t(`Llegas a ${goal} aun con 0 aquí`, `You reach ${goal} even with 0 here`)}</span>
          : need > 100 + 1e-9 ? <span>{t(`Ni con 100 aquí llegas a ${goal}`, `Not even 100 here reaches ${goal}`)}</span>
          : origin === "set" && Math.abs(v - exact!) < 0.05 ? <span className="font-semibold text-lavender-ink">{t(`Justo lo que necesitas para ${goal}`, `Exactly what you need for ${goal}`)}</span>
          : <button type="button" onClick={() => set(exact)} className="plain font-semibold text-lavender-ink underline decoration-lavender-ink/30 underline-offset-4 hover:decoration-lavender-ink">{t(`Para ${goal} necesitas ${needed(need)} aquí`, `${goal} takes ${needed(need)} here`)}</button>
        )}
      </div>
    </li>
  );
}
