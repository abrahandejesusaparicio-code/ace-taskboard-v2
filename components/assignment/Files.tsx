"use client";

// Files that live in Moodle. Only their names are here; each one is fetched when it is opened.

import { useCallback, useState, type ReactNode } from "react";
import { Download, File, FileArchive, FileAudio, FileImage, FileSpreadsheet, FileText, FileVideo, Loader2, Presentation } from "lucide-react";
import { cx, IconButton, type Icon } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { canOpen, extension, fileKind, isMoodleFile, sizeText, type FileKind, type RemoteFile } from "@/lib/moodle/files.ts";
import { openFile, saveFile } from "@/lib/moodle/openFile.ts";
import { IS_APP } from "@/lib/native";
import { useT } from "@/lib/prefs";
import { DEMO } from "@/lib/pulse/demoFlag.ts";
import { troubleText } from "./words";

const ICON: Record<FileKind, Icon> = { pdf: FileText, text: FileText, sheet: FileSpreadsheet, slides: Presentation, image: FileImage, audio: FileAudio, video: FileVideo, archive: FileArchive, other: File };

/** Opening or saving takes a while and can fail: both have to show next to the file. */
export function useOpenFile() {
  const { t } = useT();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const go = useCallback(
    async (what: () => Promise<unknown>) => {
      if (DEMO) return setTrouble(t("Es un archivo de ejemplo: no tiene nada dentro.", "It's a sample file: there is nothing inside."));
      setBusy(true);
      setTrouble(null);
      try {
        await what();
      } catch (e) {
        setTrouble(troubleText(e as Error, t));
      } finally {
        setBusy(false);
      }
    },
    [t],
  );
  // A browser says by itself that it saved something.
  const save = (f: RemoteFile) => go(async () => (await saveFile(f)) && IS_APP && toast(t(`Guardado: ${f.name}`, `Saved: ${f.name}`)));
  return { busy, trouble, open: (f: RemoteFile) => go(() => openFile(f)), save };
}

/** What is said next to a file, and what can be done with it, besides opening it. */
export interface Aside {
  note?: string;
  /** It is going away. */
  gone?: boolean;
  /** Opens a copy that is already here. */
  open?: () => void;
  action?: ReactNode;
}

export function FileList({ files, className, aside }: { files: RemoteFile[]; className?: string; aside?: (f: RemoteFile) => Aside }) {
  if (!files.length) return null;
  return <ul className={cx(ROWS, className)}>{files.map((f) => <Row key={`${f.folder}${f.name}${f.url}`} file={f} {...aside?.(f)} />)}</ul>;
}
export const ROWS = "divide-y divide-line rounded-[18px] border border-line";

export function FileRow({ name, about, busy, trouble, gone, onOpen, children }: { name: string; about: string; busy?: boolean; trouble?: string | null; gone?: boolean; onOpen?: () => void; children?: ReactNode }) {
  const I = busy ? Loader2 : ICON[fileKind(name)];
  return (
    <li className="px-3 py-2">
      <div className="flex items-center gap-1">
        <button type="button" disabled={busy || !onOpen} onClick={onOpen} className={cx("tap group flex min-w-0 flex-1 items-center gap-3 rounded-ctl py-1 text-left", gone && "opacity-55")}>
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-ctl bg-sunken text-soft"><I className={cx("h-[18px] w-[18px]", busy && "animate-spin")} strokeWidth={1.8} /></span>
          <span className="min-w-0">
            <span className={cx("line-clamp-2 text-sm font-semibold leading-snug underline-offset-4 [overflow-wrap:anywhere]", gone ? "line-through" : onOpen && "group-hover:underline")}>{name}</span>
            <span className="block text-[12.5px] text-muted">{about}</span>
          </span>
        </button>
        {children}
      </div>
      {trouble && <p role="alert" className="pb-1 pl-12 text-[13px] text-terracotta-ink">{trouble}</p>}
    </li>
  );
}

function Row({ file: f, note, gone, open: here, action }: { file: RemoteFile } & Aside) {
  const { t } = useT();
  const { busy, trouble, open, save } = useOpenFile();
  const outside = !DEMO && !isMoodleFile(f.url);
  const opens = outside || canOpen(f.name);
  const about = note ?? [f.folder !== "/" && f.folder.replace(/^\/|\/$/g, ""), extension(f.name).toUpperCase(), f.bytes != null && sizeText(f.bytes), outside && t("en otra página", "on another site"), !opens && t("solo se puede guardar", "can only be saved")].filter(Boolean).join(", ");
  return (
    <FileRow name={f.name} about={about} busy={busy} trouble={trouble} gone={gone} onOpen={here ?? (() => (opens ? open(f) : save(f)))}>
      {action ?? (!outside && opens && <IconButton icon={Download} label={t(`Guardar ${f.name}`, `Save ${f.name}`)} disabled={busy} onClick={() => save(f)} />)}
    </FileRow>
  );
}
