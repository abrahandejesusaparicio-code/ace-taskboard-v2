"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { TopBar } from "@/components/app/Shell";
import { useApp } from "@/components/app/state";
import { Button, Card, cx, Segmented, TONE } from "@/components/ui";
import { reason } from "@/components/app/parts";
import { today } from "@/lib/dateRange";
import { points } from "@/lib/grades/describe.ts";
import { usePrefs } from "@/lib/prefs";
import { go } from "@/lib/route";
import { longDate, monthShort } from "@/lib/when.ts";
import { useAgenda } from "./agenda";
import Month from "./Month";
import NextClasses from "./NextClasses";
import Timetable from "./Timetable";
import Week from "./Week";

type Tab = "week" | "month" | "classes";

export default function Calendar({ tab }: { tab: string | null }) {
  const { t, lang } = usePrefs();
  const { now, create } = useApp();
  /** A day chosen from the row of classes. Each time is a new one, so the same day can be opened again. */
  const [open, setOpen] = useState<{ day: string } | null>(null);
  const on: Tab = tab === "month" || tab === "classes" ? tab : "week";
  return (
    <>
      <TopBar title={t("Calendario", "Calendar")} sub={longDate(now, lang)} />
      <div className="mb-5 flex items-center justify-between gap-3">
        <Segmented<Tab>
          className="min-w-0"
          label={t("Ver por", "View by")}
          value={on}
          onChange={(v) => go("calendar", v === "week" ? null : v)}
          options={[{ value: "week", label: t("Semana", "Week") }, { value: "month", label: t("Mes", "Month") }, { value: "classes", label: t("Horario", "Classes") }]}
        />
        {on !== "classes" && <Button kind="primary" icon={Plus} onClick={() => create()} aria-label={t("Nueva tarea", "New task")} className="max-sm:w-10 max-sm:!px-0"><span className="max-sm:hidden">{t("Nueva tarea", "New task")}</span></Button>}
      </div>
      {on !== "classes" && <NextClasses onPick={(day) => setOpen({ day })} />}
      {on !== "classes" && <Upcoming />}
      {on === "week" ? <Week open={open} /> : on === "month" ? <Month open={open} /> : <Timetable />}
    </>
  );
}

const SPAN = 30;

/** What is due in the next month, in a row to skim. */
function Upcoming() {
  const { t, lang } = usePrefs();
  const { now, show, unfinished } = useApp();
  const agenda = useAgenda();
  const from = today().getTime();
  const list = agenda.coming(from, from + SPAN * 86_400_000);
  if (!list.length) return null;
  return (
    <Card pad={false} className="mb-5 flex flex-col gap-3 overflow-hidden py-4 pl-5 sm:flex-row sm:items-center sm:gap-5 sm:pl-6">
      <div className="shrink-0">
        <h2 className="text-[15px]">{t("Próximas entregas", "Coming up")}</h2>
        <p className="text-[13px] text-muted">{t(`${list.length} en ${SPAN} días`, `${list.length} in ${SPAN} days`)}</p>
      </div>
      <ul className="flex min-w-0 flex-1 gap-2.5 overflow-x-auto pb-1 pr-5 [scrollbar-width:thin]">
        {list.map((w) => {
          const d = new Date(w.dueAt!);
          const tone = w.dueAt! - now < 3 * 86_400_000 ? "peach" : (w.points ?? 0) >= 10 ? "blue" : "neutral";
          const why = reason(w, unfinished(w), t);
          return (
            <li key={w.key} className="shrink-0">
              <button type="button" onClick={() => show(w)} title={why?.label} className="tap flex h-full max-w-[250px] items-stretch overflow-hidden rounded-[14px] border border-line bg-surface text-left hover:border-muted/50">
                <span className={cx("flex w-[52px] shrink-0 flex-col items-center justify-center py-1.5", TONE[tone])}><b className="text-[17px] font-semibold leading-none">{d.getDate()}</b><span className="mt-0.5 text-[11.5px] leading-none">{monthShort(d, lang)}</span></span>
                <span className="min-w-0 px-3 py-2"><span className="block truncate text-[13.5px] font-semibold leading-snug">{w.title}</span><span className="block truncate text-[12.5px] leading-snug text-muted">{[w.course?.name, w.points != null && `${points(w.points)} pts`].filter(Boolean).join(", ") || t("Tarea propia", "Your own task")}</span></span>
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
