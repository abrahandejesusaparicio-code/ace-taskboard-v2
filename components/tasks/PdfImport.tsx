"use client";

import { useState } from "react";
import { DropPdf } from "@/components/app/DropPdf";
import { CheckBox, PRIORITY } from "@/components/app/parts";
import { useApp } from "@/components/app/state";
import { Button, Dot, Sheet } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { apiPost } from "@/lib/native";
import { pdfError } from "@/lib/pdfError.ts";
import { usePrefs } from "@/lib/prefs";
import { fold } from "@/lib/pulse/link.ts";
import type { ExtractedTask } from "@/lib/types";
import { shortDate } from "@/lib/when.ts";
import { parseISODate } from "@/lib/dateRange";

/** Claude reads a to-do PDF; nothing reaches the board until the list has been looked at. */
export default function PdfImport({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, lang } = usePrefs();
  const { tasks, subjects } = useApp();
  const toast = useToast();
  const [found, setFound] = useState<ExtractedTask[] | null>(null);
  const [skip, setSkip] = useState(new Set<number>());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => (onClose(), setFound(null), setError(null), setSkip(new Set()));
  const read = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("subjects", JSON.stringify(subjects.subjects.map(({ id, name }) => ({ id, name }))));
      const res = await apiPost("/api/extract", body);
      const json = (await res.json()) as { tasks?: ExtractedTask[]; error?: string };
      if (!res.ok) throw new Error(json.error ?? "");
      setFound(json.tasks ?? []);
    } catch (e) {
      setError(pdfError((e as Error).message, t));
    } finally {
      setBusy(false);
    }
  };
  const chosen = (found ?? []).filter((_, i) => !skip.has(i));
  const add = async () => {
    const byName = new Map(subjects.subjects.map((s) => [fold(s.name), s.id]));
    setBusy(true);
    const ok = await tasks.importExtracted(chosen.map(({ subject, ...e }) => ({ ...e, subject_id: subject ? (byName.get(fold(subject)) ?? null) : null })));
    setBusy(false);
    if (!ok) return;
    toast(t(`${chosen.length} ${chosen.length === 1 ? "tarea agregada" : "tareas agregadas"}`, `${chosen.length} ${chosen.length === 1 ? "task" : "tasks"} added`));
    close();
  };
  return (
    <Sheet
      open={open}
      onClose={close}
      title={t("Importar un PDF de tareas", "Import tasks from a PDF")}
      subtitle={found?.length ? t("Quita lo que no quieras y agrégalas.", "Uncheck what you don't want, then add them.") : undefined}
      footer={
        found && (
          <>
            <Button kind="ghost" onClick={() => setFound(null)}>{t("Otro PDF", "Another PDF")}</Button>
            <Button kind="primary" busy={busy} disabled={!chosen.length} onClick={add}>{t(`Agregar ${chosen.length}`, `Add ${chosen.length}`)}</Button>
          </>
        )
      }
    >
      {!found ? (
        <DropPdf title={t("Suelta aquí tu lista de pendientes", "Drop your to-do list here")} note={t("Claude lee el PDF, separa las tareas y les pone prioridad y fecha. El archivo se envía al servidor de la app solo para leerlo.", "Claude reads the PDF, splits it into tasks and sets priorities and dates. The file is sent to the app's server only to be read.")} busy={busy} error={error} onFile={read} />
      ) : !found.length ? (
        <p className="text-muted">{t("No encontré tareas en ese PDF.", "I found no tasks in that PDF.")}</p>
      ) : (
        <ul className="divide-y divide-line">
          {found.map((x, i) => {
            const on = !skip.has(i);
            const day = x.due_date ? parseISODate(x.due_date) : null;
            return (
              <li key={i} className="flex items-start gap-3 py-3">
                <CheckBox on={on} label={x.title} onChange={(v) => setSkip((s) => { const n = new Set(s); v ? n.delete(i) : n.add(i); return n; })} />
                <div className={on ? "" : "text-muted"}>
                  <p className="font-semibold leading-snug">{x.title}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-[13px] text-muted"><span className="inline-flex items-center gap-1.5"><Dot color={PRIORITY[x.priority].color} className="h-2 w-2" />{PRIORITY[x.priority][lang]}</span>{x.subject && <span>{x.subject}</span>}{day ? <span>{shortDate(day, lang)}</span> : x.deadline && <span>{x.deadline}</span>}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Sheet>
  );
}
