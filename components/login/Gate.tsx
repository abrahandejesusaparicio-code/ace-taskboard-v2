"use client";

// Whose board opens: the app for whoever has signed in or needs no account, the sign-in page for
// anyone else. That page also asks what to call them and connects Moodle the first time, and it stays
// until it has finished leaving, with the app already loading under it.

import { useEffect, useState, type ReactNode } from "react";
import { useAccount } from "@/lib/account/account";
import { MOODLE_ACCESS, moodleConnected } from "@/lib/moodle/transport.ts";
import { usePrefs } from "@/lib/prefs";
import Login from "./Login";

/** `onReady` tells that there is something to look at, so the entry animation can give way. */
export function Gate({ children, onReady }: { children: ReactNode; onReady: () => void }) {
  const { state, asking, visit } = useAccount();
  const { name } = usePrefs();
  const asked = state === "out" || state === "choose" || asking;
  const [shown, setShown] = useState(asked);
  if (asked && !shown) setShown(true);
  /** Moodle isn't connected here, and whoever is coming in will want it before anything else. */
  const [connects, setConnects] = useState(false);
  /** They have just come in, and nobody has asked them what to call them. */
  const [names, setNames] = useState(false);
  useEffect(() => {
    if (state === "out" || state === "choose") setNames(true);
    if (state === "out" && MOODLE_ACCESS === "app") void moodleConnected().then((on) => setConnects(on === false));
  }, [state]);
  const asks = names && name == null;
  const connecting = shown && (connects || asks) && state === "in";
  const waiting = state === "wait";
  useEffect(() => {
    if (!waiting) onReady();
  }, [waiting, onReady]);
  return (
    <>
      {(state === "in" || state === "ended" || state === "off") && !connecting && <div key={visit} inert={shown} className="contents">{children}</div>}
      {shown && <Login leaving={!asked && !connecting} connects={connects} asks={asks} onConnected={() => setConnects(false)} onGone={() => setShown(false)} />}
    </>
  );
}
