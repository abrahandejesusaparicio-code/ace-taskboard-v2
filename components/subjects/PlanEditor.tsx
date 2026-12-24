"use client";

import { useMemo, useState } from "react";
import { CircleAlert, CircleCheck, Plus, Trash2 } from "lucide-react";
import { useApp, type Course } from "@/components/app/state";
import { StatusPill } from "@/components/app/words";
import { Button, ConfirmButton, cx, Disclosure, Field, IconButton, NumberField, Sheet, Toggle } from "@/components/ui";
import { parseISODate, toISODate } from "@/lib/dateRange";
import { analyze } from "@/lib/grades/analyze.ts";
import { headline, issueText, points, STATE } from "@/lib/grades/describe.ts";
import { resolveCourse, stateOf, weightOptions } from "@/lib/grades/resolve.ts";
import type { CourseOverrides, PlannedItem, ResolvedCategory, ResolvedItem, ResolvedNode } from "@/lib/grades/types.ts";
import { usePrefs } from "@/lib/prefs";
import { nameIn, seenWeights } from "./SubjectDetail";

const without = <T,>(map: Record<string, T> | undefined, key: string) => Object.fromEntries(Object.entries(map ?? {}).filter(([k]) => k !== key)) as Record<string, T>;
const withKey = <T,>(map: Record<string, T> | undefined, key: string, value: T | null) => (value == null ? without(map, key) : { ...map, [key]: value });

/** Nothing empty is stored, so an untouched plan stays exactly as untouched. */
function tidy(o: CourseOverrides): CourseOverrides {
  const planned = o.planned?.filter((p) => p.name.trim());
  return Object.fromEntries(
    Object.entries({ ...o, planned }).filter(([, v]) => v != null && v !== false && !(typeof v === "object" && !Object.keys(v).length)),
  );
}

