"use client";

// After the account, what fills the board. Moodle is connected here, once. The student portal can't be
// read yet: it says so, along with where the timetable comes from meanwhile.

import { useState, type FormEvent } from "react";
import { CalendarDays, Check, GraduationCap, Lock } from "lucide-react";
import { Button, cx, Pill } from "@/components/ui";
import { connectMoodle } from "@/lib/moodle/transport.ts";
import { useT } from "@/lib/prefs";
import { inEnglish } from "@/lib/said.ts";
import { Secret } from "./Secret";
import s from "./Login.module.css";

/** `pdf`: whoever is coming in can have the enrollment PDF read (lib/api.ts). */
export default function Connect({ pdf, onDone }: { pdf: boolean; onDone: (to?: "timetable") => void }) {
  const { t } = useT();
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);
  const [on, setOn] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user.trim() || !password) return setWrong(t("Escribe tu usuario y tu contraseña de Moodle.", "Write your Moodle username and password."));
    setBusy(true);
    setWrong(null);
    try {
      await connectMoodle(user, password);
      setOn(true);
    } catch (e) {
      const said = (e as Error).message;
      setWrong(t(said, inEnglish(said)));
    }
    setPassword("");
    setBusy(false);
  };

  return (
    <form onSubmit={submit} noValidate className={s.form}>
      <div>
        <h1 className="text-[23px] leading-tight">{t("Conecta tu Moodle y tu portal del estudiante", "Connect your Moodle and your student portal")}</h1>
        <p className="mt-1.5 text-sm text-muted">{on ? t("Listo. Tus materias, tareas y notas ya vienen en camino.", "Done. Your courses, tasks and grades are on their way.") : t("Así tus materias, tareas y notas llegan solas.", "That way your courses, tasks and grades come in on their own.")}</p>
      </div>
      <section aria-label="Moodle" className={s.source}>
        <header>
          <span className={on ? "bg-sage text-sage-ink" : "bg-peach text-peach-ink"}><GraduationCap strokeWidth={1.8} /></span>
          <p><b>Moodle</b>{t("Materias, tareas, notas y entregas", "Courses, tasks, grades and submissions")}</p>
          {on && <Pill tone="sage" icon={Check} className={s.connected}>{t("Conectado", "Connected")}</Pill>}
        </header>
        {!on && (
          <div className="mt-3.5 space-y-3.5">
            {wrong && <p role="alert" className={s.wrong}>{wrong}</p>}
            <label className="block">
              <span className={s.label}>{t("Usuario de Moodle", "Moodle username")}</span>
              <input className={cx("field", s.input)} name="moodle" autoComplete="section-moodle username" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder=" " value={user} onChange={(e) => setUser(e.target.value)} />
            </label>
            <Secret label={t("Contraseña de Moodle", "Moodle password")} autoComplete="section-moodle current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <Button kind="primary" type="submit" busy={busy} className={s.go}>{t("Conectar Moodle", "Connect Moodle")}</Button>
            <p className="flex items-start justify-center gap-1.5 text-[12.5px] leading-snug text-muted"><Lock className="mt-px h-3.5 w-3.5 shrink-0" />{t("La contraseña va directo a Moodle y no se guarda.", "The password goes straight to Moodle and isn't saved.")}</p>
          </div>
        )}
      </section>
      <section aria-label={t("Portal del estudiante", "Student portal")} className={s.source}>
        <header>
          <span className="bg-blue text-blue-ink"><CalendarDays strokeWidth={1.8} /></span>
          <p><b>{t("Portal del estudiante", "Student portal")}</b>{t("Tu horario oficial", "Your official timetable")}</p>
          <Pill>{t("Todavía no", "Not yet")}</Pill>
        </header>
        <p className="mt-2.5 text-[13px] leading-snug text-muted">
          {pdf ? t("Mientras tanto, el horario sale del PDF de tu matrícula.", "Meanwhile, the timetable comes from your enrollment PDF.") : t("Mientras tanto, tus clases se agregan a mano en el calendario.", "Meanwhile, your classes are added by hand in the calendar.")}{" "}
          {pdf && <button type="button" onClick={() => onDone("timetable")} className={s.link}>{t("Importarlo", "Import it")}</button>}
        </p>
      </section>
      {on ? <Button kind="primary" onClick={() => onDone()} className={s.go}>{t("Abrir mi tablero", "Open my board")}</Button> : <p className={s.foot}><button type="button" onClick={() => onDone()} className={s.link}>{t("Ahora no", "Not now")}</button></p>}
    </form>
  );
}
