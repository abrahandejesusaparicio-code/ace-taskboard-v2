"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

export type Panel = "sync" | "news" | "more" | null;

interface Ui {
  /** What the box in the top bar says; the Tasks screen filters by it. */
  query: string;
  setQuery: (q: string) => void;
  /** The side panel that is open. */
  panel: Panel;
  setPanel: (p: Panel) => void;
}

const Context = createContext<Ui | null>(null);
export const useUi = () => useContext(Context)!;

export function UiProvider({ children }: { children: ReactNode }) {
  const [query, setQuery] = useState("");
  const [panel, setPanel] = useState<Panel>(null);
  const value = useMemo(() => ({ query, setQuery, panel, setPanel }), [query, panel]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