/** What the syllabus says and Moodle doesn't: weights, what is still to come, the official grade. */
export default function PlanEditor({ course: c, onClose }: { course: Course; onClose: () => void }) {
  const { t, lang } = usePrefs();
  const { pulse, now } = useApp();
  const saved = pulse.data.overrides[c.id];
  const [draft, setDraft] = useState<CourseOverrides>(saved ?? {});
  const patch = (p: Partial<CourseOverrides>) => setDraft((d) => ({ ...d, ...p }));

  const course = useMemo(() => resolveCourse(c.book, draft, pulse.data.policy, now), [c.book, draft, pulse.data.policy, now]);
  const a = useMemo(() => analyze(course), [course]);
  const ended = course.phase === "ended";
  const name = nameIn(course.roots);
  const planned = draft.planned ?? [];
  const rows = course.roots.filter((r) => !planned.some((p) => p.id === r.id) && (r.kind === "category" || r.state !== "excluded" || draft.weights?.[r.id] != null));
  const share = (r: ResolvedNode) => draft.weights?.[r.id] ?? (r.source !== "unknown" && r.weight != null ? r.weight * 100 : null);
  const parts = [...rows.map(share), ...planned.map((p) => p.weight ?? null)];
  const sum = parts.reduce<number>((s, x) => s + (x ?? 0), 0);
  const balanced = parts.every((x) => x != null) && Math.abs(sum - 100) < 0.51;
  const typed = Object.keys(draft.weights ?? {}).length > 0 || planned.some((p) => p.weight != null);
  const options = typed ? [] : weightOptions(course);
  const problem = a.issues.find((i) => i.blocking);

  const save = () => {
    pulse.setOverrides(c.id, () => ({ ...tidy(draft), seen: seenWeights(c) }));
    onClose();
  };
  const setPlanned = (id: string, p: Partial<PlannedItem>) => patch({ planned: planned.map((x) => (x.id === id ? { ...x, ...p } : x)) });

  return (
    <Sheet
      open
      wide
      onClose={onClose}
      title={t(`Plan de ${c.name}`, `Plan for ${c.name}`)}
      subtitle={t("Cópialo del programa. Lo que escribas aquí no lo cambia Moodle.", "Copy it from the syllabus. Moodle never overwrites what you write here.")}
      footer={
        <>
          {saved && <ConfirmButton className="mr-auto" ask={t("¿Borrar tu plan?", "Delete your plan?")} onConfirm={() => (pulse.clearOverrides(c.id), onClose())}>{t("Volver a lo de Moodle", "Back to Moodle's data")}</ConfirmButton>}
          <Button kind="ghost" onClick={onClose}>{t("Cancelar", "Cancel")}</Button>
          <Button kind="primary" onClick={save}>{t("Guardar", "Save")}</Button>
        </>
      }
    >
      <section>
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <h3 className="text-base">{t("Cuánto vale cada parte", "What each part is worth")}</h3>
          <span className={cx("flex items-center gap-1.5 text-[13px] font-semibold", balanced ? "text-sage-ink" : "text-peach-ink")}>
            {balanced ? <CircleCheck className="h-4 w-4" /> : <CircleAlert className="h-4 w-4" />}
            {balanced ? t("Suman 100 %", "They add up to 100%") : sum > 100.5 ? t(`Suman ${points(sum)} %: sobran ${points(sum - 100)}`, `They add up to ${points(sum)}%: ${points(sum - 100)} too many`) : t(`Suman ${points(sum)} %: faltan ${points(100 - sum)}`, `They add up to ${points(sum)}%: ${points(100 - sum)} missing`)}
          </span>
        </div>
        {options.length > 0 && (
          <div className="mb-3 rounded-[18px] bg-blue p-4 text-blue-ink">
            <p className="text-sm">{t("Estos repartos coinciden con Moodle. Si uno es el de tu programa, tócalo:", "These splits match Moodle. If one is in your syllabus, tap it:")}</p>
            <div className="mt-2.5 flex flex-wrap gap-2">{options.slice(0, 4).map((o) => { const text = Object.entries(o).map(([k, v]) => `${name(k)} ${v}`).join(", "); return <Button key={text} size="sm" kind="outline" className="h-auto min-h-8 whitespace-normal !py-1.5 text-left text-ink" onClick={() => patch({ weights: o })}>{text}</Button>; })}</div>
          </div>
        )}
        <ul className="divide-y divide-line">
          {rows.map((r) => (
            <Part key={r.id} node={r} draft={draft} ended={ended} onChange={patch} innerUnknown={a.issues.some((i) => i.code === "inner_unknown" && i.target === r.id)} course={c} />
          ))}
          {planned.map((p) => (
            <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_88px_auto] items-center gap-2 py-3">
              <div className="flex flex-wrap gap-2">
                <input value={p.name} onChange={(e) => setPlanned(p.id, { name: e.target.value })} placeholder={t("Nombre (p. ej. Examen final)", "Name (e.g. Final exam)")} aria-label={t("Nombre de la parte", "Part name")} className="field min-w-[11rem] flex-1" />
                <input type="date" value={p.dueAt ? toISODate(new Date(p.dueAt)) : ""} onChange={(e) => { const d = parseISODate(e.target.value); setPlanned(p.id, { dueAt: d ? new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59).getTime() : null }); }} aria-label={t("Fecha", "Date")} className="field !w-auto" />
              </div>
              <Percent value={p.weight} onValue={(v) => setPlanned(p.id, { weight: v })} label={t(`Peso de ${p.name || "la parte nueva"}`, `Weight of ${p.name || "the new part"}`)} />
              <IconButton icon={Trash2} label={t("Quitar", "Remove")} onClick={() => patch({ planned: planned.filter((x) => x.id !== p.id) })} />
            </li>
          ))}
        </ul>
        {!ended && <Button size="sm" kind="ghost" icon={Plus} className="mt-2" onClick={() => patch({ planned: [...planned, { id: `plan:${crypto.randomUUID()}`, name: "", categoryId: null, weight: null, dueAt: null }] })}>{t("Agregar una parte que Moodle no muestra", "Add a part Moodle doesn't show")}</Button>}
      </section>

      {!ended && (
        <section className="mt-6 flex items-start justify-between gap-4 rounded-[18px] bg-sunken p-4">
          <div>
            <p className="font-semibold">{t("El plan está completo", "The plan is complete")}</p>
            <p className="mt-0.5 text-[13px] leading-snug text-muted">{t("No habrá más partes ni más actividades. Solo así puedo decir que una materia está asegurada o que ya no alcanza.", "There won't be more parts or activities. Only then can I say a course is secured or out of reach.")}</p>
          </div>
          <Toggle on={!!draft.complete} onChange={(complete) => patch({ complete })} label={t("El plan está completo", "The plan is complete")} />
        </section>
      )}

      <section className="mt-6 grid gap-4 sm:grid-cols-2">
        <Field label={t("Nota oficial, si ya la publicaron", "Official grade, if it is out")} hint={t("Vale más que cualquier cálculo.", "It overrides any calculation.")}><NumberField value={draft.official ?? null} onValue={(v) => patch({ official: v ?? undefined })} placeholder="–" /></Field>
        <Field label={t("Créditos", "Credits")} hint={t("Se usan solo si todas las materias los tienen.", "Only used if every course has them.")}><NumberField value={draft.credits ?? null} onValue={(v) => patch({ credits: v ?? undefined })} max={30} digits={1} placeholder="–" /></Field>
      </section>
      <div className="mt-4 flex items-center justify-between gap-4 border-t border-line pt-4">
        <p className="text-sm">{t("Este curso ofrece reválida", "This course offers a reválida")}</p>
        <Toggle on={draft.policy?.retakeOffered ?? pulse.data.policy.retakeOffered} onChange={(on) => patch({ policy: { ...draft.policy, retakeOffered: on } })} label={t("Este curso ofrece reválida", "This course offers a reválida")} />
      </div>

      <div aria-live="polite" className="mt-6 rounded-[18px] border border-line bg-canvas p-4">
        <p className="mb-2 text-[13px] text-muted">{t("Con este plan", "With this plan")}</p>
        <StatusPill a={a} />
        <p className="mt-2 font-semibold leading-snug">{problem ? issueText(problem, lang, name) : headline(a, lang)}</p>
      </div>
    </Sheet>
  );
}

