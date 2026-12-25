"use client";

// What the university changed in the timetable, wherever it is told.

import { ArrowRightLeft, CalendarPlus, CalendarX, Clock, DoorOpen, UserRound, type LucideIcon } from "lucide-react";
import { useApp } from "@/components/app/state";
import { Card, cx, TONE, type Tone } from "@/components/ui";
import { sayChange, sayWhen } from "@/lib/official/often.ts";
import type { ClassChange, ClassChangeKind, OfficialRecord } from "@/lib/official/types.ts";
import { usePrefs } from "@/lib/prefs";
import type { ScheduleEntry } from "@/lib/scheduleTypes";
import { relativeDay, shortDate } from "@/lib/when.ts";

const LOOK: Record<ClassChangeKind, [LucideIcon, Tone]> = {
  room: [DoorOpen, "peach"], when: [Clock, "peach"], added: [CalendarPlus, "sage"], removed: [CalendarX, "terracotta"],
  professor: [UserRound, "neutral"], modality: [ArrowRightLeft, "neutral"], status: [ArrowRightLeft, "neutral"], term: [CalendarPlus, "blue"],
};

/** Next to a class: where or when it was before, for some days. */
export function ChangeMark({ entry, className }: { entry: ScheduleEntry; className?: string }) {
  const { t, lang } = usePrefs();
  const { movedLately } = useApp();
  const list = movedLately(entry);
  if (!list.length) return null;
  // Only the last of each kind: what matters is how it was before the change that counts.
  const last = [list.find((c) => c.kind === "room"), list.find((c) => c.kind === "when")].filter((c): c is ClassChange => !!c);
  return (
    <span className={cx("mt-1 flex w-fit flex-wrap gap-x-3 rounded-full px-2.5 py-0.5 text-[12px] font-semibold", TONE.peach, className)}>
      {last.map((c) => <span key={c.id}>{c.kind === "room" ? `${t("Salón nuevo, antes", "New room, it was")} ${c.from || t("sin decir", "not said")}` : `${t("Cambió de hora, antes", "It moved, it was")} ${sayWhen(c.from, lang)}`}</span>)}
    </span>
  );
}

export function ClassChangeRow({ change: c, isNew }: { change: ClassChange; isNew?: boolean }) {
  const { t, lang } = usePrefs();
  const [I, tone] = LOOK[c.kind];
  const said = sayChange(c, lang);
  return (
    <li className="flex gap-3 py-2.5">
      <span className={cx("grid h-9 w-9 shrink-0 place-items-center rounded-full", TONE[tone])}><I className="h-4 w-4" strokeWidth={2} /></span>
      <span className="min-w-0 flex-1"><span className="block font-semibold leading-snug">{said.title}</span><span className="block text-[13px] text-muted first-letter:uppercase">{said.detail}</span></span>
      {isNew && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-sim"><span className="sr-only">{t("Sin leer", "Unread")}</span></span>}
    </li>
  );
}

/** The last changes, with their dates: what was told in a notice can be looked up here. */
export function PublishedNews({ record, now }: { record: OfficialRecord; now: number }) {
  const { t, lang } = usePrefs();
  const list = record.changes.slice(0, 12);
  if (!list.length) return null;
  const when = (at: number) => (now - at < 7 * 86_400_000 ? relativeDay(at, lang, now) : shortDate(at, lang, now));
  const days = [...new Set(list.map((c) => new Date(c.at).toDateString()))].map((d) => list.filter((c) => new Date(c.at).toDateString() === d));
  return (
    <Card className="mt-5">
      <h2 className="mb-2 text-base">{t("Cambios que publicó la universidad", "Changes the university published")}</h2>
      {days.map((d) => (
        <section key={d[0].at}>
          <h3 className="mt-2 text-[13px] font-semibold text-muted first-letter:uppercase">{when(d[0].at)}</h3>
          <ul className="grid gap-x-8 lg:grid-cols-2">{d.map((c) => <ClassChangeRow key={c.id} change={c} />)}</ul>
        </section>
      ))}
    </Card>
  );
}
