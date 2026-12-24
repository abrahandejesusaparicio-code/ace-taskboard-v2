"use client";

// Handing in from the panel: choosing the files, looking at what will change, sending it and
// what Moodle said. Nothing is sent without the button of the review.

import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { CircleCheck, CircleHelp, Copy, FileUp, Paperclip, PenLine, RotateCcw, Send, Trash2, X } from "lucide-react";
import { useApp } from "@/components/app/state";
import { Button, cx, IconButton, Sheet } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { deadlines, takesChanges, type Assignment, type AssignmentState } from "@/lib/moodle/assignments.ts";
import { accepts, extension, pickable, sizeText, type RemoteFile } from "@/lib/moodle/files.ts";
import { elsewhere, HandInError, place, problems, staying, type LocalFile, type Plan, type Problem, type Step } from "@/lib/moodle/handIn.ts";
import { useT } from "@/lib/prefs";
import type { Job } from "@/lib/pulse/useHandIn";
import { dueText } from "@/lib/when.ts";
import { FileList, FileRow, ROWS } from "./Files";
import { Html } from "./Html";
import { endText, problemText, troubleText } from "./words";

/** What the student is preparing for one assignment. */
export function useHanding(a: Assignment, state: AssignmentState) {
  const { now, handin } = useApp();
  const { waiting, adding, job, ends, choose, drop, send, dismiss } = handin;
  const [asked, setAsked] = useState(false);
  const [out, setOut] = useState<ReadonlySet<string>>(new Set());
  /** Files that weren't taken, and why. */
  const [left, setLeft] = useState<(Problem | Error)[]>([]);
  const [reviewing, setReviewing] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const why = takesChanges(a, now) ? elsewhere(a) : null;
  const can = takesChanges(a, now) && !why;
  const add = waiting[a.cmid] ?? [];
  const copying = adding.filter((f) => f.cmid === a.cmid);
  const first = state === "open" || state === "late" || state === "reopened";
  const running = job?.cmid === a.cmid ? job : null;
  const editing = can && !running && (first || asked || add.length > 0);
  const keep = staying(a, add, out);
  const had = a.submission?.files ?? [];
  const wrong = can ? problems(a, { keep, add, send: true, accepted: true }, now) : [];

  // What was taken out is about the files that were there: once they change, it starts over.
  const version = `${a.submission?.changedAt ?? 0} ${had.length}`;
  useEffect(() => (setOut(new Set()), setAsked(false)), [version]);

  const pick = useCallback(async (files: File[]) => files.length && setLeft(await choose(a, files)), [choose, a]);
  return {
    why, can, first, editing, keep, add, copying, had, wrong, left, running, input, pick, reviewing, setReviewing,
    end: ends[a.cmid] ?? null,
    /** Another one is going up. */
    taken: job != null && !running,
    begin: () => setAsked(true),
    cancel: () => (setAsked(false), setOut(new Set()), setLeft([]), void drop(a.cmid)),
    remove: (name: string) => (setLeft([]), void drop(a.cmid, name)),
    toggle: (f: RemoteFile) => (dismiss(a.cmid), setOut((was) => (was.has(place(f)) ? new Set([...was].filter((x) => x !== place(f))) : new Set([...was, place(f)])))),
    out,
    send: (plan: Pick<Plan, "send" | "accepted">) => (setReviewing(false), setLeft([]), void send(a, { keep, add, ...plan })),
  };
}
export type Handing = ReturnType<typeof useHanding>;

