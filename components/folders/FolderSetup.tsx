"use client";

// After choosing a folder, or to change what it has: what will be prepared, before doing it.

import { useMemo, useState } from "react";
import { FolderOpen } from "lucide-react";
import { useApp } from "@/components/app/state";
import { troubleText } from "@/components/assignment/words";
import { Button, Dot, Segmented, Sheet, Toggle } from "@/components/ui";
import { DEFAULTS, estimate, freeDir, isWanted, matchDir } from "@/lib/folders/plan.ts";
import type { Look } from "@/lib/folders/types.ts";
import { termLabel } from "@/lib/grades/term.ts";
import { sizeText } from "@/lib/moodle/files.ts";
import { useT } from "@/lib/prefs";
import { Converter } from "./words";

export default function FolderSetup() {
  const { choosing } = useApp().folders;
  return choosing && <Setup key={choosing.root} look={choosing} />;
}

function Setup({ look }: { look: Look }) {
  const { t, lang } = useT();
  const { folders, current, term, now } = useApp();
  const { jobs } = folders;
  const was = { ...DEFAULTS, ...look.options };
  const [all, setAll] = useState(was.all);
  const [off, setOff] = useState(was.off);
  const [into, setInto] = useState<Record<number, string>>(was.into);
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);

  const courses = current.filter((c) => !c.gone).map((c) => ({ id: c.id, name: c.name, color: c.color, tasks: jobs.filter((j) => j.a.courseId === c.id).length }));
  // Where a subject already has folders is where the next ones go.
  const homes = new Map(look.folders.filter((f) => f.here && f.path.includes("/")).map((f) => [f.course, f.path.slice(0, f.path.lastIndexOf("/"))]));
  const chosen = (c: { id: number; name: string }) => into[c.id] ?? matchDir(c.name, look.dirs) ?? freeDir(c.name, look.dirs);
  const has = useMemo(() => new Set(look.folders.map((f) => f.cmid)), [look]);
  const some = jobs.filter((j) => isWanted(j.a, { ...was, all, off }, has.has(j.a.cmid), now, j.graded));
  const size = estimate(some);
  const first = !look.options;

  const accept = async () => {
    setBusy(true);
    const mine = courses.filter((c) => !homes.has(c.id));
    await folders.accept({ all, off, into: Object.fromEntries(mine.map((c) => [c.id, chosen(c)])) }).catch((e: Error) => (setTrouble(troubleText(e, t)), setBusy(false)));
  };
  return (
    <Sheet
      open
      onClose={folders.cancel}
      title={t("Carpetas de tareas", "Assignment folders")}
      subtitle={termLabel(term, lang)}
      footer={
        <>
          <Button kind="ghost" onClick={folders.cancel}>{t("Cancelar", "Cancel")}</Button>
          <Button kind="primary" busy={busy} onClick={accept}>{first ? t("Preparar carpetas", "Prepare the folders") : t("Guardar", "Save")}</Button>
        </>
      }
    >
      <div className="flex items-center gap-3 rounded-[18px] border border-line bg-canvas p-4">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-ctl bg-sunken text-soft"><FolderOpen className="h-5 w-5" strokeWidth={1.8} /></span>
        <p className="min-w-0 flex-1 font-semibold leading-snug [overflow-wrap:anywhere]">{look.root}</p>
        <Button size="sm" kind="outline" onClick={() => folders.choose()}>{t("Elegir otra", "Choose another")}</Button>
      </div>
      <p className="mt-2.5 text-[13px] leading-snug text-muted">
        {first ? t("Cada tarea tendrá su carpeta aquí. Lo que ya está dentro no se mueve ni se borra.", "Each assignment will get its folder here. What is already inside isn't moved or deleted.") : t("Si eliges otra, estas carpetas se quedan donde están. Si las mueves tú, se reconocen en su nuevo lugar.", "If you choose another one, these folders stay where they are. If you move them yourself, they are recognised in their new place.")}
      </p>

      <h3 className="mb-2.5 mt-6 text-base">{t("Qué tareas", "Which assignments")}</h3>
      <Segmented label={t("Qué tareas", "Which assignments")} value={all ? "all" : "left"} onChange={(v) => setAll(v === "all")} options={[{ value: "all", label: t("Todas las del cuatrimestre", "All of the term") }, { value: "left", label: t("Solo las que faltan", "Only what's left") }]} />
      <p className="mt-2.5 text-[13px] text-muted">
        {some.length === 1 ? t("1 tarea", "1 assignment") : t(`${some.length} tareas`, `${some.length} assignments`)}
        {size.files > 0 && `, ${size.files === 1 ? t("1 archivo", "1 file") : t(`${size.files} archivos`, `${size.files} files`)}`}
        {size.bytes > 0 && ` (${sizeText(size.bytes)})`}. {t("Las nuevas llegan solas.", "New ones arrive on their own.")}
      </p>

      <h3 className="mb-2.5 mt-6 text-base">{t("Materias", "Subjects")}</h3>
      <ul className="divide-y divide-line rounded-[18px] border border-line">
        {courses.map((c) => {
          const on = !off.includes(c.id);
          const home = homes.get(c.id);
          return (
            <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-2.5 px-4 py-3">
              <Dot color={c.color} />
              <div className="min-w-0 flex-1 basis-44">
                <p className="text-sm font-semibold leading-snug">{c.name}</p>
                <p className="text-[12.5px] text-muted">{home ? t(`En «${home}»`, `In “${home}”`) : c.tasks === 1 ? t("1 tarea", "1 assignment") : t(`${c.tasks} tareas`, `${c.tasks} assignments`)}</p>
              </div>
              <Toggle on={on} onChange={(v) => setOff(v ? off.filter((x) => x !== c.id) : [...off, c.id])} label={t(`Carpetas de ${c.name}`, `Folders for ${c.name}`)} />
              {on && !home && look.dirs.length > 0 && (
                <select aria-label={t(`Carpeta para ${c.name}`, `Folder for ${c.name}`)} value={chosen(c)} onChange={(e) => setInto({ ...into, [c.id]: e.target.value })} className="field basis-full cursor-pointer">
                  <option value={freeDir(c.name, look.dirs)}>{t(`Una nueva: «${freeDir(c.name, look.dirs)}»`, `A new one: “${freeDir(c.name, look.dirs)}”`)}</option>
                  {look.dirs.map((d) => <option key={d} value={d}>{t(`Tu carpeta «${d}»`, `Your folder “${d}”`)}</option>)}
                </select>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-6"><Converter version={look.converter} install={look.install} /></div>
      {trouble && <p role="alert" className="mt-4 text-[13px] text-terracotta-ink">{trouble}</p>}
    </Sheet>
  );
}
