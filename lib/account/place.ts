"use client";

// Whether the board's owner let this account in (supabase/pending/people.sql). The database is who
// decides: here it's only known what to show. A board without that script takes whoever has an account.

import { useEffect, useSyncExternalStore } from "react";
import { disk } from "../disk.ts";
import { CLOUD, supabase } from "../supabaseClient";
import { useAccount, whose } from "./account";
import { readPlace, type Place } from "./people.ts";

const KEY = "pulse.v1.place";
const SOON = 15_000;
const LATER = 10 * 60_000;

let now: { id: string; place: Place } | null = null;
const listeners = new Set<() => void>();

const kept = (id: string) => {
  if (now?.id === id) return now.place;
  try {
    const was = JSON.parse(disk.getItem(KEY) ?? "null") as { id: string; place: Place } | null;
    if (was?.id === id) return (now = was).place;
  } catch {
    // unreadable: it's asked again
  }
  return null;
};

/** null: nobody could answer, and nothing was known. */
export async function askPlace(): Promise<Place | null> {
  const id = whose();
  if (!CLOUD || !id) return null;
  const { data, error } = await supabase.rpc("my_place");
  const place = readPlace(data, error);
  if (!place || whose() !== id) return kept(id);
  if (JSON.stringify(place) !== JSON.stringify(kept(id))) {
    now = { id, place };
    try {
      disk.setItem(KEY, JSON.stringify(now));
    } catch {
      // no room: it's asked again next time
    }
    listeners.forEach((told) => told());
  }
  return place;
}

export const usePlace = () =>
  useSyncExternalStore(
    (told) => (listeners.add(told), () => void listeners.delete(told)),
    () => (CLOUD ? kept(whose()) : null),
    () => null,
  );

/** Asks on coming in, on coming back to the app, and now and then: often while they wait at the door. */
export function useAskPlace(onAnswer: () => void) {
  const { state, visit } = useAccount();
  const out = usePlace()?.status;
  const at = state === "in" && CLOUD;
  useEffect(() => {
    if (!at) return;
    const ask = () => void askPlace().then(onAnswer, onAnswer);
    const seen = () => document.visibilityState === "visible" && ask();
    ask();
    const timer = setInterval(seen, out && out !== "in" ? SOON : LATER);
    document.addEventListener("visibilitychange", seen);
    return () => (clearInterval(timer), document.removeEventListener("visibilitychange", seen));
  }, [at, visit, out, onAnswer]);
}
