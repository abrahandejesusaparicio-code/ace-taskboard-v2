"use client";

import { useMemo } from "react";
import { AlertTriangle, ArrowRight, BookOpen, CalendarDays, ChevronRight, CircleHelp, Clock, DoorOpen, FileClock, FlaskConical, FolderPlus, Leaf, LogIn, MessageSquareHeart, PlugZap, RefreshCw, RotateCcw, X, type LucideIcon } from "lucide-react";
import { ClassRow, CourseTile, outcomeLabel, WorkCard } from "@/components/app/parts";
import { TopBar } from "@/components/app/Shell";
import { useApp, type Course } from "@/components/app/state";
import { useUi } from "@/components/app/ui-state";
import { UpdateNotice } from "@/components/app/Update";
import { AskName, useGreeting } from "@/components/app/You";
import { StatusPill } from "@/components/app/words";
import { Count, PointsMeter, Ring, ScaleBar } from "@/components/charts";
import { Button, Card, cx, Empty, IconButton, LinkButton, Stat, TONE, type Tone } from "@/components/ui";
import { askToSignIn, useAccount } from "@/lib/account/account";
import { usePlace } from "@/lib/account/place";
import { outcomeOf, termAverage } from "@/lib/grades/average.ts";
import { grade, headline, STATUS, termLabel } from "@/lib/grades/describe.ts";
import { termWeek } from "@/lib/grades/term.ts";
import type { CourseStatus } from "@/lib/grades/types.ts";
import { takesChanges } from "@/lib/moodle/assignments.ts";
import { useSlide } from "@/lib/motion";
import { MOODLE_ACCESS } from "@/lib/moodle/transport.ts";
import { usePrefs } from "@/lib/prefs";
import { setDemo } from "@/lib/pulse/demoFlag.ts";
import { href } from "@/lib/route";
import { longDate, relativeDay } from "@/lib/when.ts";

/** What needs attention goes first. */
const URGENCY: CourseStatus[] = ["critical", "recoverable", "retake_only", "unrecoverable", "insufficient", "on_track", "secured"];
const byUrgency = (a: Course, b: Course) => URGENCY.indexOf(a.a.status) - URGENCY.indexOf(b.a.status) || (a.a.margin ?? 1e3) - (b.a.margin ?? 1e3);

export default function Overview() {
  const { t, lang, name } = usePrefs();
  const { now, courses, current, term, work, tasks, classesOn } = useApp();
  const { state } = useAccount();
  const title = useGreeting(name, now);

  if (!courses.length) {
    // Without grades (the website, or before connecting) the board and the classes still matter.
    const some = tasks.loading || work.length > 0 || classesOn(new Date(now)).length > 0;
    return (
      <>
        <TopBar title={<Hello text={title} />} sub={longDate(now, lang)} />
        <AskName />
      <InviteTimetable />
        <Knocks />
        <UpdateNotice />
        {(some || state === "ended") && <Attention />}
        {some ? (
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start">
            <section className="min-w-0 space-y-4"><Todo limit={6} running /></section>
            <aside className="min-w-0 space-y-4 xl:pt-11"><TodayClasses /><Start /><SurveysLink /></aside>
          </div>
        ) : <Start alone />}
      </>
    );
  }
  const running = current.some((c) => c.running);
  const week = running ? termWeek(current.map((c) => c.book), now) : null;
  return (
    <>
      <TopBar title={<Hello text={title} />} sub={`${longDate(now, lang)}${week ? t(`, semana\u00a0${week.week}\u00a0de\u00a0${week.of}`, `, week\u00a0${week.week}\u00a0of\u00a0${week.of}`) : ""}`} />
      <AskName />
      <InviteTimetable />
      <Knocks />
      <UpdateNotice />
      <Attention />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start">
        <Card className="min-w-0 !p-0">
          <Summary courses={current} term={term} running={running} />
          <div className="border-t border-line px-5 pb-3 pt-5 sm:px-7">
            <div className="mb-1 flex items-baseline justify-between gap-3">
              <h2 className="text-lg">{t("Materias", "Subjects")}</h2>
              <a href={href("subjects")} className="text-[13px] font-semibold text-soft underline-offset-4 hover:underline">{t("Ver todas", "See all")}</a>
            </div>
            <ul className="cascade divide-y divide-line">{[...current].sort(byUrgency).map((c) => <CourseRow key={c.id} course={c} />)}</ul>
          </div>
        </Card>
        <aside className="min-w-0 space-y-4">
          <Todo limit={3} running={running} />
          <TodayClasses />
          <SurveysLink />
        </aside>
      </div>
    </>
  );
}

