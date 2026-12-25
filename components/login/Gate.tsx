"use client";

// Whose board opens: the app for whoever has signed in or needs no account, the sign-in page for
// anyone else. That page also connects Moodle the first time, and it stays until it has finished
// leaving, with the app already loading under it.

import { useEffect, useState, type ReactNode } from "react";
import { useAccount } from "@/lib/account/account";
import { MOODLE_ACCESS, moodleConnected } from "@/lib/moodle/transport.ts";
import Login from "./Login";

/** `onReady` tells that there is something to look at, so the entry animation can give way. */
export function Gate({ children, onReady }: { children: ReactNode; onReady: () => void }) {
  const { state, asking, visit } = useAccount();
  const asked = state === "out" || state === "choose" || asking;
  const [shown, setShown] = useState(asked);
  if (asked && !shown) setShown(true);
  /** Moodle isn't connected here, and whoever is coming in will want it before anything else. */
  const [connects, setConnects] = useState(false);
  useEffect(() => {
    if (state === "out" && MOODLE_ACCESS === "app") void moodleConnected().then((on) => setConnects(on === false));
  }, [state]);
  const connecting = shown && connects && state === "in";
  const waiting = state === "wait";
  useEffect(() => {
    if (!waiting) onReady();
  }, [waiting, onReady]);
  return (
    <>
      {(state === "in" || state === "ended" || state === "off") && !connecting && <div key={visit} inert={shown} className="contents">{children}</div>}
      {shown && <Login leaving={!asked && !connecting} connects={connects} onConnected={() => setConnects(false)} onGone={() => setShown(false)} />}
    </>
  );
}
