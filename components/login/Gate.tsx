"use client";

// Whose board opens: the app for whoever has signed in or needs no account, the sign-in page for
// anyone else. That page also asks what to call them and connects what fills the board, whatever of it
// is missing on this device, and it stays until it has finished leaving, with the app already loading under it.

import { useEffect, useState, type ReactNode } from "react";
import source from "@official";
import { useAccount } from "@/lib/account/account";
import { MOODLE_ACCESS, moodleConnected } from "@/lib/moodle/transport.ts";
import { usePrefs } from "@/lib/prefs";
import type { Which } from "./Connect";
import Login from "./Login";

/** `onReady` tells that there is something to look at, so the entry animation can give way. */
export function Gate({ children, onReady }: { children: ReactNode; onReady: () => void }) {
  const { state, asking, visit } = useAccount();
  const { name } = usePrefs();
  const asked = state === "out" || state === "choose" || asking;
  const [shown, setShown] = useState(asked);
  if (asked && !shown) setShown(true);
  /** What isn't connected here, and whoever is coming in will want before anything else. */
  const [missing, setMissing] = useState<Which[]>([]);
  /** They have just come in, and nobody has asked them what to call them. */
  const [names, setNames] = useState(false);
  useEffect(() => {
    if (state === "out" || state === "choose") setNames(true);
    if (state === "out" && MOODLE_ACCESS === "app")
      void Promise.all([moodleConnected(), source?.state().catch(() => null)]).then(([moodle, timetable]) => setMissing([...(moodle === false ? ["moodle" as const] : []), ...(timetable?.on === false ? ["timetable" as const] : [])]));
  }, [state]);
  const asks = names && name == null;
  const connecting = shown && (missing.length > 0 || asks) && state === "in";
  const waiting = state === "wait";
  useEffect(() => {
    if (!waiting) onReady();
  }, [waiting, onReady]);
  return (
    <>
      {(state === "in" || state === "ended" || state === "off") && !connecting && <div key={visit} inert={shown} className="contents">{children}</div>}
      {shown && <Login leaving={!asked && !connecting} missing={missing} asks={asks} onConnected={() => setMissing([])} onGone={() => setShown(false)} />}
    </>
  );
}
