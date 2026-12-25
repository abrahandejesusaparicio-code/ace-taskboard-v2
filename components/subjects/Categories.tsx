"use client";

import { useApp, type Course } from "@/components/app/state";
import { bandColor, STATE_LOOK } from "@/components/app/words";
import { Card, cx, Disclosure, Pill, TONE } from "@/components/ui";
import { currentAverage } from "@/lib/grades/analyze.ts";
import { grade, points, STATE } from "@/lib/grades/describe.ts";
import { flatten } from "@/lib/grades/resolve.ts";
import type { ResolvedCategory, ResolvedItem, ResolvedNode, WeightSource } from "@/lib/grades/types.ts";
import { usePrefs } from "@/lib/prefs";
import { dueText, shortDate } from "@/lib/when.ts";

const pct = (w: number | null) => (w == null ? "?" : `${points(w * 100)} %`);

/** Every part of the course: what it weighs, how it is going and each activity in it. */
export default function Categories({ course: c }: { course: Course }) {
  const { t } = usePrefs();
  const roots = c.a.course.roots;
  const cats = roots.filter((r): r is ResolvedCategory => r.kind === "category");
  const loose = roots.filter((r): r is ResolvedItem => r.kind === "item");
  if (!roots.length) return null;
  return (
    <Card>
      <h2 className="mb-2 text-lg">{t("Partes del curso", "Parts of the course")}</h2>
      <div className="divide-y divide-line">{cats.map((n) => <Category key={n.id} node={n} course={c} open={cats.length === 1} />)}</div>
      {loose.length > 0 && <ul className={cx("divide-y divide-line", cats.length > 0 && "border-t border-line")}>{loose.map((i) => <Item key={i.id} item={i} course={c} />)}</ul>}
    </Card>
  );
}

function Category({ node: n, course: c, open }: { node: ResolvedCategory; course: Course; open: boolean }) {
  const { t, lang } = usePrefs();
  const { passing, retakeFrom } = c.a.course.policy;
  const avg = currentAverage(n.children) ?? n.category.score;
  const items = flatten(n.children);
  const graded = items.filter((i) => i.state === "graded").length;
  const counted = items.filter((i) => i.state !== "excluded").length;
  const off = n.weight === 0;
  const from: Record<WeightSource, string> = { moodle: "", unknown: "", manual: t(" según tu plan", " per your plan"), inferred: t(" (deducido)", " (worked out)"), assumed: t(" (supuesto)", " (assumed)") };
  return (
    <Disclosure
      open={open}
      className="py-2"
      title={
        <span className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 sm:grid-cols-[minmax(0,1fr)_150px_64px]">
          <span className="min-w-0">
            <span className={cx("block font-semibold leading-snug", off && "text-muted")}>{n.name}</span>
            <span className="block text-[13px] leading-snug text-muted">
              {off ? t("No cuenta en la nota", "Doesn't count towards the grade") : `${n.weight == null ? t("Peso sin saber", "Unknown weight") : `${t("Vale", "Worth")} ${pct(n.weight)}${from[n.source]}`}, ${t(`${graded} de ${counted} con nota`, `${graded} of ${counted} graded`)}`}
            </span>
          </span>
          <span aria-hidden className="h-2 overflow-hidden rounded-full bg-sunken max-sm:hidden">{avg != null && <span className="block h-full rounded-full" style={{ width: `${avg}%`, background: bandColor(avg, passing, retakeFrom) }} />}</span>
          <span className="text-right text-base font-semibold tabular-nums">{avg == null ? "–" : grade(avg, 1)}</span>
        </span>
      }
    >
      <ul className="mb-1 ml-1 border-l border-line pl-4">{n.children.map((x) => <Node key={x.id} node={x} course={c} />)}</ul>
    </Disclosure>
  );
}

const Node = ({ node, course }: { node: ResolvedNode; course: Course }) => (node.kind === "item" ? <Item item={node} course={course} /> : <li><Category node={node} course={course} open={false} /></li>);

function Item({ item: i, course: c }: { item: ResolvedItem; course: Course }) {
  const { t, lang } = usePrefs();
  const { now, assignmentOf, view } = useApp();
  const cmid = i.item?.cmid ?? null;
  const look = STATE_LOOK[i.state];
  const when = i.state === "graded" ? (i.item?.gradedAt ? shortDate(i.item.gradedAt, lang, now) : null) : i.dueAt ? dueText(i.dueAt, lang, now) : null;
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 py-2.5">
      <span className={cx("grid h-7 w-7 place-items-center rounded-full", TONE[look.tone])} title={STATE[i.state][lang]}><look.icon className="h-4 w-4" strokeWidth={2} /></span>
      <span className="min-w-0">
        <span className={cx("block leading-snug [overflow-wrap:anywhere]", i.state === "excluded" && "text-muted line-through decoration-muted/50")}>{assignmentOf({ cmid }) ? <button type="button" onClick={() => view(cmid)} className="plain text-left underline-offset-4 hover:underline">{i.name}</button> : i.item?.url ? <a href={i.item.url} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">{i.name}</a> : i.name}</span>
        <span className="block text-[12.5px] text-muted">{[i.state === "graded" ? null : STATE[i.state][lang], when, i.dropped ? t("la más baja, no cuenta", "lowest, not counted") : i.extra ? t("puntaje extra", "extra credit") : null].filter(Boolean).join(", ")}</span>
      </span>
      <span className="text-right">
        <span className="block font-semibold tabular-nums">{i.score == null ? "–" : grade(i.score)}</span>
        {!!i.weight && <span className="block text-[12.5px] tabular-nums text-muted">{i.score == null ? pct(i.weight) : t(`${points(i.weight * i.score)} de ${points(i.weight * 100)}`, `${points(i.weight * i.score)} of ${points(i.weight * 100)}`)}</span>}
      </span>
    </li>
  );
}
