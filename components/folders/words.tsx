"use client";

// What the folders say in several places, and opening them.

import { useCallback } from "react";
import { Copy } from "lucide-react";
import { troubleText } from "@/components/assignment/words";
import { useApp } from "@/components/app/state";
import { IconButton } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import type { Step } from "@/lib/folders/prepare.ts";
import type { FolderFile } from "@/lib/folders/types.ts";
import { standing, type Folders } from "@/lib/folders/useFolders";
import type { T } from "@/lib/moodle/rules.ts";
import { useT } from "@/lib/prefs";
import { DEMO } from "@/lib/pulse/demoFlag.ts";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const stepText = (s: Step, t: T) => (s.doing === "fetch" ? t(`Bajando ${s.file}…`, `Downloading ${s.file}…`) : t(`Pasando a PDF: ${s.file}…`, `Making the PDF: ${s.file}…`));

export const fileTrouble = (f: FolderFile, t: T) => (f.error ? `${f.name}: ${troubleText(new Error(f.error), t)}` : null);

/** One line for all of them. */
export function foldersText(folders: Folders, t: T): string {
  const { look, step, error, options } = folders;
  if (!look?.root) return t("Este cuatrimestre todavía no tiene carpeta.", "This term has no folder yet.");
  if (!look.ready) return t("La carpeta no está. ¿Falta conectar un disco?", "The folder isn't there. Is a disk not plugged in?");
  if (step) return stepText(step, t);
  if (error) return troubleText(error, t);
  const s = standing(folders);
  const left = [
    s.fetch && t(count(s.fetch, "archivo por bajar", "archivos por bajar"), count(s.fetch, "file to download", "files to download")),
    s.convert && t(count(s.convert, "PDF por hacer", "PDF por hacer"), count(s.convert, "PDF to make", "PDFs to make")),
    s.wrong && t(count(s.wrong, "problema", "problemas"), count(s.wrong, "problem", "problems")),
  ].filter(Boolean);
  const all = t(count(s.folders, "carpeta", "carpetas"), count(s.folders, "folder", "folders"));
  // Paused, nobody looks at what Moodle has that isn't in them.
  const fine = options.paused ? all : t(`${all} al día`, `${all} up to date`);
  const text = left.length ? `${all}, ${left.join(", ")}` : s.folders ? fine : t("Todavía no hay ninguna tarea que preparar.", "There is no assignment to prepare yet.");
  return options.paused ? `${t("En pausa", "Paused")}: ${text}` : text;
}

/** Opens a folder, or a file in it, with the computer's own programs. */
export function useShow() {
  const { t } = useT();
  const { folders } = useApp();
  const { show } = folders;
  const toast = useToast();
  return useCallback(
    (cmid: number | null, path: string | null = null) => {
      if (DEMO) return void toast(t("Es un ejemplo: no hay ninguna carpeta de verdad.", "It's a sample: there is no real folder."));
      show(cmid, path).catch((e: Error) => toast({ tone: "warn", text: troubleText(e, t) }));
    },
    [show, toast, t],
  );
}

/** What makes the PDFs, or what is missing for it. */
export function Converter({ version, install }: { version: string | null; install: string | null }) {
  const { t } = useT();
  const toast = useToast();
  if (version) return <p className="text-[13px] leading-snug text-muted">{t("Los Word, PowerPoint y Excel quedan también en PDF. El original se guarda: el PDF puede verse un poco distinto.", "Word, PowerPoint and Excel files get a PDF too. The original is kept: the PDF may look a little different.")}</p>;
  return (
    <div className="rounded-[18px] bg-peach p-4 text-peach-ink">
      <p className="text-sm font-semibold">{t("Falta LibreOffice para hacer los PDF", "LibreOffice is missing, and it makes the PDFs")}</p>
      <p className="mt-0.5 text-[13px] leading-snug">{t("Los archivos llegan igual. Cuando lo instales, los PDF se hacen solos.", "The files arrive anyway. Once you install it, the PDFs are made on their own.")}</p>
      {install && (
        <div className="mt-2.5 flex items-center gap-2 rounded-ctl bg-surface py-1 pl-3.5 pr-1 text-ink">
          <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap text-[13px] [scrollbar-width:none]">{install}</code>
          <IconButton icon={Copy} label={t("Copiar el comando", "Copy the command")} onClick={() => navigator.clipboard.writeText(install).then(() => toast(t("Comando copiado. Pégalo en una terminal.", "Command copied. Paste it in a terminal.")), () => toast({ tone: "warn", text: t("No se pudo copiar", "It couldn't be copied") }))} />
        </div>
      )}
    </div>
  );
}
