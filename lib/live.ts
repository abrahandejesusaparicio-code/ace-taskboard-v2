"use client";

// Keeping a part of the board up to date: read now, when it changes somewhere else, and when the
// connection or the app itself comes back, because what changed in the meantime was missed.

import { CLOUD, onRenewed, supabase } from "./supabaseClient";

/** Reconnecting this soon after a read doesn't need another one. */
const RECENT = 3000;
/** A phone that slept this long may have lost the connection for live changes without noticing yet. */
const SLEPT = 30_000;

/** `quietUntil`: what was just written here comes back as a change, and reading it again would flicker. */
export function follow(name: string, tables: string[], read: () => unknown, quietUntil = { current: 0 }) {
  let at = 0;
  const now = () => {
    at = Date.now();
    void read();
  };
  let channel: ReturnType<typeof supabase.channel> | null = null;
  let on = true;
  const listen = () => {
    if (!on) return;
    channel = supabase.channel(name);
    for (const table of tables) channel.on("postgres_changes", { event: "*", schema: "public", table }, () => void (Date.now() >= quietUntil.current && now()));
    channel.subscribe((state) => void (state === "SUBSCRIBED" && Date.now() - at > RECENT && now()));
  };
  now();
  // The server settles who is listening when they join: before that is known, it would tell nobody anything.
  if (CLOUD) void supabase.realtime.setAuth().then(listen);
  else listen();

  const back = () => void (document.visibilityState === "visible" && Date.now() - at > SLEPT && now());
  window.addEventListener("online", now);
  document.addEventListener("visibilitychange", back);
  const stop = onRenewed(now);
  return () => {
    on = false;
    if (channel) void supabase.removeChannel(channel);
    window.removeEventListener("online", now);
    document.removeEventListener("visibilitychange", back);
    stop();
  };
}
