"use client";

import { useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useApp } from "@/components/app/state";
import { Button, ConfirmButton, cx, Sheet } from "@/components/ui";
import { useT } from "@/lib/prefs";
import { SUBJECT_SWATCHES, type Subject } from "@/lib/types";

/** The subjects tasks are filed under. Their color is used on every screen. */
export default function SubjectManager({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useT();
  const { subjects } = useApp();
  const [name, setName] = useState("");
  const [color, setColor] = useState(SUBJECT_SWATCHES[0]);
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    subjects.addSubject(name.trim(), color);
    setName("");
    setColor(SUBJECT_SWATCHES[(SUBJECT_SWATCHES.indexOf(color) + 1) % SUBJECT_SWATCHES.length]);
  };
  return (
    <Sheet open={open} onClose={onClose} title={t("Nombres y colores", "Names and colors")} subtitle={t("Con el mismo nombre que en Moodle, una materia se une sola a su curso.", "With the same name as in Moodle, a subject joins its course by itself.")}>
      <ul className="divide-y divide-line">{subjects.subjects.map((s) => <Row key={s.id} subject={s} />)}</ul>
      <form onSubmit={add} className="mt-5 rounded-[18px] border border-line bg-canvas p-4">
        <p className="mb-3 font-semibold">{t("Nueva materia", "New subject")}</p>
        <div className="flex gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("Nombre", "Name")} aria-label={t("Nombre de la materia", "Subject name")} className="field" />
          <Button kind="primary" type="submit" icon={Plus} disabled={!name.trim()}>{t("Agregar", "Add")}</Button>
        </div>
        <Swatches value={color} onChange={setColor} className="mt-3" />
      </form>
    </Sheet>
  );
}

function Row({ subject: s }: { subject: Subject }) {
  const { t } = useT();
  const { subjects, tasks } = useApp();
  const [name, setName] = useState(s.name);
  const [picking, setPicking] = useState(false);
  const used = tasks.tasks.filter((x) => x.subject_id === s.id).length;
  const commit = () => (name.trim() && name.trim() !== s.name ? subjects.renameSubject(s.id, name.trim()) : setName(s.name));
  return (
    <li className="py-3">
      <div className="flex items-center gap-2">
        <button type="button" aria-expanded={picking} aria-label={t(`Cambiar el color de ${s.name}`, `Change the color of ${s.name}`)} onClick={() => setPicking((v) => !v)} className="grid h-9 w-9 shrink-0 place-items-center rounded-full hover:bg-sunken"><span className="h-5 w-5 rounded-full" style={{ background: s.color }} /></button>
        <input
          value={name}
          aria-label={t("Nombre de la materia", "Subject name")}
          onChange={(e) => setName(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") (e.stopPropagation(), e.preventDefault(), setName(s.name));
          }}
          className="field border-transparent !bg-transparent font-semibold hover:border-line"
        />
        <ConfirmButton size="sm" icon={Trash2} aria-label={t(`Eliminar ${s.name}`, `Delete ${s.name}`)} ask={used ? t(`¿Quitarla de ${used}?`, `Remove from ${used}?`) : t("¿Eliminar?", "Delete?")} onConfirm={() => subjects.removeSubject(s.id)}>{null}</ConfirmButton>
      </div>
      {picking && <Swatches value={s.color} onChange={(c) => (subjects.setColor(s.id, c), setPicking(false))} className="ml-11 mt-2 animate-fade" />}
    </li>
  );
}

function Swatches({ value, onChange, className }: { value: string; onChange: (c: string) => void; className?: string }) {
  const { t } = useT();
  return (
    <div className={cx("flex flex-wrap items-center gap-2", className)}>
      {SUBJECT_SWATCHES.map((c) => <button key={c} type="button" aria-label={`${t("Color", "Color")} ${c}`} aria-pressed={value === c} onClick={() => onChange(c)} className={cx("h-7 w-7 rounded-full transition-transform hover:scale-110 [--give:0.85]", value === c && "ring-2 ring-ink ring-offset-2 ring-offset-surface")} style={{ background: c }} />)}
      <label className="relative grid h-7 w-7 cursor-pointer place-items-center rounded-full border border-dashed border-muted text-xs text-muted" title={t("Otro color", "Another color")}>
        +<input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={t("Otro color", "Another color")} className="absolute inset-0 cursor-pointer opacity-0" />
      </label>
    </div>
  );
}
