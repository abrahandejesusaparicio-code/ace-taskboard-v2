"use client";

// Every way of getting to a session: Google, or an email and a password, which means signing in, making the account,
// confirming the email and choosing a new password.

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ExternalLink, HardDrive, MailCheck, Sparkles } from "lucide-react";
import { Button, cx } from "@/components/ui";
import { askToSignIn, choose, forgot, join, recover, sendAgain, signIn, useAccount } from "@/lib/account/account";
import { CAN_GOOGLE, resumeGoogle, stopGoogle, withGoogle } from "@/lib/account/google";
import { GAVE_UP } from "@/lib/account/trip.ts";
import { authText, looksLikeEmail, readCode, type AuthTrouble } from "@/lib/account/words.ts";
import { usePrefs } from "@/lib/prefs";
import { Secret } from "./Secret";
import s from "./Login.module.css";

/** "in", "new" (account), "confirm" (the email), "forgot", "code" (from the email) and "choose" (a new password). */
export type Step = "in" | "new" | "confirm" | "forgot" | "code" | "choose";

/** Longer than what the server asks for: with the password, the board opens from anywhere. */
const LEAST = 8;

export default function Form({ step, onStep, takes, google, onAlone, onExample }: { step: Step; onStep: (s: Step) => void; takes: boolean; google: boolean; onAlone: () => void; onExample: () => void }) {
  const { t, name } = usePrefs();
  const account = useAccount();
  const [email, setEmail] = useState(account.email ?? "");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<string | null>(account.trouble && authText(account.trouble, t));
  const [sent, setSent] = useState(false);

  /** They are in the browser, on Google's page. */
  const [away, setAway] = useState(false);
  const googles = google && CAN_GOOGLE;
  const viaGoogle = async (go: () => Promise<unknown> = withGoogle) => {
    setAway(true);
    setWrong(null);
    try {
      await go();
    } catch (e) {
      setAway(false);
      if ((e as AuthTrouble).code !== GAVE_UP) setWrong(typeof e === "string" ? e : authText(e as AuthTrouble, t));
    }
  };
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current) return;
    resumed.current = true;
    resumeGoogle().catch((e: AuthTrouble) => e.code !== GAVE_UP && setWrong(authText(e, t)));
  }, [t]);

  const to = (next: Step) => (onStep(next), setWrong(null), setSent(false));
  // Coming from outside, with another button.
  const was = useRef(step);
  useEffect(() => {
    if (was.current !== step) setWrong(null);
    was.current = step;
  }, [step]);

  /** `stays` when the page is about to leave by itself: until then the button keeps turning. */
  const run = async (what: () => Promise<unknown>, stays = false) => {
    setBusy(true);
    setWrong(null);
    try {
      await what();
      if (!stays) setBusy(false);
      return true;
    } catch (e) {
      const trouble = e as AuthTrouble;
      setBusy(false);
      if (trouble.code === "email_not_confirmed" && step === "in") to("confirm");
      else setWrong(trouble.code === "email_not_confirmed" ? t("Todavía no está confirmado. Abre el enlace del correo y vuelve.", "It isn't confirmed yet. Open the link in the email and come back.") : authText(trouble, t));
      return false;
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const asksEmail = step === "in" || step === "new" || step === "forgot";
    if (asksEmail && !looksLikeEmail(email)) return setWrong(email.trim() ? t("A ese correo le falta algo.", "Something is missing in that email.") : t("Escribe tu correo.", "Write your email."));
    if (step === "in" && !password) return setWrong(t("Escribe tu contraseña.", "Write your password."));
    if (step === "code" && !readCode(code)) return setWrong(t("Copia el enlace completo del correo, o su código.", "Copy the whole link from the email, or its code."));
    if ((step === "new" || step === "code" || step === "choose") && password.length < LEAST) return setWrong(t(`La contraseña necesita al menos ${LEAST} caracteres.`, `The password needs at least ${LEAST} characters.`));
    if (step === "in" || step === "confirm") await run(() => signIn(email, password), true);
    else if (step === "new") {
      let how: "in" | "confirm" = "in";
      if ((await run(async () => (how = await join(email, password)), true)) && how === ("confirm" as string)) (setBusy(false), to("confirm"));
    } else if (step === "forgot") (await run(() => forgot(email))) && (setPassword(""), to("code"));
    else if (step === "code") await run(() => recover(email, code, password), true);
    else await run(() => choose(password), true);
  };

  // Back from the email with the account confirmed, they come in without touching anything.
  useEffect(() => {
    if (step !== "confirm" || !password) return;
    let last = 0;
    const look = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 4000) return;
      last = Date.now();
      signIn(email, password).catch(() => {});
    };
    window.addEventListener("focus", look);
    document.addEventListener("visibilitychange", look);
    return () => (window.removeEventListener("focus", look), document.removeEventListener("visibilitychange", look));
  }, [step, email, password]);

  const mail = (
    <label className="block">
      <span className={s.label}>{t("Correo", "Email")}</span>
      <input className={cx("field", s.input)} type="email" name="email" inputMode="email" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder=" " value={email} onChange={(e) => setEmail(e.target.value)} />
    </label>
  );
  const pass = (fresh: boolean, aside?: ReactNode) => (
    <div>
      <Secret label={!fresh ? t("Contraseña", "Password") : step === "new" ? t("Elige una contraseña", "Choose a password") : t("Contraseña nueva", "New password")} aside={aside} autoComplete={fresh ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} />
      {fresh && <p className="mt-1.5 text-[12.5px] text-muted">{t(`Al menos ${LEAST} caracteres.`, `At least ${LEAST} characters.`)}</p>}
    </div>
  );
  const go = (words: string) => <Button kind="primary" type="submit" busy={busy} className={s.go}>{words}</Button>;
  const link = (words: string, run: () => void) => <button type="button" onClick={run} className={cx("plain", s.link)}>{words}</button>;

  const again = account.state === "ended";
  const [title, note, body]: [string, ReactNode, ReactNode] =
    step === "new" ? [
      t("Crea tu cuenta", "Create your account"),
      t("Con ella tu tablero es el mismo en el teléfono y en la computadora, y solo lo ves tú.", "With it your board is the same on your phone and your computer, and only you see it."),
      <>{mail}{pass(true)}{go(t("Crear cuenta", "Create account"))}<p className={s.foot}>{t("¿Ya tienes una?", "Already have one?")} {link(t("Entrar", "Sign in"), () => to("in"))}</p></>,
    ]
    : step === "confirm" ? [
      t("Confirma tu correo", "Confirm your email"),
      <>{t("Abre el enlace que enviamos a", "Open the link we sent to")} <b className="font-semibold text-ink [overflow-wrap:anywhere]">{email.trim()}</b> {t("y vuelve aquí.", "and come back here.")}</>,
      <>
        <div className={s.letter}><MailCheck className="h-7 w-7" strokeWidth={1.6} /></div>
        {go(t("Ya lo confirmé", "I confirmed it"))}
        <p className={s.foot}>{sent ? t("Enviado. Revisa también el correo no deseado.", "Sent. Check the spam folder too.") : <>{t("¿No llegó?", "Didn't get it?")} {link(t("Enviar otro", "Send another"), async () => setSent(await run(() => sendAgain(email))))}</>}</p>
        <p className={cx(s.foot, "!mt-1")}>{link(t("Usar otro correo", "Use another email"), () => to("new"))}</p>
      </>,
    ]
    : step === "forgot" ? [
      t("Recupera tu contraseña", "Recover your password"),
      t("Te enviamos un correo para elegir una nueva.", "We'll email you so you can choose a new one."),
      <>{mail}{go(t("Enviar correo", "Send email"))}<p className={s.foot}>{link(t("Volver", "Back"), () => to("in"))}</p></>,
    ]
    : step === "code" ? [
      t("Elige una contraseña nueva", "Choose a new password"),
      <>{t("Si hay una cuenta con", "If there is an account with")} <b className="font-semibold text-ink [overflow-wrap:anywhere]">{email.trim()}</b>, {t("le llegó un correo.", "it got an email.")}</>,
      <>
        <label className="block">
          <span className={s.label}>{t("Enlace o código del correo", "Link or code from the email")}</span>
          <input className={cx("field", s.input)} name="code" autoComplete="one-time-code" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder=" " value={code} onChange={(e) => setCode(e.target.value)} />
          <span className="mt-1.5 block text-[12.5px] text-muted">{t("Copia el enlace sin abrirlo y pégalo aquí: solo sirve una vez.", "Copy the link without opening it and paste it here: it only works once.")}</span>
        </label>
        {pass(true)}
        {go(t("Guardar y entrar", "Save and sign in"))}
        <p className={s.foot}>{link(t("Pedir otro correo", "Ask for another email"), () => to("forgot"))}</p>
      </>,
    ]
    : step === "choose" ? [
      t("Elige una contraseña nueva", "Choose a new password"),
      account.email && <>{t("Para la cuenta", "For the account")} <b className="font-semibold text-ink [overflow-wrap:anywhere]">{account.email}</b>.</>,
      <>{pass(true)}{go(t("Guardar y entrar", "Save and sign in"))}</>,
    ]
    : [
      again ? t("Entra otra vez", "Sign in again") : name ? t(`Hola otra vez, ${name}`, `Hello again, ${name}`) : t("Entra a tu tablero", "Sign in to your board"),
      again ? t("La sesión terminó. Tu tablero sigue en este equipo.", "The session ended. Your board is still on this device.") : t("Es la cuenta de Ace Taskboard, no la de Moodle.", "It's your Ace Taskboard account, not the Moodle one."),
      away ? <>
        <div className={s.letter}><ExternalLink className="h-7 w-7" strokeWidth={1.6} /></div>
        <p className={s.foot}>{t("Termina en el navegador y vuelve aquí.", "Finish in the browser and come back here.")}</p>
        <p className={s.foot}>{link(t("Cancelar", "Cancel"), () => (stopGoogle(), setAway(false)))}</p>
      </> : <>
        {googles && <>
          <button type="button" onClick={() => void viaGoogle()} className={cx("tap", s.google)}><GoogleMark />{t("Continuar con Google", "Continue with Google")}</button>
          <p className={cx(s.foot, "!text-[12.5px]")}>{t("Google solo comparte tu nombre, tu correo y tu foto.", "Google only shares your name, your email and your picture.")}</p>
          <p className={s.or}><span>{t("o con tu contraseña", "or with your password")}</span></p>
        </>}
        {mail}
        {pass(false, link(t("La olvidé", "I forgot it"), () => to("forgot")))}
        <Button kind={googles ? "outline" : "primary"} type="submit" busy={busy} className={s.go}>{t("Entrar", "Sign in")}</Button>
        {again ? <p className={s.foot}>{link(t("Ahora no", "Not now"), () => askToSignIn(false))}</p> : takes && <p className={s.foot}>{t("¿Primera vez?", "First time?")} {link(t("Crear cuenta", "Create an account"), () => to("new"))}</p>}
      </>,
    ];

  return (
    <form key={step} onSubmit={submit} noValidate className={s.form}>
      <div>
        <h1 className="text-[23px] leading-tight">{title}</h1>
        {note && <p className="mt-1.5 text-sm text-muted">{note}</p>}
      </div>
      {wrong && <p role="alert" className={s.wrong}>{wrong}</p>}
      {body}
      {(step === "in" || step === "new") && !again && (
        <div className={s.apart}>
          <button type="button" className="tap" onClick={onAlone}><HardDrive className="h-[18px] w-[18px]" strokeWidth={1.8} /><span><b>{t("Usar sin cuenta", "Use without an account")}</b>{t("Todo queda en este equipo", "Everything stays on this device")}</span></button>
          <button type="button" className="tap" onClick={onExample}><Sparkles className="h-[18px] w-[18px]" strokeWidth={1.8} /><span><b>{t("Ver un ejemplo", "See an example")}</b>{t("Un cuatrimestre inventado", "A made-up term")}</span></button>
        </div>
      )}
    </form>
  );
}

/** Google's own mark, as its rules ask for. */
const GoogleMark = () => (
  <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden>
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);