function Percent({ value, onValue, label, placeholder }: { value: number | null; onValue: (v: number | null) => void; label: string; placeholder?: string }) {
  return (
    <span className="relative block">
      <NumberField value={value} onValue={onValue} aria-label={label} placeholder={placeholder ?? "–"} className="!pr-7" />
      <span aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted">%</span>
    </span>
  );
}

function Part({ node: n, draft, ended, onChange, innerUnknown, course: c }: { node: ResolvedNode; draft: CourseOverrides; ended: boolean; onChange: (p: Partial<CourseOverrides>) => void; innerUnknown: boolean; course: Course }) {
  const { t, lang } = usePrefs();
  const { now } = useApp();
  const cat = n.kind === "category" ? (n as ResolvedCategory) : null;
  const items = (cat?.children ?? []).filter((x): x is ResolvedItem => x.kind === "item" && x.item != null);
  const published = items.length;
  const moodle = cat ? cat.category.weight : (n as ResolvedItem).item?.weight;
  const typed = draft.weights?.[n.id] ?? null;
  const known = typed == null && n.weight != null && n.source !== "unknown" ? points(n.weight * 100) : undefined;
  const inner = innerUnknown || items.some((i) => draft.itemWeights?.[i.id] != null);
  return (
    <li className="py-3">
      <div className="grid grid-cols-[minmax(0,1fr)_88px] items-center gap-3">
        <div className="min-w-0">
          <p className="font-semibold leading-snug">{n.name}</p>
          <p className="text-[13px] text-muted">{moodle ? t(`Moodle: ${points(moodle * 100)} % de lo calificado`, `Moodle: ${points(moodle * 100)}% of what is graded`) : t("Moodle aún no le da peso", "Moodle gives it no weight yet")}</p>
        </div>
        <Percent value={typed} placeholder={known} label={t(`Peso de ${n.name}`, `Weight of ${n.name}`)} onValue={(v) => onChange({ weights: withKey(draft.weights, n.id, v) })} />
      </div>
      {cat && !ended && (
        <label className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-muted">
          {t(`Ya hay ${published}. Al final serán`, `${published} so far. In the end there will be`)}
          <NumberField value={draft.expected?.[n.id] ?? null} onValue={(v) => onChange({ expected: withKey(draft.expected, n.id, v == null ? null : Math.round(v)) })} min={published} max={40} digits={0} placeholder={String(published)} aria-label={t(`Actividades en total de ${n.name}`, `Total activities in ${n.name}`)} className="!w-16 !py-1 text-[13px]" />
        </label>
      )}
      {items.length > 0 && (
        <Disclosure className="mt-1" open={innerUnknown} title={<span className="text-[13px] font-semibold text-soft">{t("Corregir actividades", "Correct activities")}</span>}>
          {inner && <p className="mb-2 text-[13px] text-muted">{t("Escribe cuánto vale cada una dentro de esta parte. Deben sumar 100 %.", "Enter what each one is worth inside this part. They should add up to 100%.")}</p>}
          <ul className="space-y-2">
            {items.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-2 text-sm sm:flex-nowrap">
                <span className="min-w-0 flex-1 basis-40 truncate" title={i.name}>{i.name}</span>
                <select aria-label={t(`Estado de ${i.name}`, `State of ${i.name}`)} value={draft.states?.[i.id] ?? ""} onChange={(e) => onChange({ states: withKey(draft.states, i.id, (e.target.value || null) as never) })} className="field !w-auto max-w-[230px] cursor-pointer !py-1.5 text-[13px]">
                  <option value="">{t("Según Moodle", "As in Moodle")}: {STATE[stateOf(i.item!, ignoring(draft, i.id), c.a.course.phase, now)][lang].toLowerCase()}</option>
                  {i.item!.score == null && <><option value="submitted">{t("Ya la entregué", "I handed it in")}</option><option value="open">{t("Todavía se puede hacer", "It can still be done")}</option><option value="closed">{t("Cerró sin entrega: cuenta 0", "Closed, not handed in: counts 0")}</option></>}
                  <option value="excluded">{t("No cuenta", "Doesn't count")}</option>
                </select>
                {inner && <span className="w-[84px] shrink-0"><Percent value={draft.itemWeights?.[i.id] ?? null} onValue={(v) => onChange({ itemWeights: withKey(draft.itemWeights, i.id, v) })} label={t(`Peso de ${i.name}`, `Weight of ${i.name}`)} /></span>}
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
    </li>
  );
}

/** The plan without what was said about one activity: to show what Moodle alone says. */
const ignoring = (o: CourseOverrides, id: string): CourseOverrides => ({ ...o, states: without(o.states, id) });
