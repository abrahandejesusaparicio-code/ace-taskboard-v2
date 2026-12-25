"use client";

// The first thing after coming in: what to call them, and how they like it to look. Both can wait.

import { useState, type FormEvent } from "react";
import { Avatar, LONGEST_NAME, ThemePicker, useGreeting } from "@/components/app/You";
import { Button, cx } from "@/components/ui";
import { usePrefs } from "@/lib/prefs";
import s from "./Login.module.css";

export default function Name({ onDone }: { onDone: (name: string) => void }) {
  const { t } = usePrefs();
  const [name, setName] = useState("");
  const [now] = useState(Date.now);
  const greeting = useGreeting(name, now);
  const submit = (e: FormEvent) => (e.preventDefault(), onDone(name.trim().replace(/\s+/g, " ")));
  return (
    <form onSubmit={submit} noValidate className={s.form}>
      <div>
        <h1 className="text-[23px] leading-tight">{t("¿Cómo quieres que te llame?", "What should I call you?")}</h1>
        <p className="mt-1.5 text-sm text-muted">{t("Tu nombre o un apodo. Así te saludo al abrir la app.", "Your name or a nickname. It's how I greet you when you open the app.")}</p>
      </div>
      {/* What they will see on the home screen, as they write it. */}
      <div aria-hidden className={s.greeting}>
        <Avatar name={name} size={48} />
        <p>{greeting}</p>
      </div>
      <label className="block">
        <span className={s.label}>{t("Tu apodo", "Your nickname")}</span>
        <input className={cx("field", s.input)} name="nickname" autoComplete="nickname" autoCapitalize="words" autoCorrect="off" spellCheck={false} placeholder=" " maxLength={LONGEST_NAME} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <div>
        <p className={s.label}>{t("¿Cómo la quieres ver?", "How do you want it to look?")}</p>
        <ThemePicker />
      </div>
      <Button kind="primary" type="submit" disabled={!name.trim()} className={s.go}>{t("Continuar", "Continue")}</Button>
      <p className={s.foot}><button type="button" onClick={() => onDone("")} className={cx("plain", s.link)}>{t("Ahora no", "Not now")}</button></p>
    </form>
  );
}
