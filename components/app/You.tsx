"use client";

// Who the app talks to and how it looks: what is asked on the way in and can be changed in Settings.

import { Check, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button, Card, cx, IconButton } from "@/components/ui";
import { middleOf } from "@/lib/motion";
import { usePrefs, type Theme } from "@/lib/prefs";
import { DEMO } from "@/lib/pulse/demoFlag.ts";

export const LONGEST_NAME = 24;
const clean = (name: string) => name.trim().replace(/\s+/g, " ");

/** "Buenas tardes, Ace": the same words wherever they are greeted. */
export function useGreeting(name: string | undefined, now: number) {
  const { t } = usePrefs();
  const hour = new Date(now).getHours();
  const hello = hour < 12 ? t("Buenos días", "Good morning") : hour < 19 ? t("Buenas tardes", "Good afternoon") : t("Buenas noches", "Good evening");
  const who = clean(name ?? "");
  return who ? `${hello}, ${who}` : hello;
}

/** Their initial, or a smile while there is no name. */
export function Avatar({ name, size = 56, className }: { name: string | undefined; size?: number; className?: string }) {
  const letter = [...clean(name ?? "")][0]?.toUpperCase();
  return (
    <span aria-hidden className={cx("grid shrink-0 place-items-center overflow-hidden rounded-full bg-sage font-bold text-sage-ink", className)} style={{ width: size, height: size, fontSize: size * 0.42 }}>
      <span key={letter ?? ""} className="animate-pop leading-none">
        {letter ?? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" style={{ width: size * 0.5 }}><path d="M8 9.5v.01M16 9.5v.01M7.5 14.5c2.4 2.9 6.6 2.9 9 0" /></svg>}
      </span>
    </span>
  );
}

const LOOKS: Theme[] = ["light", "dark", "system"];

/** Light, dark or like the device, chosen by looking at them. */
export function ThemePicker({ className }: { className?: string }) {
  const { t, theme, setTheme } = usePrefs();
  const NAME: Record<Theme, string> = { light: t("Claro", "Light"), dark: t("Oscuro", "Dark"), system: t("Automático", "Automatic") };
  return (
    <div role="radiogroup" aria-label={t("Tema", "Theme")} className={cx("grid grid-cols-3 gap-2.5", className)}>
      {LOOKS.map((x, i) => {
        const on = x === theme;
        return (
          <button
            key={x}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={(e) => setTheme(x, middleOf(e.currentTarget))}
            onKeyDown={(e) => {
              const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
              if (!step) return;
              e.preventDefault();
              const next = (i + step + LOOKS.length) % LOOKS.length;
              const to = e.currentTarget.parentElement!.children[next] as HTMLElement;
              setTheme(LOOKS[next], middleOf(to));
              to.focus();
            }}
            className={cx("min-w-0 rounded-[18px] border-2 p-1.5 pb-2 text-[13px] font-semibold", on ? "border-sage-ink" : "border-line text-soft hover:border-muted/50")}
          >
            <span aria-hidden className="relative block h-16 overflow-hidden rounded-xl">
              <Picture theme={x === "dark" ? "dark" : "light"} />
              {x === "system" && <span className="absolute inset-0 [clip-path:polygon(100%_0,100%_100%,0_100%)]"><Picture theme="dark" /></span>}
            </span>
            <span className="mt-1.5 flex items-center justify-center gap-1">{on && <Check aria-hidden className="h-3.5 w-3.5 shrink-0 animate-pop text-sage-ink" strokeWidth={3} />}<span className="truncate">{NAME[x]}</span></span>
          </button>
        );
      })}
    </div>
  );
}

/** The app in small, in that theme whatever the page has. */
const Picture = ({ theme }: { theme: "light" | "dark" }) => (
  <span data-theme={theme} className="flex h-full w-full gap-1.5 bg-canvas p-2">
    <span className="w-2 shrink-0 rounded-full bg-sunken" />
    <span className="flex-1 space-y-1.5 rounded-lg border border-line bg-surface p-1.5">
      <span className="block h-1.5 w-3/5 rounded-full bg-ink" />
      <span className="block h-1.5 w-full rounded-full bg-sage" />
      <span className="block h-1.5 w-4/5 rounded-full bg-peach" />
    </span>
  </span>
);

/** For whoever was already in when the app learned to ask. Once: an answer or a "no" ends it. */
export function AskName() {
  const { t, name, set } = usePrefs();
  const [draft, setDraft] = useState("");
  if (name != null || DEMO) return null;
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (clean(draft)) set({ name: clean(draft) });
  };
  return (
    <Card className="mb-5 animate-rise">
      <form onSubmit={save} className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Avatar name={draft} />
        <div className="min-w-0 flex-1 basis-44">
          <label htmlFor="ask-name" className="block font-semibold leading-snug">{t("¿Cómo quieres que te llame?", "What should I call you?")}</label>
          <p className="text-[13px] leading-snug text-muted">{t("Tu nombre o un apodo. Lo cambias cuando quieras en Ajustes.", "Your name or a nickname. Change it whenever you like in Settings.")}</p>
        </div>
        <div className="flex min-w-0 flex-1 basis-60 items-center gap-2">
          <input id="ask-name" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={LONGEST_NAME} autoComplete="nickname" autoCapitalize="words" placeholder={t("Tu apodo", "Your nickname")} className="field min-w-0 flex-1" />
          <Button kind="primary" type="submit" disabled={!clean(draft)}>{t("Listo", "Done")}</Button>
          <IconButton icon={X} label={t("Ahora no", "Not now")} onClick={() => set({ name: "" })} />
        </div>
      </form>
    </Card>
  );
}
