"use client";

// One assignment, complete: what it asks for, what it is worth and what was handed in.

import { useCallback, useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { ArrowUpRight, FileUp, PenLine, Pencil, PlugZap, Plus, RefreshCw, SlidersHorizontal, Users } from "lucide-react";
import { neededText } from "@/components/app/parts";
import { changeText, listed } from "@/components/app/words";
import { useApp, type CourseWork } from "@/components/app/state";
import { useUi } from "@/components/app/ui-state";
import { FolderBox, useLocal, useWork } from "@/components/folders/FolderBox";
import { Button, cx, Dot, IconButton, LinkButton, Pill, Sheet } from "@/components/ui";
import { against, nameOf } from "@/lib/folders/offer.ts";
import { grade, points } from "@/lib/grades/describe.ts";
import { AssignmentGoneError, assignmentState, deadlines, handedLate, isDone, takesChanges, type Assignment, type AssignmentState } from "@/lib/moodle/assignments.ts";
import { rulesText } from "@/lib/moodle/rules.ts";
import { isAuthError } from "@/lib/moodle/run.ts";
import { useT } from "@/lib/prefs";
import { href } from "@/lib/route";
import { ago, dueText, relativeDay } from "@/lib/when.ts";
import { FileList } from "./Files";
import { Ending, MainButton, Orphans, Picker, Preparing, Progress, Review, Travelling, useHanding, type Handing } from "./HandIn";
import { Html } from "./Html";
import { closedText, elsewhereText, STANDS, troubleText } from "./words";

/** Read again when it is opened, or when the student comes back to it, if this old. */
const FRESH = 60_000;

export default function AssignmentPanel() {
  const { viewing, pulse } = useApp();
  const now = viewing == null ? undefined : pulse.data.assignments[viewing];
  // If the teacher takes it away while it is open, its last copy stays on screen.
  const last = useRef(now);
  if (now) last.current = now;
  if (viewing == null || last.current?.cmid !== viewing) return null;
  return <Panel key={viewing} assignment={last.current} />;
}

function useFresh(a: Assignment) {
  const { pulse } = useApp();
  const { refreshAssignment, connected } = pulse;
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<Error | null>(null);
  const read = useRef(0);
  read.current = a.submission?.readAt ?? 0;
  const { cmid } = a;
  const refresh = useCallback(async () => {
    setBusy(true);
    await refreshAssignment(cmid).then(() => setTrouble(null), setTrouble);
    setBusy(false);
  }, [refreshAssignment, cmid]);
  useEffect(() => {
    if (!connected) return;
    const check = () => {
      if (document.visibilityState === "visible" && navigator.onLine && Date.now() - read.current > FRESH) refresh();
    };
    check();
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [connected, refresh]);
  return { busy, trouble, refresh: connected ? refresh : null };
}

function Panel({ assignment: a }: { assignment: Assignment }) {
  const { t, lang } = useT();
  const { now, workFor, view, edit, toBoard, handin, pulse } = useApp();
  const w = workFor(a);
  const state = assignmentState(a, now, w.state === "graded");
  const close = () => view(null);
  const work = useWork(a.cmid);
  const hand = useHanding(a, state, work);
  // What the student did goes first when there is something. The order stays while it is open.
  const [ownFirst] = useState(isDone(state) || state === "draft" || state === "reopened" || hand.add.length > 0 || hand.running != null || hand.end != null);
  const own = useRef<HTMLElement>(null);
  const moves = `${hand.add.length} ${hand.copying.length > 0} ${hand.running?.step.at === "looking"} ${hand.end?.at ?? 0}`;
  const was = useRef(moves);
  useEffect(() => {
    if (was.current !== moves) own.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    was.current = moves;
  }, [moves]);
  const still = !isDone(state) && state !== "closed" && !w.over;
  const local = useLocal(a);
  const changed = pulse.data.changes.find((c) => c.cmid === a.cmid && (c.kind === "asked_changed" || c.kind === "files_changed") && now - c.at < 14 * 86_400_000);
  const asks = (
    <Section title={t("Instrucciones", "Instructions")} aside={changed && <span title={changeText(changed, t, lang).detail ?? undefined}>{t("Cambiaron", "Changed")} {relativeDay(changed.at, lang, now)}</span>}>
      {a.instructions ? <Html html={a.instructions} files={[...a.embedded, ...a.files]} /> : <p className="text-muted">{a.files.length ? t("No hay texto, solo estos archivos.", "There is no text, only these files.") : t("Moodle no muestra instrucciones para esta tarea.", "Moodle shows no instructions for this assignment.")}</p>}
      <FileList files={a.files} aside={local} className="mt-4" />
    </Section>
  );
  const folder = <FolderBox assignment={a} still={still} work={hand.can && (hand.editing || hand.running) ? null : work} />;
  const mine = <Mine ref={own} assignment={a} state={state} hand={hand} course={w.course?.name ?? null} />;
  const main = <MainButton assignment={a} state={state} hand={hand} />;
  const here = hand.can && (hand.editing || state === "draft");
  return (
    <>
      <Sheet
        open
        wide
        onClose={close}
        title={a.title}
        subtitle={w.course && <a href={href("subjects", w.course.id)} onClick={close} className="inline-flex items-center gap-2 underline-offset-4 hover:underline"><Dot color={w.course.color} className="h-2 w-2" />{w.course.name}</a>}
        footer={hand.running ? <Progress job={hand.running} onStop={handin.stop} /> : (w.task || still || a.url) && (
          <>
            {w.task ? <Button kind="ghost" icon={Pencil} onClick={() => edit(w.task!)} className="mr-auto">{t("Editar tarea", "Edit task")}</Button> : still && <Button kind="ghost" icon={Plus} onClick={() => toBoard(w)} className="mr-auto">{t("Al tablero", "To the board")}</Button>}
            {here ? main : a.url && <LinkButton kind={hand.why ? "primary" : "outline"} icon={ArrowUpRight} href={a.url} target="_blank">{hand.why && hand.first ? t("Entregar en Moodle", "Hand in on Moodle") : t("Abrir en Moodle", "Open in Moodle")}</LinkButton>}
          </>
        )}
      >
        <Facts work={w} assignment={a} state={state} onLeave={close} />
        {ownFirst ? <>{mine}{asks}{folder}</> : <>{asks}{folder}{mine}</>}
        {hand.can && <Picker assignment={a} hand={hand} />}
      </Sheet>
      {/* Beside it and not inside: leaving one dialog would also leave the one around it. */}
      {hand.reviewing && <Review assignment={a} state={state} hand={hand} course={w.course?.name ?? null} />}
    </>
  );
}

const Section = ({ title, aside, children, ref }: { title: string; aside?: ReactNode; children: ReactNode; ref?: Ref<HTMLElement> }) => (
  <section ref={ref} className="mt-7 scroll-mt-4">
    <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-3">
      <h3 className="text-base">{title}</h3>
      {aside && <p className="text-[13px] text-peach-ink">{aside}</p>}
    </div>
    {children}
  </section>
);

function Facts({ work: w, assignment: a, state, onLeave }: { work: CourseWork; assignment: Assignment; state: AssignmentState; onLeave: () => void }) {
  const { t, lang } = useT();
  const { now } = useApp();
  const { dueAt, closesAt } = deadlines(a);
  const { tone, icon, name } = STANDS[state];
  const need = neededText(w, t);
  const worth = w.points ?? (w.item?.weight ? w.item.weight * 100 : null);
  const score = w.item?.state === "graded" ? w.item.score : null;
  const still = !isDone(state) && state !== "closed" && state !== "taken";
  return (
    <div className="rounded-[18px] border border-line bg-canvas p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Pill tone={tone} icon={icon}>{t(...name)}</Pill>
        {handedLate(a) && <Pill tone="peach">{t("Llegó tarde", "Came in late")}</Pill>}
        {a.rules.team && <Pill icon={Users}>{t("En grupo", "Group work")}</Pill>}
      </div>
      <dl className="mt-3.5 grid grid-cols-[1.5fr_1fr_1fr] gap-3 text-sm">
        <Fact name={state === "soon" ? t("Abre", "Opens") : t("Entrega", "Due")}><span className={cx("block first-letter:uppercase", still && dueAt != null && dueAt < now && "text-terracotta-ink")}>{state === "soon" ? dueText(a.opensAt!, lang, now) : dueAt ? dueText(dueAt, lang, now) : t("Sin fecha", "No date")}</span></Fact>
        <Fact name={t("Vale", "Worth")}>{worth == null ? "–" : `${points(worth)} pts`}</Fact>
        {still ? <Fact name={t("Necesitas", "You need")}>{need.value}</Fact> : <Fact name={t("Nota", "Grade")}>{score != null ? grade(score) : state === "submitted" || state === "taken" ? t("Pendiente", "Pending") : "–"}</Fact>}
      </dl>
      {still && closesAt != null && closesAt !== dueAt && <p className="mt-2.5 text-[13px] leading-snug text-muted">{t("Moodle la recibe hasta", "Moodle takes it until")}: {dueText(closesAt, lang, now)}.</p>}
      {a.submission?.extendedTo != null && <p className="mt-2.5 text-[13px] leading-snug text-muted">{t("Es la prórroga que te dio el profesor.", "This is the extension your teacher gave you.")}</p>}
      {still && w.points != null && (
        <div className="mt-2.5 flex items-end justify-between gap-3">
          <p className="min-w-0 text-[13px] leading-snug text-muted">{need.hint}</p>
          {!w.course!.a.final && <LinkButton size="sm" kind="sim" icon={SlidersHorizontal} href={href("simulator", w.course!.id, w.item?.id)} onClick={onLeave}>{t("Probar notas", "Try scores")}</LinkButton>}
        </div>
      )}
    </div>
  );
}
const Fact = ({ name, children }: { name: string; children: ReactNode }) => <div className="min-w-0"><dt className="text-[12.5px] text-muted">{name}</dt><dd className="font-semibold leading-snug">{children}</dd></div>;

/** What was handed in, or what Moodle would accept. */
function Mine({ assignment: a, state, hand, course, ref }: { assignment: Assignment; state: AssignmentState; hand: Handing; course: string | null; ref: Ref<HTMLElement> }) {
  const { t, lang } = useT();
  const { now, view, handin } = useApp();
  const { setPanel } = useUi();
  const { busy, trouble, refresh } = useFresh(a);
  const s = a.submission;
  const { closesAt } = deadlines(a);
  const when = s?.changedAt ? dueText(s.changedAt, lang, now) : null;
  const says: Partial<Record<AssignmentState, string>> = {
    unknown: t("Todavía no se ha leído si la entregaste.", "Whether you handed it in hasn't been read yet."),
    paper: t("Se entrega en clase o por otro medio, no aquí.", "It is handed in at class or some other way, not here."),
    taken: t("En Moodle no hay nada entregado. Si lo hiciste en clase, solo falta que pongan la nota.", "Nothing is handed in on Moodle. If you took it in class, only the grade is missing."),
    soon: t("Todavía no se puede entregar.", "It can't be handed in yet."),
    open: t("Todavía no has entregado nada.", "You haven't handed anything in yet."),
    late: t("No la has entregado. Quedará marcada como tardía.", "You haven't handed it in. It will be marked as late."),
    draft: t("Está guardada en Moodle, pero el profesor no la recibe hasta que la envíes.", "It is saved in Moodle, but the teacher doesn't get it until you send it."),
    reopened: t(`El profesor abrió otro intento, el número ${s?.attempt ?? 2}.`, `The teacher opened another attempt, number ${s?.attempt ?? 2}.`),
    closed: closedText(a, t, lang, now),
  };
  const line = says[state] ?? (when ? `${t("Entregada", "Handed in")}: ${when}.` : s?.status === "submitted" ? t("Está entregada.", "It is handed in.") : t("Tiene nota, pero en Moodle no entregaste nada.", "It has a grade, but you handed nothing in on Moodle."));
  const connect = () => (view(null), setPanel("sync"));
  // Nobody hands in again what they don't remember changing.
  const later = hand.can && !hand.editing && !hand.running ? (hand.work ?? []).filter((f) => against(f, a, handin.went[a.cmid]) === "later").map((f) => nameOf(f.path)) : [];
  const rules = hand.editing || (!isDone(state) && state !== "closed" && state !== "paper" && state !== "taken") ? rulesText(a.rules, t, hand.why) : [];
  return (
    <Section ref={ref} title={t("Tu entrega", "Your submission")}>
      {hand.end && !hand.end.error ? null : <p>{line}{isDone(state) && takesChanges(a, now) && <span className="text-muted"> {closesAt ? t(`Puedes cambiarla hasta: ${dueText(closesAt, lang, now)}.`, `You can change it until: ${dueText(closesAt, lang, now)}.`) : t("Moodle todavía deja cambiarla.", "Moodle still lets you change it.")}</span>}</p>}
      {hand.why && <p className="mt-1 text-muted">{elsewhereText(hand.why, t)}</p>}
      <Ending assignment={a} hand={hand} course={course} onConnect={connect} />
      {hand.running ? <Travelling hand={hand} /> : hand.editing ? <Preparing assignment={a} hand={hand} /> : s && <FileList files={s.files} className="mt-3" />}
      {!hand.can && hand.add.length > 0 && <Orphans assignment={a} hand={hand} />}
      {later.length > 0 && <p className="mt-3 text-sm text-peach-ink">{t(`Cambiaste ${listed(later.slice(0, 3), lang)} después de subirlo a Moodle.`, `You changed ${listed(later.slice(0, 3), lang)} after it went up to Moodle.`)}</p>}
      {hand.can && !hand.running && !hand.first && (hand.editing
        ? <Button size="sm" kind="ghost" className="mt-2" onClick={hand.cancel}>{t("Dejarla como está", "Leave it as it is")}</Button>
        : <Button size="sm" kind="outline" icon={state === "taken" ? FileUp : PenLine} className="mt-3" onClick={hand.begin}>{state === "taken" ? t("Entregar algo de todos modos", "Hand something in anyway") : state === "draft" ? t("Cambiar archivos", "Change files") : t("Cambiar entrega", "Change it")}</Button>)}
      {s?.text && <div className="mt-3 rounded-[18px] border border-line p-4 text-sm"><Html html={s.text} files={s.files} /></div>}
      {rules.length > 0 && <ul className="mt-2 list-disc space-y-0.5 pl-5 text-[13px] text-muted marker:text-muted/60">{rules.map((r) => <li key={r}>{r}</li>)}</ul>}
      {s && (s.comment || s.returned.length > 0) && (
        <div className="mt-4 rounded-[18px] bg-blue p-4 text-blue-ink">
          <p className="text-[13px] font-semibold">{t("Comentario del profesor", "Teacher's comment")}{s.gradedAt ? `, ${dueText(s.gradedAt, lang, now, false)}` : ""}</p>
          {s.comment && <Html html={s.comment} files={s.returned} className="mt-1 text-ink" />}
          <FileList files={s.returned} className="mt-3 border-blue-ink/20 bg-surface text-ink" />
        </div>
      )}
      <div className="mt-3 flex min-h-9 items-center gap-1 text-[13px] text-muted">
        <span className="min-w-0">
          {s ? `${t("Leída", "Read")} ${ago(s.readAt, lang, now)}.` : ""}
          {trouble && <span role="alert" className="text-terracotta-ink"> {trouble instanceof AssignmentGoneError ? t("El profesor la quitó o la ocultó: esta es la última copia.", "The teacher removed or hid it: this is the last copy.") : `${troubleText(trouble, t)} ${s ? t("Esta es la última copia.", "This is the last copy.") : ""}`}</span>}
        </span>
        {trouble && isAuthError(trouble) ? <Button size="sm" kind="ghost" icon={PlugZap} onClick={connect}>{t("Conectar", "Connect")}</Button> : refresh && <IconButton icon={RefreshCw} label={t("Leer otra vez", "Read again")} disabled={busy || hand.running != null} onClick={refresh} className={cx("!h-8 !w-8", busy && "[&_svg]:animate-spin")} />}
        {hand.can && (hand.editing || state === "draft" || hand.running) && a.url && <LinkButton size="sm" kind="ghost" icon={ArrowUpRight} href={a.url} target="_blank" className="ml-auto">{t("Abrir en Moodle", "Open in Moodle")}</LinkButton>}
      </div>
    </Section>
  );
}
