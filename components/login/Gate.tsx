"use client";

// Whose board opens: the app for whoever has signed in or needs no account, the sign-in page for
// anyone else. That page also asks what to call them and connects what fills the board, whatever of it
// is missing on this device. Someone the board's owner hasn't let in yet waits there. It stays until it has finished leaving, with the app already loading under it.

import { useCallback, useEffect, useState, type ReactNode } from "react";
import source from "@official";
import { useAccount } from "@/lib/account/account";
import { useAskPlace, usePlace } from "@/lib/account/place";
import { MOODLE_ACCESS, moodleConnected } from "@/lib/moodle/transport.ts";
import { usePrefs } from "@/lib/prefs";
import type { Which } from "./Connect";
import Login from "./Login";

/** `onReady` tells that there is something to look at, so the entry animation can give way. */
export function Gate({ children, onReady }: { children: ReactNode; onReady: () => void }) {
  const { state, asking, visit } = useAccount();
  const { name } = usePrefs();
  const place = usePlace();
  /** The visit whose place has been asked about. Without an answer they go on: the database holds the door. */
  const [answered, setAnswered] = useState(-1);
  useAskPlace(useCallback(() => setAnswered(visit), [visit]));
  const outside = state === "in" && !!place && place.status !== "in";
  const asked = state === "out" || state === "choose" || asking || outside;
  const [shown, setShown] = useState(asked);
  if (asked && !shown) setShown(true);
  /** What isn't connected here, and whoever is coming in will want before anything else. */
  const [missing, setMissing] = useState<Which[]>([]);
  /** They have just come in, and nobody has asked them what to call them. */
  const [names, setNames] = useState(false);
  useEffect(() => {
    if (state === "out" || state === "choose" || outside) setNames(true);
    if ((state === "out" || outside) && MOODLE_ACCESS === "app")
      void Promise.all([moodleConnected(), source?.state().catch(() => null)]).then(([moodle, timetable]) => setMissing([...(moodle === false ? ["moodle" as const] : []), ...(timetable?.on === false ? ["timetable" as const] : [])]));
  }, [state, outside]);
  const asks = names && name == null;
  /** They have just signed in, and nobody has said yet whether they can come in. */
  const knocking = shown && state === "in" && !place && answered !== visit;
  const connecting = shown && (missing.length > 0 || asks) && state === "in" && !outside && !knocking;
  const held = outside || knocking || connecting;
  const waiting = state === "wait";
  useEffect(() => {
    if (!waiting) onReady();
  }, [waiting, onReady]);
  return (
    <>
      {(state === "in" || state === "ended" || state === "off") && !held && <div key={visit} inert={shown} className="contents">{children}</div>}
      {shown && <Login leaving={!asked && !held} outside={outside ? place!.status : null} missing={missing} asks={asks} onConnected={() => setMissing([])} onGone={() => setShown(false)} />}
    </>
  );
}
