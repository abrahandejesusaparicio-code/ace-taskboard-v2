"use client";

import { CalendarCheck2 } from "lucide-react";
import { PRIORITY } from "@/components/app/parts";
import { useApp } from "@/components/app/state";
import { Card, Dot, Empty, Stat } from "@/components/ui";
import { usePrefs } from "@/lib/prefs";
import { PRIORITIES, type Task } from "@/lib/types";
import { isSettled } from "@/lib/pulse/work.ts";
import { clock, weekday } from "@/lib/when.ts";

function Bar({ label, color, tasks }: { label: string; color: string; tasks: Task[] }) {
  const done = tasks.filter((x) => x.completed).length;
  return (
    <li>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
        <span className="flex min-w-0 items-center gap-2 font-semibold"><Dot color={color} /><span className="truncate">{label}</span></span>
        <span className="whitespace-nowrap tabular-nums text-muted">{done} / {tasks.length}</span>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-sunken"><div className="h-full animate-fill rounded-full transition-[width] duration-500 ease-calm" style={{ width: `${(done / tasks.length) * 100}%`, background: color }} /></div>
    </li>
  );
}

/** How the work is going: done against total, and what the next seven days hold. */
export default function Progress() {
  const { t, lang } = usePrefs();
  const { tasks: { tasks }, about, subjectOf, now, show } = useApp();
  if (!tasks.length) return <Card className="!p-0"><Empty icon={CalendarCheck2} title={t("Aún no hay tareas que medir", "No tasks to measure yet")} /></Card>;
  const done = tasks.filter((x) => x.completed).length;
  const percent = Math.round((done / tasks.length) * 100);
  const all = tasks.map(about);
  const open = all.filter((w) => !w.task!.completed).map((w) => ({ x: w.task!, at: w.dueAt, s: subjectOf(w), settled: isSettled(w) }));
  const late = open.filter((o) => o.at != null && o.at < now && !o.settled).length;
  const week = open.filter((o) => o.at != null && o.at >= now && o.at - now < 7 * 86_400_000).sort((a, b) => a.at! - b.at!);
  const groups = new Map<string, { color: string; list: Task[] }>();
  for (const w of all) {
    const s = subjectOf(w);
    if (s) groups.set(s.name, { color: s.color, list: [...(groups.get(s.name)?.list ?? []), w.task!] });
  }
  const bySubject = [...groups].sort(([a], [b]) => a.localeCompare(b, lang));
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start">
      <Card className="!p-0">
        <div className="px-5 pb-5 pt-6 sm:px-7">
          <p className="text-[72px] font-medium leading-[0.9] tracking-[-0.05em]">{percent}<span className="text-[0.5em] tracking-normal text-muted"> %</span></p>
          <p className="mt-2 font-semibold">{t(`${done} de ${tasks.length} tareas hechas`, `${done} of ${tasks.length} tasks done`)}</p>
          <dl className="mt-5 grid grid-cols-3 divide-x divide-line border-t border-line pt-4 [&>*+*]:pl-5">
            <Stat label={t("Pendientes", "Open")} value={open.length} />
            <Stat label={t("Esta semana", "This week")} value={week.length} />
            <Stat label={t("Vencidas", "Overdue")} value={late} />
          </dl>
        </div>
        <div className="grid gap-x-10 gap-y-7 border-t border-line px-5 py-6 sm:grid-cols-2 sm:px-7">
          <section>
            <h2 className="mb-4 text-base">{t("Por materia", "By subject")}</h2>
            {bySubject.length ? <ul className="space-y-4">{bySubject.map(([name, g]) => <Bar key={name} label={name} color={g.color} tasks={g.list} />)}</ul> : <p className="text-sm text-muted">{t("Asigna materias a tus tareas para verlas aquí.", "Give your tasks a subject to see them here.")}</p>}
          </section>
          <section>
            <h2 className="mb-4 text-base">{t("Por prioridad", "By priority")}</h2>
            <ul className="space-y-4">{PRIORITIES.map((p) => ({ p, list: tasks.filter((x) => x.priority === p) })).filter((r) => r.list.length).map(({ p, list }) => <Bar key={p} label={PRIORITY[p][lang]} color={PRIORITY[p].color} tasks={list} />)}</ul>
          </section>
        </div>
      </Card>
      <Card>
        <h2 className="mb-3 text-base">{t("Próximos 7 días", "Next 7 days")}</h2>
        {week.length ? (
          <ul className="divide-y divide-line">
            {week.map(({ x, at, s }) => {
              return (
                <li key={x.id}>
                  <button type="button" onClick={() => show(about(x))} className="tap -mx-2 flex w-[calc(100%+1rem)] items-center gap-4 rounded-ctl px-2 py-3 text-left">
                    <span className="w-10 shrink-0 text-center"><span className="block text-xs text-muted">{weekday(at!, lang, "short")}</span><span className="block text-xl font-semibold leading-tight tabular-nums">{new Date(at!).getDate()}</span></span>
                    <span className="h-9 w-[3px] shrink-0 rounded-full" style={{ background: s?.color ?? "rgb(var(--line))" }} />
                    <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{x.title}</span><span className="block truncate text-[13px] text-muted">{s?.name ?? t("Sin materia", "No subject")}, {clock(at!)}</span></span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : <p className="py-4 text-sm text-muted">{t("Nada vence en los próximos siete días.", "Nothing is due in the next seven days.")}</p>}
      </Card>
    </div>
  );
}
