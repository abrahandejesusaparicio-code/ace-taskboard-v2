"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { cx, IconButton } from ".";
import { X } from "lucide-react";
import { still } from "@/lib/motion";
import { useT } from "@/lib/prefs";

export interface ToastInput {
  text: string;
  tone?: "plain" | "warn";
  action?: { label: string; run: () => void };
  /** Milliseconds on screen. Messages with an action stay longer. */
  for?: number;
}

/** Over the ink of the message, which is the opposite of the page, a touch shows with the opposite tint. */
const ON_INK = "[--tint:255_255_255] [--hover:0.16] [--down:0.3] dark:[--tint:0_0_0]";

const Context = createContext<(t: ToastInput | string) => void>(() => {});
export const useToast = () => useContext(Context);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<(ToastInput & { id: number; leaving?: boolean })[]>([]);
  const next = useRef(0);
  const { t } = useT();
  const drop = useCallback((id: number) => {
    setList((l) => l.map((x) => (x.id === id ? { ...x, leaving: true } : x)));
    setTimeout(() => setList((l) => l.filter((x) => x.id !== id)), still() ? 0 : 200);
  }, []);
  const show = useCallback(
    (input: ToastInput | string) => {
      const item = { ...(typeof input === "string" ? { text: input } : input), id: next.current++ };
      setList((l) => [...l.slice(-2), item]);
      setTimeout(() => drop(item.id), item.for ?? (item.action ? 7000 : 3600));
    },
    [drop],
  );
  return (
    <Context.Provider value={show}>
      {children}
      <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-3 bottom-[calc(5.5rem+var(--safe-bottom))] z-50 flex flex-col items-center gap-2 md:bottom-6">
        {list.map((x) => (
          <div key={x.id} className={cx("flex max-w-md items-center gap-3 rounded-2xl py-2 pl-4 pr-2 text-sm font-medium shadow-lift transition duration-200", x.leaving ? "translate-y-3 scale-95 opacity-0" : "pointer-events-auto animate-grow", x.tone === "warn" ? "bg-terracotta text-terracotta-ink" : "bg-ink text-canvas")}>
            <span className="min-w-0 flex-1 py-1">{x.text}</span>
            {x.action && (
              <button type="button" onClick={() => (x.action!.run(), drop(x.id))} className={cx("shrink-0 rounded-full px-3 py-1.5 font-semibold", x.tone !== "warn" && ON_INK)}>
                {x.action.label}
              </button>
            )}
            <IconButton icon={X} label={t("Cerrar", "Dismiss")} onClick={() => drop(x.id)} className={cx("h-8 w-8 !text-current opacity-70 hover:opacity-100", x.tone !== "warn" && ON_INK)} />
          </div>
        ))}
      </div>
    </Context.Provider>
  );
}
