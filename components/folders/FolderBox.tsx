"use client";

// An assignment's folder inside its panel: how far it is, and what the student has in it.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CircleAlert, CircleCheck, CircleDashed, FolderOpen, FolderPlus, Loader2, RotateCcw, type LucideIcon } from "lucide-react";
import { useApp } from "@/components/app/state";
import { FileRow, ROWS, type Aside } from "@/components/assignment/Files";
import { troubleText } from "@/components/assignment/words";
import { Button, cx } from "@/components/ui";
import { against, nameOf, type Against } from "@/lib/folders/offer.ts";
import { isWanted } from "@/lib/folders/plan.ts";
import type { Folder, FolderFile, Work } from "@/lib/folders/types.ts";
import type { Assignment } from "@/lib/moodle/assignments.ts";
import { extension, sizeText, type RemoteFile } from "@/lib/moodle/files.ts";
import { useT } from "@/lib/prefs";
import { ago } from "@/lib/when.ts";
import { fileTrouble, stepText, useShow } from "./words";

/** The student's files, looked at while they are on screen. null while it isn't known what there is. */
export function useWork(cmid: number): Work[] | null {
  const { folders } = useApp();
  const { read, of } = folders;
  const here = !!folders.look?.ready && !!of(cmid)?.here;
  const [work, setWork] = useState<Work[] | null>(null);
  const said = useRef("");
  useEffect(() => {
    if (!here) return setWork(null);
    let on = true;
    const look = () =>
      document.visibilityState === "visible" &&
      void read(cmid).then(
        (f) => {
          const now = f.here ? (f.work ?? []) : null;
          const text = JSON.stringify(now);
          if (on && text !== said.current) setWork(((said.current = text), now));
        },
        () => {},
      );
    said.current = "";
    look();
    const timer = setInterval(look, 3000);
    window.addEventListener("focus", look);
    return () => {
      on = false;
      clearInterval(timer);
      window.removeEventListener("focus", look);
    };
  }, [cmid, here, read]);
  return work;
}