/** Said again, with a little jump, when the name changes. */
const Hello = ({ text }: { text: string }) => <span key={text} className="inline-block animate-rise [overflow-wrap:anywhere]">{text}</span>;

/** The most worthwhile open work, on top. */
function Todo({ limit, running }: { limit: number; running: boolean }) {
  const { t } = usePrefs();
  const { work, tasks } = useApp();
  const list = useSlide<HTMLDivElement>();
  return (
    <>
      <div className="flex items-baseline justify-between gap-3 px-1">
        <h2 className="text-lg">{t("Qué hacer primero", "What to do first")}</h2>
        {work.length > limit && <a href={href("tasks")} className="text-[13px] font-semibold text-soft underline-offset-4 hover:underline">{t(`Ver las ${work.length}`, `See all ${work.length}`)}</a>}
      </div>
      {work.length ? (
        <div ref={list} className={cx("cascade grid gap-4", limit > 3 ? "md:grid-cols-2" : "md:max-xl:grid-cols-2")}>{work.slice(0, limit).map((w) => <WorkCard key={w.key} work={w} />)}</div>
      ) : (
        <Card className="!p-2">
          <Empty icon={Leaf} title={tasks.loading ? t("Cargando tareas…", "Loading tasks…") : t("Nada pendiente", "Nothing pending")}>
            {running ? t("Cuando Moodle publique algo nuevo, aparece aquí.", "When Moodle publishes something new, it shows up here.") : t("El cuatrimestre terminó. Los cursos del próximo aparecen solos cuando Moodle los abra.", "The term is over. Next term's courses show up on their own when Moodle opens them.")}
          </Empty>
        </Card>
      )}
    </>
  );
}

function SurveysLink() {
  const { t } = usePrefs();
  const n = useApp().pulse.data.surveys.length;
  if (!n) return null;
  return (
    <a href={href("tasks", "surveys")} className="tap flex items-center gap-4 rounded-card bg-lavender px-5 py-4 text-lavender-ink">
      <MessageSquareHeart className="h-6 w-6 shrink-0" strokeWidth={1.8} />
      <span className="min-w-0 flex-1 font-semibold leading-snug">{n === 1 ? t("1 encuesta de opinión pendiente", "1 pending opinion survey") : t(`${n} encuestas de opinión pendientes`, `${n} pending opinion surveys`)}</span>
      <ArrowRight className="h-4 w-4 shrink-0" />
    </a>
  );
}

