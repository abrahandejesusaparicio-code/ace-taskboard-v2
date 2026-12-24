"use client";

import { useState } from "react";
import { disk } from "@/lib/disk";
import { saveFile } from "@/lib/saveFile";

// Last resort: the app itself couldn't start. It relies on nothing that could have failed.

const MINE = "pulse.v1.";
const mine = () => disk.keys().filter((k) => k.startsWith(MINE) && k !== `${MINE}prefs`);

export default function AppError({ error }: { error: Error }) {
  const [sure, setSure] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const es = document.documentElement.lang !== "en";
  const t = (a: string, b: string) => (es ? a : b);
  const copy = async () => {
    try {
      const { saved, path } = await saveFile("ace-taskboard-copia.json", JSON.stringify(Object.fromEntries(mine().map((k) => [k, disk.getItem(k)])), null, 1));
      if (saved) setNote(path ? t(`Copia guardada en ${path}`, `Copy saved in ${path}`) : t("Copia guardada.", "Copy saved."));
    } catch {
      setNote(t("No se pudo guardar la copia.", "The copy couldn't be saved."));
    }
  };
  const wipe = () => {
    if (!sure) return setSure(true);
    for (const k of mine()) disk.removeItem(k);
    window.location.reload();
  };
  const button = "h-10 rounded-full px-4 text-sm font-semibold";
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-5 px-6 py-10">
      <h1 className="text-[27px] leading-tight">{t("Ace Taskboard no pudo abrir", "Ace Taskboard couldn't open")}</h1>
      <p className="text-soft">{t("Tus datos siguen en este dispositivo. Recarga primero; si vuelve a pasar, guarda una copia y borra las notas guardadas: Moodle las vuelve a traer.", "Your data is still on this device. Reload first; if it happens again, save a copy and delete the saved grades: Moodle brings them back.")}</p>
      <p className="rounded-ctl bg-sunken px-4 py-3 text-[13px] text-soft [overflow-wrap:anywhere]">{error.message}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => window.location.reload()} className={`${button} bg-ink text-canvas`}>{t("Recargar", "Reload")}</button>
        <button type="button" onClick={copy} className={`${button} border border-line bg-surface`}>{t("Guardar una copia", "Save a copy")}</button>
        <button type="button" onClick={wipe} className={`${button} ${sure ? "bg-terracotta text-terracotta-ink" : "text-soft"}`}>{sure ? t("¿Borrar notas y planes?", "Delete grades and plans?") : t("Borrar las notas guardadas", "Delete the saved grades")}</button>
      </div>
      {note && <p role="status" className="text-[13px] text-muted">{note}</p>}
    </main>
  );
}
