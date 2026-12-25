"use client";

import { useMemo } from "react";
import { BookOpen, CalendarDays, Home, KanbanSquare, Settings, SlidersHorizontal } from "lucide-react";
import type { Icon, Tone } from "@/components/ui";
import { menuOrder } from "@/lib/nav.ts";
import { usePrefs } from "@/lib/prefs";
import type { View } from "@/lib/route";

export interface Item {
  view: View;
  icon: Icon;
  label: string;
  /** What is there, for the menu that has room to say it. */
  about: string;
  tone: Tone;
}

/** Every screen, in the order this person wants them (lib/nav.ts). */
export function useMenu(): Item[] {
  const { t, nav } = usePrefs();
  return useMemo(() => {
    const all: Record<View, Omit<Item, "view">> = {
      home: { icon: Home, label: t("Inicio", "Home"), about: t("Lo de hoy, de un vistazo", "Today at a glance"), tone: "sage" },
      tasks: { icon: KanbanSquare, label: t("Tareas", "Tasks"), about: t("Tu tablero de pendientes", "Your board"), tone: "peach" },
      subjects: { icon: BookOpen, label: t("Materias", "Subjects"), about: t("Tus notas y lo que necesitas", "Your grades and what you need"), tone: "lavender" },
      simulator: { icon: SlidersHorizontal, label: t("Simulador", "Simulator"), about: t("Qué pasa si sacas otra nota", "What if you get another grade"), tone: "peach" },
      calendar: { icon: CalendarDays, label: t("Calendario", "Calendar"), about: t("Tu horario y lo que vence", "Your classes and what is due"), tone: "blue" },
      settings: { icon: Settings, label: t("Ajustes", "Settings"), about: t("Tu nombre, avisos y conexiones", "Your name, notifications and connections"), tone: "sage" },
    };
    return menuOrder(nav).map((view) => ({ view, ...all[view] }));
  }, [t, nav]);
}
