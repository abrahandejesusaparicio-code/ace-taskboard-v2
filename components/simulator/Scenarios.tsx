"use client";

import { useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import { Bookmark, FilePlus2, Trash2 } from "lucide-react";
import { useApp } from "@/components/app/state";
import { Button, Card, ConfirmButton, cx } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { grade } from "@/lib/grades/describe.ts";
import type { Scenario } from "@/lib/grades/simulate.ts";
import { usePrefs } from "@/lib/prefs";
import { go } from "@/lib/route";
import { ago } from "@/lib/when.ts";
import { isTouched, type Working } from "./working";

/** Named what-ifs, kept only on this device. */
export default function Scenarios({ working: w, target, setWorking, load, clear }: { working: Working; target: number; setWorking: Dispatch<SetStateAction<Working>>; load: (s: Scenario) => void; clear: () => void }) {
  const { t, lang } = usePrefs();
  const { pulse, course, now } = useApp();
  const toast = useToast();
  const saved = pulse.data.scenarios;
  const [name, setName] = useState("");
  const touched = Object.values(w.courses).some(isTouched);
  const current = saved.find((s) => s.id === w.id);
  const dirty = !!current && JSON.stringify([current.target, current.courses]) !== JSON.stringify([target, keep(w)]);

  const store = (id: string, title: string, createdAt: number) => {
    const at = Date.now();
    const s: Scenario = { id, name: title, target, courses: keep(w), createdAt, updatedAt: at };
    pulse.saveScenario(s);
    setWorking((x) => ({ ...x, id, name: title, createdAt }));
    toast({ text: t(`Guardado: ${title}`, `Saved: ${title}`) });
  };
  const create = (e: FormEvent) => {
    e.preventDefault();
    store(crypto.randomUUID(), name.trim() || t(`Escenario ${saved.length + 1}`, `Scenario ${saved.length + 1}`), Date.now());
    setName("");
  };
  const open = (s: Scenario) => {
    load(s);
    // Straight to a course it changes, unless the one on screen is one of them.
    const first = Object.keys(s.courses).find((id) => course(id));
    if (first) go("simulator", first);
  };

  return (
    <Card>
      <h2 className="text-base">{t("Escenarios guardados", "Saved scenarios")}</h2>
      {current && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-[14px] bg-lavender px-3.5 py-2.5 text-sm text-lavender-ink">
          <span className="min-w-0 flex-1 basis-32 truncate font-semibold">{current.name}</span>
          {dirty && <Button size="sm" kind="primary" onClick={() => store(current.id, current.name, current.createdAt)}>{t("Guardar cambios", "Save changes")}</Button>}
          <Button size="sm" kind="outline" className="text-ink" icon={FilePlus2} onClick={clear}>{t("Nuevo", "New")}</Button>
        </div>
      )}
      {(!current || dirty) && (
        <form onSubmit={create} className="mt-3 flex gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} disabled={!touched} placeholder={t("Nombre", "Name")} aria-label={t("Nombre del escenario", "Scenario name")} className="field disabled:opacity-60" />
          <Button type="submit" icon={Bookmark} disabled={!touched}>{current ? t("Guardar como", "Save as") : t("Guardar", "Save")}</Button>
        </form>
      )}
      {saved.length > 0 && (
        <ul className="mt-3 divide-y divide-line">
          {saved.map((s) => {
            const names = Object.keys(s.courses).map((id) => course(id)?.name).filter(Boolean) as string[];
            return (
              <li key={s.id} className="flex items-center gap-2 py-2.5">
                <button type="button" onClick={() => open(s)} aria-current={s.id === w.id || undefined} className="min-w-0 flex-1 text-left">
                  <span className={cx("block truncate font-semibold underline-offset-4 hover:underline", s.id === w.id && "text-lavender-ink")}>{s.name}</span>
                  <span className="block truncate text-[12.5px] text-muted">{[t(`meta ${grade(s.target)}`, `target ${grade(s.target)}`), names.length > 1 ? t(`${names.length} materias`, `${names.length} subjects`) : names[0], ago(s.updatedAt, lang, now)].filter(Boolean).join(", ")}</span>
                </button>
                <ConfirmButton size="sm" icon={Trash2} aria-label={t(`Eliminar ${s.name}`, `Delete ${s.name}`)} ask={t("¿Eliminar?", "Delete?")} onConfirm={() => { pulse.removeScenario(s.id); if (s.id === w.id) setWorking((x) => ({ ...x, id: null })); }}>{null}</ConfirmButton>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 text-[12.5px] leading-snug text-muted">{!touched && `${t("Mueve alguna nota y podrás guardarla con un nombre.", "Move a score and you can save it under a name.")} `}{t("Se quedan en este dispositivo.", "They stay on this device.")}</p>
    </Card>
  );
}

const keep = (w: Working) => Object.fromEntries(Object.entries(w.courses).filter(([, s]) => isTouched(s)));
