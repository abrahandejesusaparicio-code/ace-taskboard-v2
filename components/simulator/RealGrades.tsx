"use client";

import { Card, cx, Disclosure } from "@/components/ui";
import { grade, points, STATE } from "@/lib/grades/describe.ts";
import { flatten } from "@/lib/grades/resolve.ts";
import type { CourseSim } from "@/lib/grades/simulate.ts";
import { usePrefs } from "@/lib/prefs";
import type { Run } from "./working";

/** What already happened. It stays as it is until the student asks "and if it had been…?". */
export default function RealGrades({ run, change }: { run: Run; change: (f: (s: CourseSim) => CourseSim) => void }) {
  const { t, lang } = usePrefs();
  const { course, sim, r } = run;
  const list = flatten(course.roots).filter((i) => (i.state === "graded" || i.state === "closed") && i.score != null && (i.weight ?? 0) > 0 && !sim.reopened.includes(i.id));
  if (!list.length) return null;
  const parent = new Map(course.roots.flatMap((root) => flatten([root]).map((i) => [i.id, root.kind === "category" ? root.name : ""] as const)));
  return (
    <Card className="!py-3">
      <Disclosure
        open={!r.adjustable.length}
        title={<><span className="font-semibold">{t("Notas reales", "Real grades")} <span className="font-medium text-muted">{list.length}</span></span><span className="block text-[13px] text-muted">{t(`Ya te dan ${points(r.real)} puntos. No cambian con la simulación.`, `They already give you ${points(r.real)} points. The simulation doesn't change them.`)}</span></>}
      >
        <ul className="divide-y divide-line">
          {list.map((i) => (
            <li key={i.id} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-4 py-2.5">
              <span className="min-w-0"><span className="block leading-snug">{i.name}</span><span className="block text-[12.5px] text-muted">{[parent.get(i.id), i.state === "closed" && STATE.closed[lang].toLowerCase()].filter(Boolean).join(", ")}</span></span>
              <span className={cx("text-right font-semibold tabular-nums")}>{grade(i.score!)}</span>
              <button type="button" aria-label={t(`¿Y si ${i.name} hubiera sido otra nota?`, `What if ${i.name} had been another score?`)} onClick={() => change((s) => ({ ...s, reopened: [...s.reopened, i.id], scores: { ...s.scores, [i.id]: i.score! } }))} className="rounded-full px-3 py-1.5 text-[13px] font-semibold text-lavender-ink hover:bg-lavender">{t("¿Y si…?", "What if…?")}</button>
            </li>
          ))}
        </ul>
      </Disclosure>
    </Card>
  );
}
