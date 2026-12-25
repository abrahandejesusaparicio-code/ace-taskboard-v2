"use client";

// What the board is for, in four short scenes drawn with its own pieces. They play once and the last
// one stays; the bars go back to any of them. Everything in them is made up. Each drawing is written
// as it ends, and the CSS says where it comes from: without motion it is simply a picture.

import { useEffect, useState, type ReactNode } from "react";
import { CalendarDays, Check, CheckCheck, CircleCheck, FileText, GraduationCap, Send, Upload } from "lucide-react";
import { initials } from "@/components/app/parts";
import { Count } from "@/components/charts";
import { cx } from "@/components/ui";
import { points } from "@/lib/grades/describe.ts";
import { LOGO } from "@/lib/logo";
import { useT } from "@/lib/prefs";
import p from "./Login.module.css";
import s from "./Intro.module.css";

const Tile = ({ name, color }: { name: string; color: string }) => (
  <span className={s.tile}><i style={{ background: color }} /><b>{initials(name)}</b></span>
);

/** From the two sources to the board's mark, in the units of the drawing. */
const WIRES = ["M9.4 1.35C13 1.35 12.8 3.05 16.4 3.05", "M9.4 4.75C13 4.75 12.8 3.05 16.4 3.05"];

function Sources() {
  const { t } = useT();
  return (
    <div className={s.sources}>
      <svg viewBox="0 0 21 6.1" fill="none" className={s.wires}>
        {WIRES.map((d) => <path key={d} d={d} pathLength={1} className={s.wire} />)}
        {[0, 0, 1].map((from, i) => <path key={i} d={WIRES[from]} pathLength={1} className={s.pulse} style={{ "--at": `${1150 + i * 750}ms` } as object} />)}
      </svg>
      <span className={cx(s.paper, s.source)}><i className="bg-peach text-peach-ink"><GraduationCap strokeWidth={1.9} /></i>Moodle</span>
      <span className={cx(s.paper, s.source)}><i className="bg-blue text-blue-ink"><CalendarDays strokeWidth={1.9} /></i>{t("Horario", "Timetable")}</span>
      <span className={s.mark}><svg viewBox="0 0 512 512"><path d={LOGO} fill="#153626" /></svg></span>
      <ul className={s.arrivals}>
        <li className={s.paper}><Tile name={t("Cálculo II", "Calculus II")} color="#8fb59b" /><p><b>{t("Cálculo II", "Calculus II")}</b><span>{t("3 tareas nuevas", "3 new tasks")}</span></p></li>
        <li className={s.paper}><Tile name={t("Física II", "Physics II")} color="#9db8d9" /><p><b>{t("Física II", "Physics II")}</b><span>{t("Llegó una nota: 88", "A grade came in: 88")}</span></p></li>
        <li className={s.paper}><Tile name={t("Cálculo II", "Calculus II")} color="#8fb59b" /><p><b>{t("Lunes, 8:00 a 9:40", "Monday, 8:00 to 9:40")}</b><span>{t("Cálculo II, aula B-204", "Calculus II, room B-204")}</span></p></li>
      </ul>
    </div>
  );
}