function Summary({ courses, term, running }: { courses: Course[]; term: string | null; running: boolean }) {
  const { t, lang } = usePrefs();
  const { now, work, courses: all, terms, pulse } = useApp();
  const { policy } = pulse.data;
  const avg = useMemo(() => termAverage(courses.map((c) => c.a)), [courses]);
  const beads = courses.flatMap((c) => {
    const value = outcomeOf(c.a);
    return value == null ? [] : [{ id: c.id, label: c.name, value, note: c.a.final ? t("nota final", "final grade") : t("final proyectado", "projected final"), color: c.color, href: href("subjects", c.id) }];
  });
  const method = avg.method === "credits" ? t(`Ponderado por créditos, ${avg.included} materias`, `Weighted by credits, ${avg.included} courses`) : t(`Promedio simple de ${avg.included} ${avg.included === 1 ? "materia" : "materias"}`, `Plain average of ${avg.included} ${avg.included === 1 ? "course" : "courses"}`);
  const missing = avg.missing ? t(`; ${avg.missing} sin datos`, `; ${avg.missing} without data`) : "";
  const count = (s: CourseStatus[]) => courses.filter((c) => s.includes(c.a.status)).length;
  const good = count(["secured", "on_track"]);
  const rest = (["critical", "recoverable", "retake_only", "unrecoverable", "insufficient"] as const)
    .map((s) => [s, count([s])] as const)
    .filter(([, n]) => n)
    .map(([s, n]) => `${n} ${s === "insufficient" ? t("sin datos", "without data") : s === "retake_only" ? t("en reválida", "in reválida") : `${STATUS[s][lang].toLowerCase()}${lang === "es" && n > 1 && s !== "unrecoverable" ? "s" : ""}`}`);
  const next = work.filter((w) => w.dueAt && w.dueAt >= now).sort((a, b) => a.dueAt! - b.dueAt!)[0];
  const open = courses.filter((c) => c.a.remaining != null && !c.a.final).map((c) => c.a.remaining! + c.a.awaiting!);
  const best = [...courses].filter((c) => c.a.final).sort((a, b) => b.a.final!.value - a.a.final!.value)[0];
  const previous = terms[terms.indexOf(term) + 1];
  const before = previous === undefined ? null : termAverage(all.filter((c) => c.term === previous).map((c) => c.a)).value;

  return (
    <div className="px-5 pb-5 pt-6 sm:px-7 sm:pt-7">
      <div className="grid items-end gap-x-10 gap-y-5 lg:grid-cols-[auto_minmax(0,1fr)]">
        <div>
          <p className="text-[84px] font-medium leading-[0.86] tracking-[-0.055em] sm:text-[104px]">{avg.value == null ? "–" : <Count value={avg.value} format={(x) => grade(x, 1)} />}</p>
          <p className="mt-3 font-semibold">{avg.projected ? t("Promedio proyectado", "Projected average") : t("Promedio final", "Final average")} · {termLabel(term, lang)}</p>
          <p className="text-[13px] text-muted">{method}{missing}</p>
        </div>
        <ScaleBar value={avg.value} passing={policy.passing} retakeFrom={policy.retakeFrom} beads={beads} label={t("Promedio y materias en la escala de 0 a 100. Cada punto es una materia.", "Average and courses on the 0 to 100 scale. Each dot is a course.")} />
      </div>
      <dl className="mt-6 grid grid-cols-3 gap-x-4 divide-x divide-line border-t border-line pt-4 sm:gap-x-6 [&>*+*]:pl-4 [&>*+*]:sm:pl-6 max-sm:[&_dd+dd]:hidden">
        {running ? (
          <>
            <Stat label={t("En camino o aseguradas", "On track or secured")} value={t(`${good} de ${courses.length}`, `${good} of ${courses.length}`)} note={rest.join(", ") || t("Todas van bien", "All of them are fine")} />
            <Stat label={t("Próxima entrega", "Next due")} value={next ? <span className="first-letter:uppercase inline-block">{relativeDay(next.dueAt!, lang, now)}</span> : t("Ninguna", "None")} note={next?.title} />
            <Stat label={t("Todavía en juego", "Still undecided")} value={open.length ? `${Math.round(open.reduce((s, x) => s + x, 0) / open.length)} %` : "–"} note={t("de la nota del cuatrimestre", "of this term's grade")} />
          </>
        ) : (
          <>
            <Stat label={t("Aprobadas", "Passed")} value={t(`${good} de ${courses.length}`, `${good} of ${courses.length}`)} note={rest.join(", ") || undefined} />
            <Stat label={t("La más alta", "Highest")} value={best ? grade(best.a.final!.value) : "–"} note={best?.name} />
            <Stat label={t("Frente al anterior", "Against the previous one")} value={before != null && avg.value != null ? `${avg.value >= before ? "+" : "−"}${grade(Math.abs(avg.value - before), 1)}` : "–"} note={previous === undefined ? t("No hay cuatrimestre anterior", "There is no previous term") : termLabel(previous, lang)} />
          </>
        )}
      </dl>
    </div>
  );
}

function CourseRow({ course: c }: { course: Course }) {
  const { t, lang } = usePrefs();
  const out = outcomeLabel(c, t);
  return (
    <li>
      <a href={href("subjects", c.id)} className="tap group -mx-3 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 rounded-2xl px-3 py-3.5 sm:py-4 lg:grid-cols-[auto_minmax(0,1fr)_128px_150px_112px_16px]">
        <CourseTile course={c} />
        <span className="min-w-0">
          <span className="block truncate font-semibold max-sm:whitespace-normal max-sm:leading-snug">{c.name}</span>
          <span className="block text-[13px] leading-snug text-muted max-sm:hidden">{headline(c.a, lang)}</span>
          <StatusPill a={c.a} className="mt-1.5 lg:!hidden" />
        </span>
        <span className="max-lg:hidden"><StatusPill a={c.a} /></span>
        <span className="max-lg:hidden"><PointsMeter a={c.a} /></span>
        <span className="flex items-center gap-2.5">
          <Ring score={out.score} passing={c.a.target} retakeFrom={c.a.course.policy.retakeFrom} />
          <span className="min-w-[52px]">
            <span className="block text-lg font-semibold leading-none tabular-nums">{out.value}</span>
            <span className="mt-1 block whitespace-nowrap text-[11.5px] leading-none text-muted">{c.a.final ? t("final", "final") : t("promedio", "average")}</span>
          </span>
        </span>
        <ChevronRight className="h-4 w-4 text-muted transition-transform duration-200 group-hover:translate-x-1 max-lg:hidden" />
      </a>
    </li>
  );
}