/** Choosing the files. While it is on screen, one can be dropped anywhere. */
export function Preparing({ assignment: a, hand: h }: { assignment: Assignment; hand: Handing }) {
  const { t } = useT();
  const { handin } = useApp();
  const { max, types } = a.rules.files!;
  const [over, setOver] = useState(false);
  const { pick } = h;
  useEffect(() => {
    let leaving: ReturnType<typeof setTimeout>;
    const drag = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      setOver(true);
      // Leaving is told for every element on the way, so it is over when nothing moves any more.
      clearTimeout(leaving);
      leaving = setTimeout(() => setOver(false), 180);
    };
    const drop = (e: DragEvent) => {
      if (!e.dataTransfer?.files.length) return;
      e.preventDefault();
      setOver(false);
      pick([...e.dataTransfer.files]);
    };
    document.addEventListener("dragover", drag);
    document.addEventListener("drop", drop);
    return () => (clearTimeout(leaving), document.removeEventListener("dragover", drag), document.removeEventListener("drop", drop));
  }, [pick]);

  const replaced = t("Se cambia por el archivo nuevo", "The new file takes its place");
  const some = h.had.length + h.add.length + h.copying.length > 0;
  const many = h.wrong.find((p) => p.kind === "many" || p.kind === "same");
  const choose = () => h.input.current?.click();
  const zone = cx("mt-3 rounded-[18px] border-2 border-dashed transition-colors", over ? "border-ink bg-sunken" : "border-line");
  const trouble = (h.left.length > 0 || many) && (
    <ul role="alert" className="mt-2 space-y-1 rounded-ctl bg-terracotta px-3.5 py-2.5 text-[13px] leading-snug text-terracotta-ink">
      {h.left.map((p, i) => <li key={i}>{p instanceof Error ? troubleText(p, t) : problemText(p, a.rules, t)}</li>)}
      {many && <li>{problemText(many, a.rules, t)}</li>}
    </ul>
  );
  // On a phone nothing is dragged, and the button to choose is right below.
  if (!some) {
    return (
      <>
        <button type="button" onClick={choose} className={cx(zone, "flex w-full flex-col items-center gap-2.5 px-5 py-6 text-center hover:border-muted/60 max-sm:hidden")}>
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-sunken text-soft"><FileUp className="h-[22px] w-[22px]" strokeWidth={1.8} /></span>
          <span className="text-sm text-soft">{over ? (max === 1 ? t("Suéltalo aquí", "Drop it here") : t("Suéltalos aquí", "Drop them here")) : max === 1 ? t("Arrastra tu archivo a esta ventana", "Drag your file into this window") : t("Arrastra tus archivos a esta ventana", "Drag your files into this window")}</span>
        </button>
        {trouble}
      </>
    );
  }
  return (
    <div className={cx(zone, "p-2")}>
      <FileList
        files={h.had}
        className="mb-2 bg-surface"
        aside={(f) => {
          const taken = h.out.has(place(f));
          const gone = !h.keep.includes(f);
          return {
            gone,
            note: taken ? t("Se quita de Moodle", "Comes off Moodle") : gone ? replaced : t("Ya está en Moodle", "Already on Moodle"),
            action: taken ? <Button size="sm" kind="ghost" icon={RotateCcw} onClick={() => h.toggle(f)}>{t("Dejar", "Keep")}</Button> : gone ? null : <IconButton icon={Trash2} label={t(`Quitar ${f.name}`, `Remove ${f.name}`)} onClick={() => h.toggle(f)} />,
          };
        }}
      />
      {(h.add.length > 0 || h.copying.length > 0) && (
        <ul className={cx(ROWS, "mb-2 bg-surface")}>
          {h.add.filter((f) => !h.copying.some((c) => c.name === f.name)).map((f) => <New key={f.name} file={f} types={types} onOpen={() => handin.open(a.cmid, f)} onRemove={() => h.remove(f.name)} />)}
          {h.copying.map((f) => <FileRow key={f.name} name={f.name} busy about={`${t("Copiando", "Copying")}… ${Math.round(f.part * 100)} %`} />)}
        </ul>
      )}
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 px-3 py-2 text-center">
        <Button size="sm" kind="outline" icon={Paperclip} onClick={choose}>{max === 1 ? t("Cambiar el archivo", "Change the file") : t("Agregar otro", "Add another")}</Button>
        <span className="text-[13px] text-muted max-sm:hidden">{over ? t("Suéltalo aquí", "Drop it here") : t("o arrástralo a esta ventana", "or drag it into this window")}</span>
      </div>
      {trouble}
    </div>
  );
}

/** What is going up, while it does. */
export function Travelling({ hand: h }: { hand: Handing }) {
  const { t } = useT();
  const files = [...h.keep, ...h.add];
  return <ul className={cx(ROWS, "mt-3")}>{files.map((f) => <FileRow key={f.name} name={f.name} about={[extension(f.name).toUpperCase(), f.bytes != null && sizeText(f.bytes), "url" in f && t("se queda", "stays")].filter(Boolean).join(", ")} />)}</ul>;
}

