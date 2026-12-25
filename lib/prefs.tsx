"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { disk } from "./disk";
import { reveal } from "./motion";
import { tellTheme } from "./native";
import type { Lang } from "./grades/describe.ts";

// Language, theme and the other small choices, kept on this device.

export type Theme = "light" | "dark" | "system";

interface Saved {
  lang?: Lang;
  /** What the app calls them. "" when they were asked and didn't want one; missing if nobody has asked. */
  name?: string;
  /** They were invited to connect their timetable and said no. */
  noTimetable?: boolean;
  /** The menu, in their order (lib/nav.ts). */
  nav?: string[];
  /** How the board is ordered. */
  sort?: string;
  /** Columns or list. */
  boardView?: string;
}

interface Prefs extends Saved {
  lang: Lang;
  theme: Theme;
  /** What is on screen now, whoever chose it. */
  dark: boolean;
  /** `from`: where it was asked for, and where the new one opens from. */
  setTheme: (t: Theme, from?: { x: number; y: number }) => void;
  /** From light to dark or back, whichever was asked for last. */
  flipTheme: (from?: { x: number; y: number }) => void;
  set: (patch: Saved) => void;
  /** Spanish or English, whichever is on. */
  t: (es: string, en: string) => string;
}

const KEY = "pulse.v1.prefs";
const Context = createContext<Prefs | null>(null);
export const usePrefs = () => useContext(Context)!;
/** The usual need: the translator and the language. */
export const useT = () => {
  const { t, lang } = usePrefs();
  return { t, lang };
};

const read = (): Saved => {
  try {
    return JSON.parse(disk.getItem(KEY) ?? "{}") ?? {};
  } catch {
    return {};
  }
};
const DARK = "(prefers-color-scheme: dark)";
const isDark = (theme: Theme) => (theme === "system" ? matchMedia(DARK).matches : theme === "dark");
const keep = (key: string, value: string) => {
  try {
    disk.setItem(key, value);
  } catch {
    // private browsing: it lasts until the app closes
  }
};

/** The app renders only in the browser (see app/page.tsx), so reading storage here is safe. */
export function PrefsProvider({ children }: { children: ReactNode }) {
  const [saved, setSaved] = useState(read);
  const [theme, setThemeState] = useState<Theme>(() => (["light", "dark", "system"].includes(disk.getItem("ace-theme") ?? "") ? (disk.getItem("ace-theme") as Theme) : "light"));
  const [dark, setDark] = useState(() => isDark(theme));
  const lang: Lang = saved.lang ?? (navigator.language.startsWith("es") ? "es" : "en");

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    const system = matchMedia(DARK);
    const apply = () => {
      const now = isDark(theme);
      document.documentElement.dataset.theme = now ? "dark" : "light";
      setDark(now);
      tellTheme(now);
    };
    apply();
    system.addEventListener("change", apply);
    return () => system.removeEventListener("change", apply);
  }, [theme]);

  const set = useCallback((patch: Saved) => {
    setSaved((was) => {
      const next = { ...was, ...patch };
      keep(KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  // The page takes a moment to change, and a second touch may come before: what counts is the last one.
  const wanted = useRef(theme);
  const setTheme = useCallback((next: Theme, from?: { x: number; y: number }) => {
    wanted.current = next;
    keep("ace-theme", next);
    const change = () => {
      const now = isDark(wanted.current);
      flushSync(() => (setThemeState(wanted.current), setDark(now)));
      document.documentElement.dataset.theme = now ? "dark" : "light";
    };
    // With the same color as before there is nothing to open.
    if ((document.documentElement.dataset.theme === "dark") === isDark(next)) change();
    else reveal(change, from);
  }, []);
  const flipTheme = useCallback((from?: { x: number; y: number }) => setTheme(isDark(wanted.current) ? "light" : "dark", from), [setTheme]);

  const value = useMemo<Prefs>(() => ({ ...saved, lang, theme, dark, setTheme, flipTheme, set, t: (es, en) => (lang === "es" ? es : en) }), [saved, lang, theme, dark, setTheme, flipTheme, set]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
