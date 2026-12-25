"use client";

// Everything the screens share: tasks, subjects, schedule and grades, already joined.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useToast } from "@/components/ui/toast";
import { askToSignIn } from "@/lib/account/account";
import { NO_SESSION } from "@/lib/account/guard.ts";
import { isOffline } from "@/lib/offline.ts";
import { analyze, type Analysis } from "@/lib/grades/analyze.ts";
import { useFolders, type Folders, type TermJob } from "@/lib/folders/useFolders";
import { repeatedTitles } from "@/lib/folders/plan.ts";
import { grade } from "@/lib/grades/describe.ts";
import type { Change } from "@/lib/grades/history.ts";
import { resolveCourse } from "@/lib/grades/resolve.ts";
import { compareTerms } from "@/lib/grades/term.ts";
import type { Gradebook } from "@/lib/grades/types.ts";
import { askOnPhone, notify, notifyHandIn } from "@/lib/notify";
import { usePrefs } from "@/lib/prefs";
import type { Assignment } from "@/lib/moodle/assignments.ts";
import { HandInError } from "@/lib/moodle/handIn.ts";
import { linker, subjectFor, type ItemLink } from "@/lib/pulse/link.ts";
import type { PulseData } from "@/lib/pulse/storage.ts";
import { useHandIn, type End, type HandIns } from "@/lib/pulse/useHandIn";
import { usePulse, type Pulse } from "@/lib/pulse/usePulse";
import { describeTask, findItem, isSettled, openWork, workOf, type Work } from "@/lib/pulse/work.ts";
import { notice, sayChange } from "@/lib/official/often.ts";
import { heldOn as officialOn, recentChanges } from "@/lib/official/timetable.ts";
import type { ClassChange } from "@/lib/official/types.ts";
import { useOfficial, type Official } from "@/lib/official/useOfficial";
import { DAYS, type ScheduleEntry } from "@/lib/scheduleTypes";
import { place } from "@/lib/board.ts";
import { SUBJECT_SWATCHES, type Priority, type Subject, type Task } from "@/lib/types";
import { useBoardSync } from "@/lib/useBoardSync";
import { useClassReminders } from "@/lib/useClassReminders";
import { useNewHomework } from "@/lib/useNewHomework";
import { hold } from "@/lib/update";
import { useReminders } from "@/lib/useReminders";
import { useSchedule } from "@/lib/useSchedule";
import { useSubjects } from "@/lib/useSubjects";
import { useTasks, type NewTaskOptions } from "@/lib/useTasks";
import { draftFor } from "@/components/tasks/draft";
import type { Halfway } from "./parts";
import { describeStatus, listed } from "./words";

export interface Course {
  id: number;
  book: Gradebook;
  a: Analysis;
  name: string;
  color: string;
  subject: Subject | null;
  term: string | null;
  running: boolean;
  /** Moodle stopped listing it; this is its last copy. */
  gone: boolean;
}
export type CourseWork = Work<Course>;

export type Draft = NewTaskOptions & { title?: string; priority?: Priority };