/** Where it is, when it isn't in "My Work". */
const roomOf = (path: string) => {
  const room = path.slice(0, Math.max(0, path.lastIndexOf("/")));
  return room === "My Work" ? null : room.replace(/^My Work\//, "") || null;
};

const AGAINST: Record<Against, [string, string]> = {
  same: ["ya está en Moodle", "already on Moodle"],
  later: ["cambió después de subirlo a Moodle", "changed after it went up to Moodle"],
  other: ["distinto del que está en Moodle", "not the same as the one on Moodle"],
};

export function WorkRow({ assignment: a, file: f, note, children }: { assignment: Assignment; file: Work; note?: string; children?: ReactNode }) {
  const { t, lang } = useT();
  const { now, handin } = useApp();
  const show = useShow();
  const name = nameOf(f.path);
  const how = against(f, a, handin.went[a.cmid]);
  const about = [extension(name).toUpperCase(), sizeText(f.bytes), ago(f.at, lang, Math.max(now, f.at)), f.edited ? t("lo cambiaste tú", "changed by you") : roomOf(f.path) && t(`en ${roomOf(f.path)}`, `in ${roomOf(f.path)}`), how && t(...AGAINST[how]), note].filter(Boolean).join(", ");
  return <FileRow name={name} about={about} onOpen={() => show(a.cmid, f.path)}>{children}</FileRow>;
}

/** What a teacher's file has in the folder: opening it opens that copy. */
export function useLocal(a: Assignment): (f: RemoteFile) => Aside {
  const { t } = useT();
  const { folders } = useApp();
  const show = useShow();
  const folder = folders.look?.ready ? folders.of(a.cmid) : null;
  return (f) => {
    const mine = folder?.here ? folder.files.find((x) => x.url === f.url && x.path && x.step !== "removed") : null;
    if (!mine) return {};
    const pdf = mine.step === "ready" ? mine.pdf : null;
    return {
      note: [extension(f.name).toUpperCase(), f.bytes != null && sizeText(f.bytes), pdf ? t("se abre en PDF", "opens as a PDF") : null].filter(Boolean).join(", "),
      open: () => show(a.cmid, pdf ?? mine.path),
      action: pdf ? <Button size="sm" kind="ghost" title={t(`Abrir ${f.name}`, `Open ${f.name}`)} onClick={() => show(a.cmid, mine.path)}>{t("Original", "Original")}</Button> : <></>,
    };
  };
}

const BOX = "rounded-[18px] border border-line p-4";

/** `work`: the student's files, when they aren't already offered to hand in. */
export function FolderBox({ assignment: a, still, work }: { assignment: Assignment; still: boolean; work: Work[] | null }) {
  const { t } = useT();
  const { folders, current, now } = useApp();
  const show = useShow();
  const { look, step, options } = folders;
  const [asking, setAsking] = useState(false);
  if (!folders.on || !look || !current.some((c) => c.id === a.courseId && !c.gone)) return null;
  const make = (extra?: Parameters<typeof folders.make>[1]) => {
    setAsking(true);
    void folders.make(a.cmid, extra).finally(() => setAsking(false));
  };
  const title = <h3 className="mb-2.5 text-base">{t("Carpeta", "Folder")}</h3>;
  const wrap = (children: ReactNode) => <section className="mt-7">{title}{children}</section>;

  if (!look.root) {
    if (!still) return null;
    return wrap(
      <div className={cx(BOX, "flex flex-wrap items-center gap-x-4 gap-y-3")}>
        <p className="min-w-0 flex-1 basis-60 text-sm leading-snug text-soft">{t("Cada tarea puede tener su carpeta en esta computadora, con las instrucciones y los archivos en PDF.", "Each assignment can have its folder on this computer, with the instructions and the files as PDFs.")}</p>
        <Button size="sm" kind="outline" icon={FolderPlus} onClick={() => folders.choose()}>{t("Elegir carpeta", "Choose a folder")}</Button>
      </div>,
    );
  }
  if (!look.ready) {
    return wrap(
      <div className={cx(BOX, "flex flex-wrap items-center gap-x-4 gap-y-3")}>
        <p className="min-w-0 flex-1 basis-60 text-sm leading-snug text-soft">{t(`${look.root} no está ahora. ¿Falta conectar un disco?`, `${look.root} isn't there right now. Is a disk not plugged in?`)}</p>
        <Button size="sm" kind="outline" onClick={() => folders.choose()}>{t("Elegir otra", "Choose another")}</Button>
      </div>,
    );
  }
  const folder = folders.of(a.cmid);
  const wrong = folders.wrong[a.cmid];
  if (!folder || (!folder.here && !folder.path && !folder.choices.length)) {
    const coming = asking || (!options.paused && !wrong && !folders.error && isWanted(a, options, false, now, !still));
    if (coming) return wrap(<p className={cx(BOX, "flex items-center gap-2.5 text-sm text-soft")}><Loader2 className="h-4 w-4 shrink-0 animate-spin" />{t("Se está preparando…", "Getting it ready…")}</p>);
    return wrap(
      <>
        <Button size="sm" kind="outline" icon={FolderPlus} onClick={() => make({})}>{t("Preparar una carpeta para esta tarea", "Prepare a folder for this assignment")}</Button>
        {(wrong ?? folders.error) && <p role="alert" className="mt-2 text-[13px] text-terracotta-ink">{troubleText((wrong ?? folders.error)!, t)}</p>}
      </>,
    );
  }
  if (folder.choices.length) {
    return wrap(
      <div className={BOX}>
        <p className="text-sm leading-snug">{folder.choices.length === 1 ? t("Ya tienes una carpeta que podría ser de esta tarea. ¿Es esta?", "You already have a folder that could be this assignment's. Is it this one?") : t("Ya tienes carpetas que podrían ser de esta tarea. ¿Cuál es?", "You already have folders that could be this assignment's. Which one is it?")}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {folder.choices.map((name) => <Button key={name} size="sm" kind="outline" icon={FolderOpen} disabled={asking} onClick={() => make({ choice: name })}>{name}</Button>)}
          <Button size="sm" kind="ghost" icon={FolderPlus} disabled={asking} onClick={() => make({ choice: "" })}>{t("No, crea una nueva", "No, make a new one")}</Button>
        </div>
      </div>,
    );
  }
  if (!folder.here) {
    return wrap(
      <div className={cx(BOX, "flex flex-wrap items-center gap-x-4 gap-y-3")}>
        <p className="min-w-0 flex-1 basis-60 text-sm leading-snug text-soft">{t(`«${folder.path}» ya no está. Si la moviste, ponla otra vez dentro de la carpeta del cuatrimestre y se reconoce sola.`, `“${folder.path}” isn't there any more. If you moved it, put it back anywhere inside the term's folder and it will be recognised.`)}</p>
        <Button size="sm" kind="outline" icon={FolderPlus} busy={asking} onClick={() => make({ again: true })}>{t("Crearla otra vez", "Make it again")}</Button>
      </div>,
    );
  }
  return wrap(
    <div className="rounded-[18px] border border-line">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
        <div className="min-w-0 flex-1 basis-60">
          <p className="text-sm font-semibold leading-snug [overflow-wrap:anywhere]">{folder.path.replaceAll("/", " / ")}</p>
          <Ready folder={folder} busy={step?.cmid === a.cmid ? step : null} converter={look.converter != null} />
          {options.paused && <p className="mt-1.5 text-[13px] text-muted">{t("En pausa: lo nuevo de Moodle no llega aquí.", "Paused: what's new on Moodle doesn't arrive here.")}</p>}
        </div>
        <Button size="sm" kind="outline" icon={FolderOpen} onClick={() => show(a.cmid)}>{t("Abrir carpeta", "Open the folder")}</Button>
      </div>
      <Trouble folder={folder} wrong={wrong} asking={asking} onAgain={() => make({ again: true })} />
      {!!work?.length && (
        <div className="border-t border-line p-2">
          <p className="px-2 pb-1 pt-1.5 text-[13px] font-semibold text-muted">{t("Tu trabajo", "Your work")}</p>
          <ul>{work.slice(0, 6).map((f) => <WorkRow key={f.path} assignment={a} file={f} />)}</ul>
          {work.length > 6 && <p className="px-2 pb-1.5 text-[13px] text-muted">{t(`y ${work.length - 6} más en la carpeta`, `and ${work.length - 6} more in the folder`)}</p>}
        </div>
      )}
    </div>,
  );
}

/** What is there for sure, and what is on its way. */
function Ready({ folder, busy, converter }: { folder: Folder; busy: { doing: "fetch" | "convert"; file: string; cmid: number; title: string } | null; converter: boolean }) {
  const { t } = useT();
  const got = (f: FolderFile) => f.path && f.step !== "fetch";
  const here = folder.files.filter((f) => !f.gone && f.step !== "removed");
  // The pictures are part of the text.
  const [files, pictures] = [here.filter((f) => !f.picture), here.filter((f) => f.picture)];
  const [all, some] = [files.length, files.filter(got).length];
  const office = files.filter((f) => f.step === "convert" || f.pdf);
  const pdf = office.filter((f) => f.step === "ready").length;
  const Item = ({ done, doing, children }: { done: boolean; doing?: boolean; children: ReactNode }) => {
    const I: LucideIcon = done ? CircleCheck : doing ? Loader2 : CircleDashed;
    return <li className="inline-flex items-center gap-1.5"><I className={cx("h-3.5 w-3.5 shrink-0", done ? "text-earned" : "text-muted", doing && !done && "animate-spin")} strokeWidth={2.2} />{children}</li>;
  };
  return (
    <>
      <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-soft">
        {folder.text?.here && <Item done={pictures.every(got)}>{t("Instrucciones", "Instructions")}</Item>}
        {all > 0 && <Item done={some === all} doing={busy?.doing === "fetch"}>{some === all ? (all === 1 ? t("1 archivo", "1 file") : t(`${all} archivos`, `${all} files`)) : t(`${some} de ${all} archivos`, `${some} of ${all} files`)}</Item>}
        {office.length > 0 && <Item done={pdf === office.length} doing={busy?.doing === "convert"}>{pdf === office.length ? t(`${pdf} en PDF`, `${pdf} as PDF`) : converter ? t(`${pdf} de ${office.length} en PDF`, `${pdf} of ${office.length} as PDF`) : t("sin PDF: falta LibreOffice", "no PDF: LibreOffice is missing")}</Item>}
      </ul>
      {busy && <p aria-live="polite" className="mt-1.5 truncate text-[13px] text-muted">{stepText(busy, t)}</p>}
    </>
  );
}

function Trouble({ folder, wrong, asking, onAgain }: { folder: Folder; wrong?: Error; asking: boolean; onAgain: () => void }) {
  const { t } = useT();
  const files = folder.files.filter((f) => !f.gone);
  const bad = files.filter((f) => f.error);
  const taken = files.filter((f) => f.step === "removed").length + (folder.text && !folder.text.here ? 1 : 0);
  if (!wrong && !bad.length && !taken) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 border-t border-line px-4 py-3">
      <ul className="min-w-0 flex-1 basis-60 space-y-1 text-[13px] leading-snug">
        {wrong && <li role="alert" className="text-terracotta-ink">{troubleText(wrong, t)}</li>}
        {bad.map((f) => <li key={f.url} role="alert" className="flex items-start gap-1.5 text-terracotta-ink"><CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span className="min-w-0 [overflow-wrap:anywhere]">{fileTrouble(f, t)}{f.step === "convert" && ` ${t("El original está en la carpeta.", "The original is in the folder.")}`}</span></li>)}
        {taken > 0 && <li className="text-muted">{taken === 1 ? t("Quitaste un archivo de la carpeta.", "You took a file out of the folder.") : t(`Quitaste ${taken} archivos de la carpeta.`, `You took ${taken} files out of the folder.`)}</li>}
      </ul>
      <Button size="sm" kind="ghost" icon={RotateCcw} busy={asking} onClick={onAgain}>{bad.length || wrong ? t("Intentar otra vez", "Try again") : t("Traer otra vez", "Bring them back")}</Button>
    </div>
  );
}