/** At most one warning, and only when there is something to do about it. */
function Attention() {
  const { t, lang } = usePrefs();
  const { pulse, current, work, now, handin, view, folders } = useApp();
  const { setPanel } = useUi();
  const { state } = useAccount();

  const pick = (): { tone: Tone; icon: LucideIcon; text: string; detail?: string; action: string; href?: string; run?: () => void } | null => {
    if (state === "ended") return { tone: "terracotta", icon: LogIn, text: t("Tu sesión terminó.", "Your session ended."), detail: t("Ves la última copia del tablero, y lo que cambies no se guarda.", "This is the last copy of the board, and changes aren't saved."), action: t("Entrar", "Sign in"), run: () => askToSignIn() };
    if (pulse.session === "expired" || pulse.session === "off") {
      const ended = pulse.session === "expired";
      return { tone: ended ? "terracotta" : "blue", icon: PlugZap, text: ended ? t("Moodle pide iniciar sesión otra vez.", "Moodle wants you to sign in again.") : t("Este dispositivo está desconectado de Moodle.", "This device is disconnected from Moodle."), detail: t("Lo que ves es de la última lectura.", "What you see is from the last read."), action: t("Reconectar", "Reconnect"), run: () => setPanel("sync") };
    }
    const running = current.filter((c) => c.running).sort(byUrgency);
    const critical = running.find((c) => c.a.status === "critical");
    if (critical) return { tone: "terracotta", icon: AlertTriangle, text: `${critical.name}: ${t("crítica", "critical")}.`, detail: headline(critical.a, lang), action: t("Ver el plan", "See the plan"), href: href("subjects", critical.id) };
    const retake = running.find((c) => c.a.status === "retake_only");
    if (retake) return { tone: "terracotta", icon: RotateCcw, text: `${retake.name}: ${t("solo queda la reválida", "only the reválida is left")}.`, detail: headline(retake.a, lang), action: t("Ver", "See"), href: href("subjects", retake.id) };
    // Something still to hand in says so on its own card; what is already in Moodle has none.
    const changed = Object.values(pulse.data.assignments).find((a) => handin.waiting[a.cmid]?.length && handin.job?.cmid !== a.cmid && a.submission?.status === "submitted" && takesChanges(a, now));
    if (changed) return { tone: "peach", icon: FileClock, text: t("Preparaste un cambio a una entrega y no lo enviaste.", "You prepared a change to a submission and didn't send it."), detail: changed.title, action: t("Ver", "See"), run: () => view(changed.cmid) };
    const late = work.filter((w) => w.dueAt && w.dueAt < now);
    if (late.length) return { tone: "peach", icon: Clock, text: late.length === 1 ? t("Tienes 1 tarea vencida.", "You have 1 overdue task.") : t(`Tienes ${late.length} tareas vencidas.`, `You have ${late.length} overdue tasks.`), detail: late[0].title, action: t("Ver tareas", "See tasks"), href: href("tasks") };
    const blind = running.find((c) => c.a.issues.some((i) => i.blocking && i.code !== "empty"));
    if (blind) return { tone: "blue", icon: CircleHelp, text: t(`Falta el plan de ${blind.name}.`, `${blind.name} is missing its plan.`), detail: headline(blind.a, lang), action: t("Completar", "Complete it"), href: href("subjects", blind.id) };
    // Whoever had folders the term before will want them in this one.
    if (running.length && folders.look?.before && !folders.look.root) return { tone: "blue", icon: FolderPlus, text: t("Este cuatrimestre todavía no tiene carpeta.", "This term has no folder yet."), detail: t("Elígela y las tareas se preparan solas.", "Choose it and the assignments get ready on their own."), action: t("Elegir", "Choose"), run: () => void folders.choose() };
    return null;
  };
  const a = pick();
  if (!a) return null;
  return (
    <div className={cx("mb-5 flex animate-rise flex-wrap items-center gap-x-4 gap-y-2 rounded-card px-5 py-3.5", TONE[a.tone])}>
      <a.icon className="h-5 w-5 shrink-0" />
      <p className="min-w-0 flex-1 basis-60 text-sm leading-snug"><b className="font-semibold">{a.text}</b> {a.detail}</p>
      {a.href ? <LinkButton size="sm" kind="primary" href={a.href}>{a.action}</LinkButton> : <Button size="sm" kind="primary" onClick={a.run}>{a.action}</Button>}
    </div>
  );
}

function TodayClasses() {
  const { t } = usePrefs();
  const { now, classesOn } = useApp();
  const day = new Date(now);
  const classes = classesOn(day);
  if (!classes.length) return null;
  return (
    <Card>
      <div className="mb-2 flex items-baseline justify-between"><h2 className="text-base">{t("Clases de hoy", "Today's classes")}</h2><a href={href("calendar")} className="text-[13px] font-semibold text-soft underline-offset-4 hover:underline">{t("Calendario", "Calendar")}</a></div>
      <ul className="-mx-2.5 space-y-1">{classes.map((e) => <ClassRow key={e.id} entry={e} day={day} />)}</ul>
    </Card>
  );
}