function New({ file: f, types, onOpen, onRemove }: { file: LocalFile; types: string[]; onOpen: () => Promise<void>; onRemove?: () => void }) {
  const { t } = useT();
  const [trouble, setTrouble] = useState<string | null>(null);
  const doubt = accepts(types, f.name) === null;
  return (
    <FileRow
      name={f.name}
      about={[extension(f.name).toUpperCase(), sizeText(f.bytes), t("sin enviar", "not sent"), doubt && t("Moodle dirá si acepta este tipo", "Moodle will say if it takes this kind")].filter(Boolean).join(", ")}
      trouble={trouble}
      onOpen={() => void onOpen().then(() => setTrouble(null), (e) => setTrouble(troubleText(e as Error, t)))}
    >
      {onRemove && <IconButton icon={X} label={t(`Quitar ${f.name}`, `Remove ${f.name}`)} onClick={onRemove} />}
    </FileRow>
  );
}

/** The system's file picker, opened from the zone or from the button below. */
export function Picker({ assignment: a, hand: h }: { assignment: Assignment; hand: Handing }) {
  const { t } = useT();
  const { max, types } = a.rules.files!;
  return <input ref={h.input as RefObject<HTMLInputElement>} type="file" multiple={max > 1} accept={pickable(types)} aria-label={t("Archivos para entregar", "Files to hand in")} className="hidden" onChange={(e) => (h.pick([...(e.target.files ?? [])]), (e.target.value = ""))} />;
}

/** Files left here for something that can't be handed in from here any more. */
export function Orphans({ assignment: a, hand: h }: { assignment: Assignment; hand: Handing }) {
  const { t } = useT();
  const { handin } = useApp();
  return (
    <div className="mt-3">
      <p className="mb-2 text-[13px] text-muted">{t("Estos archivos quedaron en este dispositivo sin enviarse:", "These files stayed on this device and were never sent:")}</p>
      <ul className={ROWS}>{h.add.map((f) => <New key={f.name} file={f} types={[]} onOpen={() => handin.open(a.cmid, f)} onRemove={() => h.remove(f.name)} />)}</ul>
    </div>
  );
}

// ───────────────────────────────────────────────────────────── the last look

export function Review({ assignment: a, state, hand: h }: { assignment: Assignment; state: AssignmentState; hand: Handing }) {
  const { t, lang } = useT();
  const { now } = useApp();
  const [accepted, setAccepted] = useState(false);
  const { dueAt, closesAt } = deadlines(a);
  const { drafts, statement } = a.rules;
  const gone = h.had.filter((f) => !h.keep.includes(f));
  const again = a.submission?.status === "submitted";
  const same = !h.add.length && !gone.length;
  const notes: string[] = [];
  if (state === "late" || (dueAt != null && dueAt < now)) notes.push(t(`Venció ${dueText(dueAt!, lang, now)}: quedará marcada como tardía.`, `It was due ${dueText(dueAt!, lang, now)}: it will be marked as late.`));
  if (a.submission?.graded) notes.push(t("Ya tiene nota. Si la cambias, tu profesor tendría que revisarla otra vez.", "It already has a grade. If you change it, your teacher would have to look at it again."));
  notes.push(drafts ? t("Una vez entregada, ya no podrás cambiarla.", "Once it is handed in, you can't change it any more.") : closesAt ? t(`Podrás cambiarla hasta: ${dueText(closesAt, lang, now)}.`, `You can change it until: ${dueText(closesAt, lang, now)}.`) : t("Podrás cambiarla mientras tu profesor no la cierre.", "You can change it until your teacher closes it."));
  const ready = !statement || accepted;
  return (
    <Sheet
      open
      center
      onClose={() => h.setReviewing(false)}
      title={again ? t("¿Cambiar lo que entregaste?", "Change what you handed in?") : t("¿Entregar esto?", "Hand this in?")}
      subtitle={a.title}
      footer={
        <>
          {/* On a phone the three don't fit, and the cross does the same. */}
          <Button kind="ghost" onClick={() => h.setReviewing(false)} className={cx("mr-auto", drafts && !same && "max-sm:hidden")}>{t("Volver", "Go back")}</Button>
          {drafts && !same && <Button kind="outline" onClick={() => h.send({ send: false, accepted: false })}>{t("Guardar borrador", "Save draft")}</Button>}
          <Button kind="primary" icon={Send} disabled={!ready} title={ready ? undefined : t("Falta aceptar la declaración", "The statement has to be accepted")} onClick={() => h.send({ send: true, accepted })}>{again ? t("Cambiar entrega", "Change it") : t("Entregar", "Hand in")}</Button>
        </>
      }
    >
      <Group title={same ? t("Tu profesor recibe", "Your teacher gets") : t("Se sube ahora", "Goes up now")} files={same ? h.keep : h.add} />
      {!same && <Group title={t("Ya está en Moodle y se queda", "Already on Moodle and stays")} files={h.keep} />}
      <Group title={t("Se quita de Moodle", "Comes off Moodle")} files={gone} gone />
      <ul className="mt-4 space-y-1.5 text-[13px] leading-snug text-soft">{notes.map((n) => <li key={n}>{n}</li>)}</ul>
      {statement != null && (
        <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-[18px] border border-line bg-canvas p-4 text-sm">
          <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--ink))]" />
          <span className="min-w-0">{statement ? <Html html={statement} files={[]} /> : t("Declaro que este trabajo es mío, salvo donde digo lo contrario.", "I declare that this work is my own, except where I say otherwise.")}</span>
        </label>
      )}
    </Sheet>
  );
}

