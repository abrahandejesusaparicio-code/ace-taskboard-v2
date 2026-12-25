"use client";

// Light or dark in one touch, from any screen. The new one opens from the button.

import { Moon, Sun } from "lucide-react";
import { cx } from "@/components/ui";
import { middleOf } from "@/lib/motion";
import { usePrefs } from "@/lib/prefs";

export function ThemeButton({ className }: { className?: string }) {
  const { t, dark, flipTheme } = usePrefs();
  const I = dark ? Sun : Moon;
  const label = dark ? t("Cambiar a claro", "Switch to light") : t("Cambiar a oscuro", "Switch to dark");
  return (
    <button type="button" aria-label={label} onClick={(e) => flipTheme(middleOf(e.currentTarget))} className={cx("grid shrink-0 place-items-center rounded-full [--give:0.85]", className)}>
      <I key={String(dark)} className="h-[18px] w-[18px] animate-turn" strokeWidth={1.9} />
    </button>
  );
}