interface App {
  now: number;
  tasks: ReturnType<typeof useTasks>;
  subjects: ReturnType<typeof useSubjects>;
  schedule: ReturnType<typeof useSchedule>;
  pulse: Pulse;
  courses: Course[];
  course: (id: number | string | null) => Course | null;
  /** The term on now, or the last one there was. */
  term: string | null;
  terms: (string | null)[];
  /** Courses of that term. */
  current: Course[];
  work: CourseWork[];
  about: (task: Task) => CourseWork;
  link: (task: Task) => ItemLink | null;
  /** The subject a piece of work shows: the one chosen on the board, or its course's. */
  subjectOf: (w: CourseWork) => { id: string | null; name: string; color: string } | null;
  /** A class has the color of its subject everywhere. */
  colorOf: (code: string) => string;
  /** The classes held on a date, without those of a course that is already over. */
  classesOn: (date: Date) => ScheduleEntry[];
  /** Whether a class of the schedule still happens on a date. */
  heldOn: (entry: ScheduleEntry, date: Date) => boolean;
  /** The timetable the university publishes, for whoever can read it. */
  official: Official;
  /** What changed lately about a class: its classroom or its hours. */
  movedLately: (entry: ScheduleEntry) => ClassChange[];
  /** The last time anyone brought Moodle's tasks to the board. */
  board: ReturnType<typeof useBoardSync>;
  homework: ReturnType<typeof useNewHomework>;
  reminders: ReturnType<typeof useReminders>;
  complete: (task: Task, done: boolean) => void;
  completeAll: (list: Task[]) => void;
  remove: (task: Task) => void;
  /** The task open in the editor, or the new one being written. */
  editing: Task | null;
  draft: Draft | null;
  edit: (task: Task) => void;
  create: (draft?: Draft) => void;
  closeEditor: () => void;
  /** The number in Moodle of the assignment on screen. */
  viewing: number | null;
  view: (cmid: number | null) => void;
  /** Opens a piece of work: its assignment if it has one, else its task, else a new task for it. */
  show: (w: CourseWork) => void;
  assignmentOf: (w: Pick<CourseWork, "cmid">) => Assignment | null;
  /** Sending assignments to Moodle: the files chosen, what is going up and how it ended. */
  handin: HandIns;
  /** The folder of each assignment on this computer. */
  folders: Folders;
  /** What was left halfway about something that can still be handed in. */
  unfinished: (w: CourseWork) => Halfway | null;
  /** The piece of work an assignment is, on the board or only in Moodle. */
  workFor: (a: Assignment) => CourseWork;
  /** Starts a task for something Moodle lists. */
  toBoard: (w: Parameters<typeof draftFor>[0]) => void;
  move: (task: Task, to: Priority, before?: string | null) => void;
  offline: boolean;
}

const Context = createContext<App | null>(null);
export const useApp = () => useContext(Context)!;

/** Dates decide what is late or closed, so the clock moves on its own. */
function useNow(every = 60_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => document.visibilityState === "visible" && setNow(Date.now());
    const timer = setInterval(tick, every);
    document.addEventListener("visibilitychange", tick);
    return () => (clearInterval(timer), document.removeEventListener("visibilitychange", tick));
  }, [every]);
  return now;
}

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

