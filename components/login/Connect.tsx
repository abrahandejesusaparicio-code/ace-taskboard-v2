"use client";

// After the account, what fills the board: Moodle, and the timetable the university publishes when this
// app can read it (lib/official). Each is connected here, once, and either can wait. What was already
// connected on this device just says so.

import { useState, type FormEvent, type ReactNode } from "react";
import source from "@official";
import { CalendarDays, Check, GraduationCap, Lock, type LucideIcon } from "lucide-react";
import { Button, cx, Pill } from "@/components/ui";
import { connectMoodle } from "@/lib/moodle/transport.ts";
import { useT } from "@/lib/prefs";
import { inEnglish } from "@/lib/said.ts";
import { Secret } from "./Secret";
import s from "./Login.module.css";

export type Which = "moodle" | "timetable";

export default function Connect({ missing, onDone }: { missing: Which[]; onDone: () => void }) {
  const { t } = useT();
  const [had] = useState(() => (["moodle", "timetable"] as const).filter((x) => !missing.includes(x)));
  const [on, setOn] = useState<Which[]>(had);
  /** The one being filled in: two forms at once would be a wall. */
  const [open, setOpen] = useState<Which | null>(missing[0] ?? null);

  const done = (which: Which) => {
    setOn((was) => [...was, which]);
    setOpen(which === "moodle" && source && !on.includes("timetable") ? "timetable" : which === "timetable" && !on.includes("moodle") ? "moodle" : null);
  };
  const both = on.includes("moodle") && (!source || on.includes("timetable"));
  return (
    <div className={s.form}>
      <div>
        <h1 className="text-[23px] leading-tight">{source ? t("Conecta tu Moodle y tu portal del estudiante", "Connect your Moodle and your student portal") : t("Conecta tu Moodle", "Connect your Moodle")}</h1>
        <p className="mt-1.5 text-sm text-muted">
          {both ? t("Listo. Todo viene en camino.", "Done. It's all on its way.") : had.includes("moodle") ? t("Moodle ya está. Falta tu portal, para tu horario y sus cambios.", "Moodle is ready. Your portal is missing, for your timetable and its changes.") : on.includes("moodle") ? t("Tus materias, tareas y notas ya vienen en camino.", "Your courses, tasks and grades are on their way.") : source ? t("Así tus materias, tareas, notas y horario llegan solos.", "That way your courses, tasks, grades and timetable come in on their own.") : t("Así tus materias, tareas y notas llegan solas.", "That way your courses, tasks and grades come in on their own.")}
        </p>
      </div>
      <Part icon={GraduationCap} tone="bg-peach text-peach-ink" name="Moodle" about={t("Materias, tareas, notas y entregas", "Courses, tasks, grades and submissions")} on={on.includes("moodle")} open={open === "moodle"} onOpen={() => setOpen("moodle")}>
        <MoodleForm onDone={() => done("moodle")} />
      </Part>
      {source && (
        <Part icon={CalendarDays} tone="bg-blue text-blue-ink" name={source.name(t)} about={source.about(t)} on={on.includes("timetable")} open={open === "timetable"} onOpen={() => setOpen("timetable")}>
          <source.Form onDone={() => done("timetable")} />
        </Part>
      )}
      {on.length > had.length ? <Button kind={both ? "primary" : "outline"} onClick={onDone} className={s.go}>{t("Abrir mi tablero", "Open my board")}</Button> : <p className={s.foot}><button type="button" onClick={onDone} className={cx("plain", s.link)}>{t("Ahora no", "Not now")}</button></p>}
    </div>
  );
}

function Part({ icon: I, tone, name, about, on, open, onOpen, children }: { icon: LucideIcon; tone: string; name: string; about: string; on: boolean; open: boolean; onOpen: () => void; children: ReactNode }) {
  const { t } = useT();
  return (
    <section aria-label={name} className={s.source}>
      <header>
        <span className={on ? "bg-sage text-sage-ink" : tone}><I strokeWidth={1.8} /></span>
        <p><b>{name}</b>{about}</p>
        {on ? <Pill tone="sage" icon={Check} className={s.connected}>{t("Conectado", "Connected")}</Pill> : !open && <Button size="sm" kind="outline" onClick={onOpen} aria-label={t(`Conectar ${name}`, `Connect ${name}`)}>{t("Conectar", "Connect")}</Button>}
      </header>
      {!on && open && <div className="mt-3.5">{children}</div>}
    </section>
  );
}

function MoodleForm({ onDone }: { onDone: () => void }) {
  const { t } = useT();
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user.trim() || !password) return setWrong(t("Escribe tu usuario y tu contraseña de Moodle.", "Write your Moodle username and password."));
    setBusy(true);
    setWrong(null);
    try {
      await connectMoodle(user, password);
      return onDone();
    } catch (e) {
      const said = (e as Error).message;
      setWrong(t(said, inEnglish(said)));
    }
    setPassword("");
    setBusy(false);
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-3.5">
      {wrong && <p role="alert" className={s.wrong}>{wrong}</p>}
      <label className="block">
        <span className={s.label}>{t("Usuario de Moodle", "Moodle username")}</span>
        <input className={cx("field", s.input)} name="moodle" autoComplete="section-moodle username" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder=" " value={user} onChange={(e) => setUser(e.target.value)} />
      </label>
      <Secret label={t("Contraseña de Moodle", "Moodle password")} autoComplete="section-moodle current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      <Button kind="primary" type="submit" busy={busy} className={s.go}>{t("Conectar Moodle", "Connect Moodle")}</Button>
      <p className="flex items-start justify-center gap-1.5 text-[12.5px] leading-snug text-muted"><Lock className="mt-px h-3.5 w-3.5 shrink-0" />{t("La contraseña va directo a Moodle y no se guarda.", "The password goes straight to Moodle and isn't saved.")}</p>
    </form>
  );
}
