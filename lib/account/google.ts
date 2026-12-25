"use client";

// Signing in with Google. It only allows it in a real browser, so the app opens it there and waits for
// it to come back: on a computer, to a port of its own (src-tauri/src/back.rs), and on a phone, with a
// link that belongs to the app (Back.kt). What comes back is a code that only this device can use,
// because the other half never left it.

import { GoTrueClient } from "@supabase/supabase-js";
import { disk } from "../disk.ts";
import { invoke, IS_ANDROID_APP, IS_APP } from "../native";
import { auth, CLOUD } from "../supabaseClient";
import { fromLink, GAVE_UP, newTrip, readBack, readTrip, type Trip } from "./trip.ts";

declare global {
  interface Window {
    AceBack?: { scheme(): string; take(): string };
  }
}

const KEY = "pulse.v1.google";
const TRIP = `${KEY}.trip`;
const HALF = `${KEY}-code-verifier`;

/** The website has no way back, and neither does an Android app from before this. */
export const CAN_GOOGLE = CLOUD && IS_APP && (!IS_ANDROID_APP || !!window.AceBack);

// Apart from the usual client, which reads the links of the emails in another way. Only its half of the
// code is written down, for when the phone closes the app meanwhile; the session goes to the other one.
const memory = new Map<string, string>();
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
let made: GoTrueClient | null = null;
const guide = () =>
  (made ??= new GoTrueClient({
    url: `${url}/auth/v1`,
    headers: { apikey: key!, Authorization: `Bearer ${key}` },
    flowType: "pkce",
    storageKey: KEY,
    autoRefreshToken: false,
    detectSessionInUrl: false,
    storage: {
      getItem: (k) => (k === HALF ? disk.getItem(k) : (memory.get(k) ?? null)),
      setItem: (k, value) => (k === HALF ? disk.setItem(k, value) : void memory.set(k, value)),
      removeItem: (k) => (k === HALF ? disk.removeItem(k) : void memory.delete(k)),
    },
  }));

function forget() {
  disk.removeItem(TRIP);
  disk.removeItem(HALF);
  memory.clear();
}

async function finish(query: string) {
  try {
    const { data, error } = await guide().exchangeCodeForSession(readBack(query));
    if (error) throw error;
    const { access_token, refresh_token } = data.session;
    const { error: no } = await auth.setSession({ access_token, refresh_token });
    if (no) throw no;
  } finally {
    forget();
  }
}

let giveUp: (() => void) | null = null;

/** The phone's way back: the app is opened with the link, and says so. */
const phoneBack = (trip: Trip) =>
  new Promise<string | null>((done) => {
    const look = () => {
      const query = fromLink(window.AceBack!.take(), trip);
      if (query) end(query);
    };
    const end = (query: string | null) => (window.removeEventListener("ace-back", look), (giveUp = null), done(query));
    window.addEventListener("ace-back", look);
    giveUp = () => end(null);
  });

/** Ends once they are in. Throws what went wrong, or GAVE_UP. */
export async function withGoogle() {
  giveUp?.(); // on a computer, opening the door again already ends the wait before
  const trip = newTrip(Date.now());
  const back = IS_ANDROID_APP ? `${window.AceBack!.scheme()}://entrar/${trip.id}` : `http://127.0.0.1:${await invoke<number>("back_open")}/entrar/${trip.id}`;
  const { data, error } = await guide().signInWithOAuth({ provider: "google", options: { redirectTo: back, skipBrowserRedirect: true, queryParams: { prompt: "select_account" } } });
  if (error) throw error;
  disk.setItem(TRIP, JSON.stringify(trip));
  const waited = IS_ANDROID_APP ? phoneBack(trip) : invoke<string | null>("back_wait", { trip: trip.id });
  try {
    await invoke("open_link", { url: data.url });
  } catch (e) {
    stopGoogle();
    throw e;
  }
  const query = await waited;
  if (!query) {
    // Another try may be on its way already: what it keeps isn't this one's to throw away.
    if (readTrip(disk.getItem(TRIP), Date.now())?.id === trip.id) forget();
    throw { code: GAVE_UP };
  }
  await finish(query);
}

export function stopGoogle() {
  giveUp?.();
  if (IS_APP && !IS_ANDROID_APP) void invoke("back_stop").catch(() => {});
}

/** The phone closed the app while they were in the browser, and it opened again with the answer. */
export async function resumeGoogle(): Promise<boolean> {
  if (!CAN_GOOGLE || !window.AceBack || giveUp) return false;
  const trip = readTrip(disk.getItem(TRIP), Date.now());
  const query = trip && fromLink(window.AceBack.take(), trip);
  if (!query) return false;
  await finish(query);
  return true;
}