function Group({ title, files, gone }: { title: string; files: { name: string; bytes: number | null; folder?: string }[]; gone?: boolean }) {
  if (!files.length) return null;
  return (
    <section className="mb-4 last-of-type:mb-0">
      <h3 className={cx("text-[13px] font-semibold", gone ? "text-terracotta-ink" : "text-muted")}>{title}</h3>
      <ul className="mt-1 space-y-1">
        {files.map((f) => (
          <li key={`${f.folder ?? ""}${f.name}`} className="flex items-baseline gap-3 text-sm">
            <span className={cx("min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]", gone && "font-medium line-through")}>{f.name}</span>
            {f.bytes != null && <span className="shrink-0 text-[13px] text-muted">{sizeText(f.bytes)}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ───────────────────────────────────────────────────────────── on its way

const DONE: Record<Step["at"], number> = { looking: 0.03, uploading: 0.05, saving: 0.88, sending: 0.93, checking: 0.97 };

export function Progress({ job, onStop }: { job: Job; onStop: () => void }) {
  const { t } = useT();
  const s = job.step;
  const part = s.at === "uploading" ? 0.05 + s.part * 0.8 : DONE[s.at];
  const says: Record<Step["at"], string> = {
    looking: t("Mirando cómo está en Moodle…", "Looking at how it is on Moodle…"),
    uploading: s.at === "uploading" ? `${t("Subiendo", "Uploading")} ${s.name}${s.of > 1 ? ` (${s.nth} ${t("de", "of")} ${s.of})` : ""}` : "",
    saving: t("Guardando en Moodle…", "Saving on Moodle…"),
    sending: t("Enviando a tu profesor…", "Sending it to your teacher…"),
    checking: t("Confirmando con Moodle…", "Confirming with Moodle…"),
  };
  return (
    <div className="w-full">
      <div className="flex min-h-9 items-center gap-3">
        <p aria-live="polite" className="min-w-0 flex-1 truncate text-sm font-semibold">{job.stopping ? t("Deteniendo…", "Stopping…") : says[s.at]}</p>
        {(s.at === "looking" || s.at === "uploading") && <Button size="sm" kind="outline" disabled={job.stopping} onClick={onStop}>{t("Detener", "Stop")}</Button>}
      </div>
      <div role="progressbar" aria-label={t("Entrega", "Submission")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)} className="mt-2 h-1.5 overflow-hidden rounded-full bg-sunken">
        <div className="h-full rounded-full bg-ink transition-[width] duration-300 ease-out" style={{ width: `${part * 100}%` }} />
      </div>
      <p className="mt-1.5 text-[12.5px] text-muted">{t("Deja la app abierta hasta que termine.", "Keep the app open until it ends.")}</p>
    </div>
  );
}

// ───────────────────────────────────────────────────────────── how it ended

const BOX = "mt-3 animate-rise rounded-[18px] p-4";

export function Ending({ assignment: a, hand: h, course, onConnect }: { assignment: Assignment; hand: Handing; course: string | null; onConnect: () => void }) {
  const { t, lang } = useT();
  const { now } = useApp();
  const toast = useToast();
  const { end } = h;
  const s = a.submission;
  if (!end || !s) return null;
  const at = s.changedAt ?? end.at;
  if (end.error) {
    const { error } = end;
    const auth = !(error instanceof HandInError);
    const unsure = error instanceof HandInError && error.kind === "unsure";
    const calm = unsure || (error instanceof HandInError && error.kind === "stopped");
    return (
      <div role="alert" className={cx(BOX, calm ? "bg-sunken" : "bg-terracotta text-terracotta-ink")}>
        <p className="flex items-start gap-2.5 leading-snug">{unsure && <CircleHelp className="mt-0.5 h-5 w-5 shrink-0" />}<span>{endText(error, a.rules, t)}</span></p>
        {auth && <Button size="sm" kind="outline" className="mt-3" onClick={onConnect}>{t("Conectar Moodle", "Connect Moodle")}</Button>}
      </div>
    );
  }
  if (s.status !== "submitted") {
    return <div role="status" className={cx(BOX, "bg-peach text-peach-ink")}><p className="flex items-center gap-2.5 font-semibold"><PenLine className="h-5 w-5 shrink-0" />{t("Borrador guardado en Moodle", "Draft saved on Moodle")}</p><p className="mt-1 text-sm">{t("Tu profesor no lo recibe hasta que la entregues.", "Your teacher doesn't get it until you hand it in.")}</p></div>;
  }
  const receipt = [
    t("Entrega confirmada por Moodle", "Submission confirmed by Moodle"), a.title, course,
    `${t("Entregada", "Handed in")}: ${new Date(at).toLocaleString(lang === "es" ? "es-PA" : "en-US", { dateStyle: "long", timeStyle: "short" })}`,
    ...s.files.map((f) => `- ${f.name}${f.bytes != null ? ` (${sizeText(f.bytes)})` : ""}`), a.url,
  ].filter(Boolean).join("\n");
  return (
    <div role="status" className={cx(BOX, "bg-sage text-sage-ink")}>
      <p className="flex items-center gap-2.5 font-semibold"><CircleCheck className="h-5 w-5 shrink-0" />{t("Moodle confirmó tu entrega", "Moodle confirmed your submission")}</p>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="text-sm first-letter:uppercase">{dueText(at, lang, now)}</p>
        <Button size="sm" kind="ghost" icon={Copy} className="!text-current hover:!bg-black/5" onClick={() => navigator.clipboard.writeText(receipt).then(() => toast(t("Comprobante copiado", "Receipt copied")), () => toast({ tone: "warn", text: t("No se pudo copiar", "It couldn't be copied") }))}>{t("Copiar comprobante", "Copy receipt")}</Button>
      </div>
    </div>
  );
}

/** The button that matters now, for the foot of the panel. */
export function MainButton({ assignment: a, state, hand: h }: { assignment: Assignment; state: AssignmentState; hand: Handing }): ReactNode {
  const { t } = useT();
  if (!h.can || h.running) return null;
  const files = h.add.length > 0;
  const wait = h.taken ? t("Espera a que termine la otra entrega", "Wait until the other one is sent") : undefined;
  if (h.first && !files && !h.had.length) return <Button kind="primary" icon={FileUp} disabled={h.copying.length > 0} onClick={() => h.input.current?.click()}>{a.rules.files!.max === 1 ? t("Elegir archivo", "Choose a file") : t("Elegir archivos", "Choose files")}</Button>;
  if (state !== "draft" && !h.editing) return null;
  return (
    <Button kind="primary" icon={Send} title={wait} disabled={h.taken || h.copying.length > 0 || h.wrong.some((p) => p.kind !== "statement")} onClick={() => h.setReviewing(true)}>
      {a.submission?.status === "submitted" ? t("Entregar cambios", "Hand in the changes") : t("Entregar", "Hand in")}
    </Button>
  );
}
