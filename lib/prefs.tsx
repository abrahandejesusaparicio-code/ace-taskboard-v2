"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { disk } from "./disk";
import { tellTheme } from "./native";
import type { Lang } from "./grades/describe.ts";

// Language, theme and the other small choices, kept on this device.

export type Theme = "light" | "dark" | "system";

interface Saved {
  lang?: Lang;
  name?: string;
  /** How the board is ordered. */
  sort?: string;
  /** Columns or list. */
  boardView?: string;
}

interface Prefs extends Saved {
  lang: Lang;
  theme: Theme;
  setTheme: (t: Theme) => void;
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
  const lang: Lang = saved.lang ?? (navigator.language.startsWith("es") ? "es" : "en");

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    const dark = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const now = theme === "system" ? (dark.matches ? "dark" : "light") : theme;
      document.documentElement.dataset.theme = now;
      tellTheme(now === "dark");
    };
    apply();
    dark.addEventListener("change", apply);
    return () => dark.removeEventListener("change", apply);
  }, [theme]);

  const set = useCallback((patch: Saved) => {
    setSaved((was) => {
      const next = { ...was, ...patch };
      keep(KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  const setTheme = useCallback((next: Theme) => {
    keep("ace-theme", next);
    setThemeState(next);
  }, []);

  const value = useMemo<Prefs>(() => ({ ...saved, lang, theme, setTheme, set, t: (es, en) => (lang === "es" ? es : en) }), [saved, lang, theme, setTheme, set]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