function Grades() {
  const { t } = useT();
  const [earned, setEarned] = useState(() => (matchMedia("(prefers-reduced-motion: reduce)").matches ? 46.5 : 0));
  useEffect(() => {
    const timer = setTimeout(() => setEarned(46.5), 650);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className={s.grades}>
      <div className={cx(s.paper, s.course)}>
        <div className={s.head}>
          <Tile name={t("Cálculo II", "Calculus II")} color="#8fb59b" />
          <p><b>{t("Cálculo II", "Calculus II")}</b><span>{t("Semana 9 de 15", "Week 9 of 15")}</span></p>
          <em className="bg-sage text-sage-ink">{t("En camino", "On track")}</em>
        </div>
        <p className={s.points}><b><Count value={earned} format={points} /></b> {t("de 100 puntos", "of 100 points")}</p>
        <div className={s.meter}>
          <div>
            <i className="bg-earned" style={{ flexGrow: 46.5 }} />
            <i className="stripes bg-awaiting/15" style={{ flexGrow: 10, "--stripe": "var(--awaiting)" } as object} />
            <i className="stripes bg-earned/15" style={{ flexGrow: 36 }} />
            <i className="bg-sunken" style={{ flexGrow: 7.5 }} />
          </div>
          <span style={{ left: "71%" }}><b>71</b></span>
        </div>
      </div>
      <div className={cx(s.paper, s.need)}>
        <span className="bg-sage text-sage-ink"><Check strokeWidth={3} /></span>
        <p>{t("Necesitas", "You need")} <b>53.3</b> {t("de promedio en lo que falta para llegar a 71.", "on average in what's left to reach 71.")}</p>
      </div>
    </div>
  );
}

function HandIn() {
  const { t } = useT();
  return (
    <div className={s.handin}>
      <div className={cx(s.paper, s.task)}>
        <div className={s.head}>
          <Tile name={t("Física II", "Physics II")} color="#9db8d9" />
          <p><b>{t("Informe de laboratorio 3", "Lab report 3")}</b><span>{t("Física II, vence hoy", "Physics II, due today")}</span></p>
        </div>
        <div className={s.zone}>
          <span className={s.empty}><Upload strokeWidth={1.8} />{t("Suelta aquí tu archivo", "Drop your file here")}</span>
          <div className={s.file}>
            <span className="bg-blue text-blue-ink"><FileText strokeWidth={1.8} /></span>
            <p><b>{t("Informe 3.pdf", "Report 3.pdf")}</b><i><i /></i></p>
          </div>
        </div>
        <div className={s.end}>
          <span className={cx(s.button, "bg-ink text-canvas")}><Send strokeWidth={2} />{t("Entregar", "Hand in")}</span>
          <span className={cx(s.done, "bg-sage text-sage-ink")}><CircleCheck strokeWidth={2.2} />{t("Moodle confirmó tu entrega", "Moodle confirmed your submission")}</span>
        </div>
      </div>
    </div>
  );
}

function Rows({ mine }: { mine?: boolean }) {
  const { t } = useT();
  return (
    <ul>
      <li className={s.ticked}><i><Check strokeWidth={4} /></i><span>{t("Guía 5", "Guide 5")}</span></li>
      <li className={cx(s.ticked, mine ? s.first : s.second)}><i><Check strokeWidth={4} /></i><span>{t("Práctica 2", "Practice 2")}</span></li>
      <li><i /><span>Quiz 3</span></li>
    </ul>
  );
}

function Everywhere() {
  const { t } = useT();
  return (
    <div className={s.everywhere}>
      <div className={cx(s.paper, s.computer)}>
        <div className={s.rail}><i /><i /><i /><i /></div>
        <div className={s.screen}><b>{t("Tareas", "Tasks")}</b><Rows /></div>
      </div>
      <div className={cx(s.paper, s.phone)}><b>{t("Tareas", "Tasks")}</b><Rows mine /><u /></div>
      <span className={cx(s.same, "bg-sage text-sage-ink")}><CheckCheck strokeWidth={2.2} />{t("Al día", "Up to date")}</span>
    </div>
  );
}

const SCENES = [Sources, Grades, HandIn, Everywhere];

/**
 * `open` once the page starts to open. `hold` while they write: nothing changes at the side of their eye.
 * `connecting`: Moodle is being connected next to it, so it shows what that is for and stays there.
 */
export default function Intro({ open, hold, connecting }: { open: boolean; hold: boolean; connecting: boolean }) {
  const { t } = useT();
  /** The first scene waits for the green to arrive. Leaving, whichever is on stays. */
  const [play, setPlay] = useState(false);
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => setPlay(true), 620);
    return () => clearTimeout(timer);
  }, [open]);
  const [at, setAt] = useState(0);
  /** Goes up when one is asked for, so that it starts over even if it was already there. */
  const [turn, setTurn] = useState(0);
  const [over, setOver] = useState(false);
  const see = (i: number) => (setAt(i), setTurn((n) => n + 1), setOver(false));
  useEffect(() => {
    if (connecting) (setAt(0), setTurn((n) => n + 1), setOver(true));
  }, [connecting]);
  const next = () => (at < SCENES.length - 1 ? setAt(at + 1) : setOver(true));
  const Scene = SCENES[at];
  const said: [string, string][] = [
    [t("Todo empieza en tu Moodle", "It all starts with your Moodle"), t("Conéctalo una vez y tus materias, tareas y notas llegan solas, con tu horario al lado.", "Connect it once and your courses, tasks and grades come in on their own, next to your timetable.")],
    [t("Sabe cuánto llevas", "Know where you stand"), t("Cada materia dice qué has ganado, qué queda y cuánto necesitas para pasar.", "Every course says what you've earned, what's left and how much you need to pass.")],
    [t("Entrega sin salir de aquí", "Hand in without leaving"), t("Las instrucciones, tus archivos y la entrega de Moodle están en la misma tarea.", "The instructions, your files and Moodle's submission are all in the same task.")],
    [t("Tu tablero va contigo", "Your board goes with you"), t("Lo que marcas en el teléfono ya está hecho en la computadora.", "What you tick on your phone is already done on your computer.")],
  ];
  const [title, text]: [ReactNode, ReactNode] = said[at];
  return (
    <section aria-label={t("Qué hace Ace Taskboard", "What Ace Taskboard does")} data-hold={hold || undefined} className={cx(s.intro, p.rise)}>
      <div aria-hidden className={s.stage}>{play && <div key={`${at} ${turn}`} className={s.scene}><Scene /></div>}</div>
      <div key={at} className={cx(s.words, play && s.told)}>
        <h2>{title}</h2>
        <p>{text}</p>
      </div>
      <div className={s.bars}>
        {said.map(([name], i) => (
          <button key={name} type="button" aria-label={name} aria-current={i === at || undefined} onClick={() => see(i)}>
            <span>{i < at || (over && i === at) ? <i /> : i === at && play && <i key={turn} className={s.filling} onAnimationEnd={next} />}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
