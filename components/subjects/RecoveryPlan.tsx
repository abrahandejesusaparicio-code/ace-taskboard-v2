"use client";

import { ArrowUpRight, Plus, RotateCcw, SlidersHorizontal, Zap } from "lucide-react";
import { neededText, reason } from "@/components/app/parts";
import { useApp, type Course } from "@/components/app/state";
import { countKind, KIND } from "@/components/app/words";
import { Card, LinkButton, NumberField, Pill } from "@/components/ui";
import { draftFor } from "@/components/tasks/draft";
import { grade, needed, points } from "@/lib/grades/describe.ts";
import { recovery, type Step } from "@/lib/grades/recovery.ts";
import { usePrefs } from "@/lib/prefs";
import { href } from "@/lib/route";
import { dueText } from "@/lib/when.ts";

/** What can still move the grade, what to do first and what each thing takes. */
export default function RecoveryPlan({ course: c }: { course: Course }) {
  const { t, lang } = usePrefs();
  const { pulse, now, tasks, link, edit } = useApp();
  const { a } = c;
  const plan = recovery(a, pulse.data.effort, now);
  if (!plan.steps.length && !a.retakes.length) return null;
  const most = Math.max(1, ...plan.steps.map((s) => s.points ?? 0));
  const list = plan.kinds.map((k) => countKind(k.kind, k.count, t));
  const spoken = list.length > 1 ? `${list.slice(0, -1).join(", ")} ${t("y", "and")} ${list[list.length - 1]}` : list[0];
  const need = a.aim.required;
  const goal = a.aim.target === a.target ? grade(a.target) : t(`la reválida (${grade(a.aim.target)})`, `the reválida (${grade(a.aim.target)})`);
  const onBoard = new Map(tasks.tasks.flatMap((x) => { const l = link(x); return l?.courseId === c.id ? [[l.itemId, x] as const] : []; }));
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <h2 className="text-lg">{a.status === "secured" ? t("Lo que todavía suma", "What still adds") : t("Plan de recuperación", "Recovery plan")}</h2>
          {plan.steps.length > 0 && (
            <p className="mt-1 text-sm leading-snug text-muted">
              {t("Quedan", "Left to do:")} {spoken}{plan.points != null && t(`, que juntos valen ${points(plan.points)} puntos`, `, worth ${points(plan.points)} points together`)}.{" "}
              {need != null && need > 0 && need <= 100 && t(`Con ${needed(need)} en cada uno llegas a ${goal}.`, `${needed(need)} on each one reaches ${goal}.`)}
            </p>
          )}
        </div>
        <LinkButton size="sm" kind="sim" icon={SlidersHorizontal} href={href("simulator", c.id)}>{t("Probar notas", "Try scores")}</LinkButton>
      </div>
      <ol className="mt-4 divide-y divide-line">
        {plan.steps.map((s) => <Row key={s.item.id} step={s} course={c} most={most} task={onBoard.get(s.item.id) ?? null} onEdit={edit} />)}
      </ol>
      {a.retakes.length > 0 && (
        <div className="mt-5 rounded-[18px] bg-sage p-4 text-sage-ink">
          <p className="flex items-center gap-2 font-semibold"><RotateCcw className="h-4 w-4" />{t(`Repetir quices puede sumar hasta ${points(a.retakeGain)} puntos`, `Retaking quizzes can add up to ${points(a.retakeGain)} points`)}</p>
          <ul className="mt-2 space-y-1 text-sm">
            {a.retakes.map((r) => (
              <li key={r.item.id} className="flex items-baseline justify-between gap-3">
                <span className="min-w-0">{r.item.item?.url ? <a href={r.item.item.url} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">{r.item.name}</a> : r.item.name}, {t(`sacaste ${grade(r.item.score!)}`, `you got ${grade(r.item.score!)}`)}</span>
                <span className="whitespace-nowrap font-semibold">+{points(r.points)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[13px]">{t("Moodle dice que aún aceptan intentos. Confírmalo con el profe.", "Moodle says they still take attempts. Check with your teacher.")}</p>
        </div>
      )}
    </Card>
  );
}

function Row({ step: s, course: c, most, task, onEdit }: { step: Step; course: Course; most: number; task: import("@/lib/types").Task | null; onEdit: (t: import("@/lib/types").Task) => void }) {
  const { t, lang } = usePrefs();
  const { pulse, now, create } = useApp();
  const I = KIND[s.kind].icon;
  const work = { title: s.item.name, course: c, item: s.item, dueAt: s.item.dueAt, points: s.points, needed: s.needed, rank: s.rank } as Parameters<typeof reason>[0];
  const need = neededText({ needed: s.needed, course: c }, t);
  const why = reason(work, t);
  const url = s.item.item?.url;
  const all = c.a.aim.required;
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3.5 gap-y-2 py-4">
      <span className="grid h-10 w-10 place-items-center rounded-ctl bg-sunken text-soft"><I className="h-5 w-5" strokeWidth={1.8} /></span>
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {task ? <button type="button" onClick={() => onEdit(task)} className="text-left font-semibold leading-snug underline-offset-4 hover:underline">{s.item.name}</button> : <span className="font-semibold leading-snug">{s.item.name}</span>}
          {why && <Pill tone={why.tone} icon={why.icon}>{why.label}</Pill>}
          {s.bestReturn && <Pill tone="sage" icon={Zap} title={t(`${points(s.perHour!)} puntos por hora`, `${points(s.perHour!)} points per hour`)}>{t("Rinde más", "Best return")}</Pill>}
        </p>
        <p className="mt-0.5 text-[13px] text-muted">{t(...KIND[s.kind].one)}, {s.item.state === "planned" ? t("sin publicar", "not published yet") : s.item.dueAt ? dueText(s.item.dueAt, lang, now) : t("sin fecha", "no date")}</p>
        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-muted">
          <label className="inline-flex items-center gap-1.5">
            {t("Me toma", "Takes me")} <NumberField value={pulse.data.effort[s.item.id] ?? null} onValue={(v) => pulse.setEffort(s.item.id, v)} max={200} digits={1} placeholder="–" aria-label={t(`Horas que te toma ${s.item.name}`, `Hours ${s.item.name} takes you`)} className="!w-14 !rounded-lg !px-2 !py-1 text-[13px]" /> {t("horas", "hours")}
          </label>
          {!task && s.item.item && <button type="button" onClick={() => create(draftFor({ title: s.item.name, course: c, item: s.item, dueAt: s.item.dueAt, points: s.points }))} className="inline-flex items-center gap-1 font-semibold text-soft underline-offset-4 hover:underline"><Plus className="h-3.5 w-3.5" />{t("Al tablero", "To the board")}</button>}
          {url && <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-soft underline-offset-4 hover:underline"><ArrowUpRight className="h-3.5 w-3.5" />Moodle</a>}
        </div>
      </div>
      <div className="w-[104px] text-right sm:w-[190px]" title={need.hint}>
        <p className="font-semibold leading-tight">{s.points == null ? t("Peso sin saber", "Unknown weight") : `${points(s.points)} pts`}</p>
        {s.points != null && <div aria-hidden className="ml-auto mt-1.5 h-2 w-full overflow-hidden rounded-full bg-sunken"><div className="stripes ml-auto h-full rounded-full bg-earned/20" style={{ width: `${(s.points / most) * 100}%` }} /></div>}
        {s.needed != null && (
          <p className="mt-1.5 text-[13px] leading-tight text-muted">
            {s.needed <= 0 ? t("llegas aun con 0", "0 still gets you there") : s.needed <= 100 ? <>{t("aquí basta", "enough here:")} <b className="font-semibold text-ink">{need.value}</b></> : all != null && all <= 100 ? <>{t("apunta a", "aim for")} <b className="font-semibold text-ink">{needed(all)}</b></> : t("no alcanza solo", "not enough alone")}
          </p>
        )}
      </div>
    </li>
  );
}