/** For the board's owner, while someone waits at the door. */
function Knocks() {
  const { t } = usePrefs();
  const place = usePlace();
  if (useAccount().state !== "in" || !place?.owner || !place.waiting) return null;
  return (
    <Card className="mb-5 flex animate-rise flex-wrap items-center gap-x-4 gap-y-3">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-peach text-peach-ink"><DoorOpen className="h-5 w-5" strokeWidth={1.8} /></span>
      <div className="min-w-0 flex-1 basis-48">
        <h2 className="text-base leading-snug">{place.waiting === 1 ? t("Alguien quiere entrar", "Someone wants to come in") : t(`${place.waiting} personas quieren entrar`, `${place.waiting} people want to come in`)}</h2>
        <p className="text-[13px] leading-snug text-muted">{t("Esperan a que apruebes su cuenta.", "They're waiting for you to approve their account.")}</p>
      </div>
      <LinkButton size="sm" kind="primary" href={href("settings", "people")}>{t("Ver quién es", "See who it is")}</LinkButton>
    </Card>
  );
}

/** Whoever came in before the timetable could come in on its own would never know. Until it's connected, or they say no. */
function InviteTimetable() {
  const { t, name, noTimetable, set } = usePrefs();
  const { source, state } = useApp().official;
  // One question at a time: what to call them goes first (AskName).
  if (noTimetable || name == null || !source || !state || state.on || state.ended) return null;
  return (
    <Card className="mb-5 flex animate-rise flex-wrap items-center gap-x-4 gap-y-3">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-blue text-blue-ink"><CalendarDays className="h-5 w-5" strokeWidth={1.8} /></span>
      <div className="min-w-0 flex-1 basis-48">
        <h2 className="text-base leading-snug">{t("Tu horario puede llegar solo", "Your timetable can come in on its own")}</h2>
        <p className="text-[13px] leading-snug text-muted">{t("Conecta el portal del estudiante y te aviso si cambia un salón, un día o una hora.", "Connect the student portal and I'll tell you if a room, a day or a time changes.")}</p>
      </div>
      <div className="flex items-center gap-2">
        <LinkButton size="sm" kind="primary" icon={PlugZap} href={href("settings", "connections")}>{t("Conectar el portal", "Connect the portal")}</LinkButton>
        <IconButton icon={X} label={t("Ahora no", "Not now")} onClick={() => set({ noTimetable: true })} />
      </div>
    </Card>
  );
}

/** No grades yet: two ways to begin. */
function Start({ alone }: { alone?: boolean }) {
  const { t } = usePrefs();
  const { pulse } = useApp();
  const { setPanel } = useUi();
  const busy = pulse.syncing;
  return (
    <Card className={cx("!p-0", alone && "mx-auto mt-4 max-w-2xl")}>
      <Empty
        icon={BookOpen}
        title={MOODLE_ACCESS === "none" ? t("Tus notas están en la app", "Your grades are in the app") : busy ? t("Leyendo tus cursos", "Reading your courses") : t("Trae tus cursos de Moodle", "Bring in your Moodle courses")}
        action={
          <>
            {MOODLE_ACCESS !== "none" && (pulse.connected ? <Button kind="primary" icon={RefreshCw} busy={busy} onClick={() => pulse.sync()}>{pulse.progress ? t(`Leyendo ${pulse.progress.done} de ${pulse.progress.total}`, `Reading ${pulse.progress.done} of ${pulse.progress.total}`) : t("Leer mis cursos", "Read my courses")}</Button> : <Button kind="primary" icon={PlugZap} onClick={() => setPanel("sync")}>{t("Conectar Moodle", "Connect Moodle")}</Button>)}
            {!busy && <Button icon={FlaskConical} onClick={() => setDemo(true)}>{t("Ver un ejemplo", "See a sample")}</Button>}
          </>
        }
      >
        {MOODLE_ACCESS === "none"
          ? t("Esta página solo tiene el tablero de tareas. Las notas son privadas y se quedan en tu dispositivo.", "This page only has the task board. Grades are private and stay on your device.")
          : t("Con tus notas calculo cuánto llevas, cuánto falta y qué necesitas para pasar. Todo se queda en este dispositivo.", "With your grades I work out what you have, what is left and what you need to pass. It all stays on this device.")}
      </Empty>
    </Card>
  );
}
