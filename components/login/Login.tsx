"use client";

// The way into the board. The logo that rolled in opens and becomes this page; on the way out it
// closes again, over the app that is already loading underneath. What moves is in the CSS: here, only
// which of its three moments the page is in, and where the disk goes in each one.

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ThemeButton } from "@/components/app/ThemeButton";
import { cx, useBackCloses } from "@/components/ui";
import { setAlone } from "@/lib/account/alone.ts";
import { askToSignIn, offers, useAccount, type Offers } from "@/lib/account/account";
import { CAN_GOOGLE } from "@/lib/account/google";
import { LOGO } from "@/lib/logo";
import { barsOverGreen } from "@/lib/native";
import { usePrefs } from "@/lib/prefs";
import { setDemo } from "@/lib/pulse/demoFlag.ts";
import { href } from "@/lib/route";
import { showUpdate, useUpdate } from "@/lib/update";
import Connect, { type Which } from "./Connect";
import Form, { type Step } from "./Form";
import Intro from "./Intro";
import Name from "./Name";
import Waiting from "./Waiting";
import s from "./Login.module.css";

const WIDE = "(min-width: 860px) and (min-height: 480px)";
const STILL = "(prefers-reduced-motion: reduce)";
/** What leaving takes, as in the CSS. */
const LEAVING = 860;

function useMedia(query: string) {
  const [is, setIs] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const change = () => setIs(media.matches);
    change();
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, [query]);
  return is;
}

/** Whether the logo has finished rolling in, or didn't have to. */
function useLanded() {
  const [landed, setLanded] = useState(false);
  useEffect(() => {
    const page = document.documentElement;
    const look = () => page.dataset.launch !== "in" && setLanded(true);
    look();
    const watch = new MutationObserver(look);
    watch.observe(page, { attributeFilter: ["data-launch"] });
    return () => watch.disconnect();
  }, []);
  return landed;
}