export function AppProvider({ children }: { children: ReactNode }) {
  const { t, lang } = usePrefs();
  const toast = useToast();
  const now = useNow();
  const [viewing, view] = useState<number | null>(null);

  const onFail = useCallback(
    (message: string) => message === NO_SESSION
      ? toast({ tone: "warn", text: t("Tu sesión terminó: el cambio no se guardó.", "Your session ended: the change wasn't saved."), action: { label: t("Entrar", "Sign in"), run: () => askToSignIn() } })
      : toast({ tone: "warn", text: isOffline(message) ? t("Sin conexión: el cambio no se guardó.", "You're offline: the change wasn't saved.") : `${t("No se guardó el cambio", "The change wasn't saved")}: ${message}` }),
    [toast, t],
  );
  const tasks = useTasks(onFail);
  const subjects = useSubjects(onFail);
  const schedule = useSchedule(onFail);
  const board = useBoardSync();
  const homework = useNewHomework(tasks, t);

  const onNews = useCallback(
    (news: Change[], data: PulseData) => {
      // A verdict that moved says more than the grade that moved it.
      const moved = news.filter((n) => n.kind === "status_changed");
      const graded = news.filter((n) => n.kind === "graded" || n.kind === "regraded");
      // The text and the files of one assignment usually change together.
      const asked = [...new Map(news.filter((n) => n.kind === "asked_changed" || n.kind === "files_changed").map((n) => [n.cmid, n])).values()];
      const names = asked.flatMap((n) => n.itemName ?? []);
      const which = listed(names.length > 3 ? [...names.slice(0, 2), t(`${names.length - 2} más`, `${names.length - 2} more`)] : names, lang);
      const lines = [
        ...moved.map((n) => `${n.courseName}: ${describeStatus(n.to as never, t).toLowerCase()}`),
        ...graded.filter((g) => !moved.some((m) => m.courseId === g.courseId)).map((n) => `${n.itemName}: ${grade(Number(n.to))}`),
        ...(asked.length ? [`${t(asked.length > 1 ? "Cambiaron en Moodle" : "Cambió en Moodle", "Changed on Moodle")}: ${which}`] : []),
      ];
      if (!lines.length) return;
      const title = moved.length ? t("Cambió el estado de una materia", "A course changed status") : graded.length === 1 ? t("Nota nueva", "New grade") : graded.length ? t(`${graded.length} notas nuevas`, `${graded.length} new grades`) : asked.length === 1 ? t("Cambió una tarea", "An assignment changed") : t(`Cambiaron ${asked.length} tareas`, `${asked.length} assignments changed`);
      const first = moved[0] ?? graded[0];
      toast({ text: lines.slice(0, 2).join(" · ") + (lines.length > 2 ? ` · +${lines.length - 2}` : ""), action: { label: t("Ver", "View"), run: () => (first ? (window.location.hash = `#/subjects/${first.courseId}`) : view(asked[0].cmid!)) } });
      notify(title, lines.slice(0, 4).join("\n"), "pulse-news");
      void data;
    },
    [toast, t, lang],
  );
  const pulse = usePulse({ onNews });

  const { data } = pulse;
  const courses = useMemo<Course[]>(() => {
    const gone = new Set(data.gone);
    const books = Object.values(data.books).sort((x, y) => x.courseId - y.courseId);
    const taken = new Map<string | null, Set<string>>();
    // Courses without a subject on the board get a free color, always the same one.
    const spare = (book: Gradebook) => {
      const used = taken.get(book.term) ?? new Set(books.filter((b) => b.term === book.term).flatMap((b) => subjectFor(b, subjects.subjects, schedule.courses)?.color ?? []));
      const start = hash(book.code || book.name);
      const free = SUBJECT_SWATCHES.map((_, i) => SUBJECT_SWATCHES[(start + i) % SUBJECT_SWATCHES.length]).find((c) => !used.has(c)) ?? SUBJECT_SWATCHES[start % SUBJECT_SWATCHES.length];
      taken.set(book.term, used.add(free));
      return free;
    };
    return books
      .map((book) => {
        const a = analyze(resolveCourse(book, data.overrides[book.courseId], data.policy, now));
        const subject = subjectFor(book, subjects.subjects, schedule.courses);
        return {
          id: book.courseId, book, a, subject, term: book.term, gone: gone.has(book.courseId), running: a.course.phase !== "ended" && !a.final,
          name: subject?.name ?? book.name, color: subject?.color ?? spare(book),
        };
      })
      .sort((x, y) => compareTerms(x.term, y.term) || x.name.localeCompare(y.name, lang));
  }, [data.books, data.overrides, data.policy, data.gone, subjects.subjects, schedule.courses, now, lang]);

  const terms = useMemo(() => [...new Set(courses.map((c) => c.term))].sort(compareTerms), [courses]);
  const term = courses.find((c) => c.running)?.term ?? terms[0] ?? null;
  const current = useMemo(() => courses.filter((c) => c.term === term), [courses, term]);
  const byId = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);
  const { assignments } = data;
  const link = useMemo(() => linker(Object.values(data.books), subjects.subjects, schedule.courses, Object.values(assignments)), [data.books, assignments, subjects.subjects, schedule.courses]);
  const work = useMemo(() => openWork(tasks.tasks, link, courses, now, assignments), [tasks.tasks, link, courses, now, assignments]);
  const about = useCallback((task: Task) => describeTask(task, link(task), byId, now, assignments), [link, byId, now, assignments]);
  const assignmentOf = useCallback((w: Pick<CourseWork, "cmid">) => (w.cmid == null ? null : (assignments[w.cmid] ?? null)), [assignments]);
  const workFor = useCallback((a: Assignment) => workOf(a, tasks.tasks, link, byId, now, assignments), [tasks.tasks, link, byId, now, assignments]);
  const pending = useMemo(() => tasks.tasks.filter((task) => !isSettled(about(task))), [tasks.tasks, about]);
  const reminders = useReminders(pending, t);

  const { subjects: named } = subjects;
  const subjectOf = useCallback(
    (w: CourseWork) => {
      const own = named.find((s) => s.id === w.task?.subject_id);
      return own ?? (w.course && { id: w.course.subject?.id ?? null, name: w.course.name, color: w.course.color });
    },
    [named],
  );

  const { record } = schedule;
  const onClassNews = useCallback(
    (news: ClassChange[]) => {
      const said = notice(news, lang, Date.now()) ?? { title: sayChange(news[0], lang).title, body: "" };
      toast({ text: said.title, action: { label: t("Ver", "View"), run: () => (window.location.hash = "#/calendar/classes") } });
      if (notice(news, lang, Date.now())) notify(said.title, said.body, "class-news");
    },
    [toast, t, lang],
  );
  const onEnded = useCallback(() => {
    const text = t("El portal cerró tu sesión", "The portal ended your session");
    toast({ tone: "warn", text, action: { label: t("Entrar", "Sign in"), run: () => (window.location.hash = "#/settings") } });
    notify(text, t("Entra otra vez en Ajustes para seguir vigilando tu horario.", "Sign in again in Settings to keep watching your timetable."), "class-source");
  }, [toast, t]);
  const official = useOfficial({ schedule, books: data.books, ready: pulse.ready && !schedule.loading, onNews: onClassNews, onEnded });
  const lately = useMemo(() => recentChanges(record, now), [record, now]);
  const movedLately = useCallback((e: ScheduleEntry) => lately.filter((c) => c.entry === e.id && (c.kind === "room" || c.kind === "when")), [lately]);

  // A published class goes by the dates of its term (lib/official). Any other one stops with its course,
  // unless it was added after that: then it's for the next one, and counts from the start.
  const heldOn = useCallback(
    (e: ScheduleEntry, date: Date) => {
      if (record && !e.is_custom) return officialOn(record, e.course_code, date);
      const end = Math.max(0, ...courses.filter((c) => c.book.code === e.course_code).map((c) => c.book.endsAt ?? 0));
      return !end || date.getTime() <= end || Date.parse(e.created_at) > end;
    },
    [courses, record],
  );
  const { entriesForDay } = schedule;
  const classesOn = useCallback(
    (date: Date) => entriesForDay(DAYS[(date.getDay() + 6) % 7]).filter((e) => heldOn(e, date)).sort((a, b) => a.start_time.localeCompare(b.start_time)),
    [entriesForDay, heldOn],
  );
  const day = new Date(now).toDateString();
  const todayClasses = useMemo(() => classesOn(new Date(day)), [classesOn, day]);
  useClassReminders(todayClasses, reminders.permission, t);

  const { colorFor } = schedule;
  const colorOf = useCallback(
    (code: string) => {
      const linked = record?.links[code]?.courseId;
      return courses.find((c) => (linked != null ? c.id === linked : c.book.code === code))?.color ?? colorFor(code).border;
    },
    [courses, colorFor, record],
  );

  const { setCompleted, removeTask, restoreTask } = tasks;
  const complete = useCallback(
    (task: Task, done: boolean) => {
      setCompleted(task.id, done);
      if (done) toast({ text: t("Tarea completada", "Task completed"), action: { label: t("Deshacer", "Undo"), run: () => setCompleted(task.id, false) } });
    },
    [setCompleted, toast, t],
  );
  const completeAll = useCallback(
    (list: Task[]) => {
      for (const task of list) setCompleted(task.id, true);
      toast({ text: list.length === 1 ? t("Tarea completada", "Task completed") : t(`${list.length} tareas completadas`, `${list.length} tasks completed`), action: { label: t("Deshacer", "Undo"), run: () => list.forEach((task) => setCompleted(task.id, false)) } });
    },
    [setCompleted, toast, t],
  );
  const remove = useCallback(
    (task: Task) => {
      removeTask(task.id).then((ok) => ok && toast({ text: t("Tarea eliminada", "Task deleted"), action: { label: t("Deshacer", "Undo"), run: () => restoreTask(task) } }));
    },
    [removeTask, restoreTask, toast, t],
  );

  const { applyReorder, tasks: all } = tasks;
  const move = useCallback((task: Task, to: Priority, before: string | null = null) => void applyReorder(place(all, task.id, to, before)), [applyReorder, all]);

  const [editor, setEditor] = useState<{ id: string } | { draft: Draft } | null>(null);
  const editing = editor && "id" in editor ? (all.find((x) => x.id === editor.id) ?? null) : null;
  const draft = editor && "draft" in editor ? editor.draft : null;
  const { acknowledge } = homework;
  const edit = useCallback((task: Task) => (setEditor({ id: task.id }), acknowledge([task.id])), [acknowledge]);
  const create = useCallback((d: Draft = {}) => setEditor({ draft: d }), []);
  const closeEditor = useCallback(() => setEditor(null), []);
  const toBoard = useCallback((w: Parameters<typeof draftFor>[0]) => create(draftFor(w, Object.values(assignments))), [create, assignments]);
  const show = useCallback(
    (w: CourseWork) => {
      if (!assignmentOf(w)) return w.task ? edit(w.task) : toBoard(w);
      if (w.task) acknowledge([w.task.id]);
      view(w.cmid);
    },
    [assignmentOf, edit, toBoard, acknowledge],
  );
  // Handed in, or not. The panel says it too, so this is for whoever isn't looking at it.
  const looking = useRef(viewing);
  looking.current = viewing;
  const onEnd = useCallback(
    (a: Assignment, { error }: End) => {
      const sent = !error && a.submission?.status === "submitted";
      const { task } = workFor(a);
      if (sent && task && !task.completed) setCompleted(task.id, true);
      const seen = document.visibilityState === "visible";
      if ((seen && looking.current === a.cmid) || (error instanceof HandInError && error.kind === "stopped")) return;
      const text = sent ? t("Entregada", "Handed in") : !error ? t("Borrador guardado", "Draft saved") : error instanceof HandInError && error.kind === "unsure" ? t("No se sabe si llegó a Moodle", "It isn't known if it reached Moodle") : t("No se entregó", "Not handed in");
      toast({ tone: error ? "warn" : "plain", text: `${text}: ${a.title}`, action: { label: t("Ver", "View"), run: () => view(a.cmid) } });
      if (!seen) notifyHandIn(text, a.title, `handin-${a.cmid}`);
    },
    [workFor, setCompleted, toast, t],
  );
  const handin = useHandIn(pulse, onEnd);
  const sending = handin.job != null || handin.adding.length > 0;
  useEffect(() => hold(sending), [sending]);

  // Android's question about notifications, with the entry animation over.
  const watched = pulse.connected || !!official.state?.on;
  useEffect(() => {
    if (!watched) return;
    const timer = setTimeout(askOnPhone, 2500);
    return () => clearTimeout(timer);
  }, [watched]);
  const { waiting } = handin;
  const unfinished = useCallback(
    (w: CourseWork): Halfway | null => {
      if (w.over || w.handin === "closed" || w.handin === "paper") return null;
      if (w.cmid != null && waiting[w.cmid]?.length) return "waiting";
      return w.handin === "draft" || w.handin === "reopened" ? w.handin : null;
    },
    [waiting],
  );
  const jobs = useMemo<TermJob[]>(() => {
    const mine = new Map(current.filter((c) => !c.gone).map((c) => [c.id, c]));
    const all = Object.values(assignments).filter((a) => mine.has(a.courseId));
    const repeated = repeatedTitles(all);
    return all.map((a) => {
      const c = mine.get(a.courseId)!;
      const item = findItem(c, (i) => i.item?.cmid === a.cmid);
      return { a, course: c.name, repeated: repeated.has(a.cmid), worth: item?.weight ? item.weight * 100 : null, graded: item?.state === "graded" };
    });
  }, [current, assignments]);
  // The clock makes new objects every minute; only what they say matters.
  const said = JSON.stringify(jobs.map(({ a, ...rest }) => [a.cmid, a.readAt, a.submission?.readAt, rest]));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const steady = useMemo(() => jobs, [said]);
  const folders = useFolders({ ready: pulse.ready, term, jobs: steady, lang });
  const course = useCallback((id: number | string | null) => (id == null ? null : (byId.get(Number(id)) ?? null)), [byId]);

  const value: App = { now, tasks, subjects, schedule, pulse, courses, course, term, terms, current, work, about, link, subjectOf, colorOf, classesOn, heldOn, official, movedLately, board, homework, reminders, complete, completeAll, remove, editing, draft, edit, create, closeEditor, viewing, view, show, assignmentOf, handin, folders, unfinished, workFor, toBoard, move, offline: isOffline(tasks.error) };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/** True once, the first time something is ready: for things that should not replay. */
export function useFirst(ready: boolean) {
  const done = useRef(false);
  useEffect(() => void (ready && (done.current = true)), [ready]);
  return !done.current;
}