/** `outside`: they have an account and weren't let in. After the account, `asks`: what to call them. Then what is `missing` to fill the board, and `onConnected` ends it. */
export default function Login({ leaving, outside, missing, asks, onConnected, onGone }: { leaving: boolean; outside: "in" | "waiting" | "blocked" | null; missing: Which[]; asks: boolean; onConnected: () => void; onGone: () => void }) {
  const { t, lang, set } = usePrefs();
  const connects = missing.length > 0;
  const account = useAccount();
  const { newer, later } = useUpdate();
  const wide = useMedia(WIDE);
  const landed = useLanded();
  /** Without an account there is nothing to come in to: the page closes and the app loads again. */
  const [then, setThen] = useState<(() => void) | null>(null);
  const [offered, setOffered] = useState<Offers | null>(null);
  /** With Google, a first time is only signing in: there is no account to make apart. */
  const google = offered?.google === true && CAN_GOOGLE;
  const takes = !offered || (offered.accounts && !google);
  const [step, setStep] = useState<Step>(account.state === "choose" ? "choose" : "in");
  /** The steps after the account: for whoever has just signed in, or for whoever goes on without an account. */
  const [connecting, setConnecting] = useState<"signed" | "alone" | null>(null);
  /** On a phone the form waits below, unless they have been here before. */
  const [raised, setRaised] = useState(account.email != null || account.trouble != null);
  const [typing, setTyping] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const home = useRef<HTMLSpanElement>(null);
  const sheet = useRef<HTMLElement>(null);

  const moment = leaving || then ? "leaving" : landed ? "open" : "shut";
  const over = raised && !wide;
  /** Asked for from the app: it's still there behind, and going back means "not now". */
  const [asked] = useState(account.asking);
  const alone = () => setThen(() => () => setAlone(true));
  const connected = () => {
    if (connecting === "alone") alone();
    else onConnected();
  };
  /** An empty name is an answer too: nobody asks again. With nothing to connect it was the last step. */
  const named = (name: string) => {
    set({ name });
    if (!connects) connected();
  };
  const down = () => {
    if (outside) return; // there is nothing behind to go back to
    if (asked) askToSignIn(false);
    else if (connecting === "signed") (asks && set({ name: "" }), connected());
    else (setRaised(false), setConnecting(null));
  };
  useBackCloses(over && moment === "open", useId(), down);
  useEffect(() => void offers().then(setOffered), []);
  useEffect(() => {
    if (account.state === "choose") (setStep("choose"), setRaised(true));
    if (account.state === "out") setConnecting((was) => (was === "signed" ? null : was)); // they went out from one of those steps
    if (account.state === "in" && (connects || asks || outside)) (setConnecting("signed"), setRaised(true));
  }, [account.state, connects, asks, outside]);

  // Where the logo is while the page is shut: in the middle, the size it rolled in at. Over the app, it
  // comes from its place in the menu and goes back to it, or to the middle if there is no menu.
  useLayoutEffect(() => {
    const aim = () => {
      const from = home.current!.getBoundingClientRect();
      const mark = moment === "leaving" || asked ? document.querySelector("[data-mark]")?.getBoundingClientRect() : null;
      const rolled = parseFloat(document.documentElement.style.getPropertyValue("--launch-size")) || 0;
      const size = mark?.width || (moment === "leaving" ? rolled || 76 : asked ? 0 : rolled);
      const [x, y] = mark?.width ? [mark.left + mark.width / 2, mark.top + mark.height / 2] : [innerWidth / 2, innerHeight / 2];
      const place = { "--x": `${x - innerWidth / 2}px`, "--y": `${y - innerHeight / 2}px`, "--k": size / (1.42 * Math.max(innerWidth, innerHeight)), "--ax": `${x - from.left - from.width / 2}px`, "--ay": `${y - from.top - from.height / 2}px`, "--ak": size / from.width };
      for (const [name, value] of Object.entries(place)) page.current!.style.setProperty(name, String(value));
      if (moment === "shut") page.current!.getBoundingClientRect(); // opening starts from here
    };
    aim();
    window.addEventListener("resize", aim);
    return () => window.removeEventListener("resize", aim);
  }, [moment, asked]);

  useEffect(() => {
    if (moment !== "leaving") return;
    const timer = setTimeout(then ?? onGone, matchMedia(STILL).matches ? 0 : LEAVING);
    return () => clearTimeout(timer);
  }, [moment, then, onGone]);

  const open = moment === "open";
  useEffect(() => {
    if (!open) return;
    barsOverGreen(true, !over);
    return () => barsOverGreen(false, false);
  }, [open, over]);

  // On a computer, writing can start right away. On a phone it would bring the keyboard up over the page.
  useEffect(() => {
    if (!open || !wide || !matchMedia("(pointer: fine)").matches) return;
    const timer = setTimeout(() => sheet.current?.querySelector<HTMLInputElement>("input:placeholder-shown, input[value='']")?.focus({ preventScroll: true }), 750);
    return () => clearTimeout(timer);
  }, [open, wide, step, connecting]);

  const start = (at: Step) => (setStep(at), setRaised(true));
  const without = () => (connects || asks ? (setConnecting("alone"), setRaised(true)) : alone());
  const example = () => setThen(() => () => setDemo(true));

  return (
    <div ref={page} data-login data-moment={moment} data-form={raised ? "raised" : "down"} data-asked={asked || undefined} data-connect={connecting ? "" : undefined} onKeyDown={(e) => e.key === "Escape" && (over || asked) && down()} className={s.page}>
      <div aria-hidden className={s.stage}>
        <div className={s.disk} />
        <div className={s.light} />
      </div>
      <div className={s.scroll}>
        <div className={s.welcome} inert={over || moment !== "open"}>
          <header className={s.top}>
            <span ref={home} className={s.home}><svg viewBox="0 0 512 512" className={s.a} aria-hidden><path d={LOGO} fill="#fff" /></svg></span>
            <span className={cx(s.name, s.rise, newer && !later && s.brief)}>Ace Taskboard</span>
            {newer && !later && <button type="button" onClick={showUpdate} className={cx(s.quiet, s.fresh)}>{t("Actualizar", "Update")}</button>}
            <ThemeButton className={cx(s.quiet, s.rise, s.theme)} />
            <button type="button" lang={lang === "es" ? "en" : "es"} onClick={() => set({ lang: lang === "es" ? "en" : "es" })} className={cx(s.quiet, s.rise)}>{lang === "es" ? "English" : "Español"}</button>
          </header>
          <Intro open={open} hold={typing || over} connecting={connecting != null} />
          <div className={cx(s.ways, s.rise)}>
            <button type="button" className={s.main} onClick={() => start("in")}>{t("Entrar", "Sign in")}</button>
            {takes && <button type="button" className={s.other} onClick={() => start("new")}>{t("Crear cuenta", "Create an account")}</button>}
            <div className={s.without}>
              <button type="button" className={s.quiet} onClick={without}>{t("Usar sin cuenta", "Use without an account")}</button>
              <button type="button" className={s.quiet} onClick={example}>{t("Ver un ejemplo", "See an example")}</button>
            </div>
          </div>
        </div>
        <button type="button" tabIndex={-1} aria-label={t("Volver", "Back")} className={cx("plain", s.veil)} onClick={down} />
        <section ref={sheet} aria-label={t("Tu cuenta", "Your account")} inert={moment !== "open" || (!wide && !raised)} onInput={() => setTyping(true)} onBlur={() => setTyping(false)} className={s.card}>
          {outside ? <Waiting blocked={outside === "blocked"} onAlone={alone} /> : connecting && asks ? <Name onDone={named} /> : connecting && connects ? <Connect missing={missing} onDone={connected} /> : <Form step={step} onStep={setStep} takes={takes} google={google} onAlone={without} onExample={example} />}
        </section>
      </div>
    </div>
  );
}
