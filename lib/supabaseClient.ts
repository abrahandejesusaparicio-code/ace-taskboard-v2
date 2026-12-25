"use client";

import { createClient, GoTrueClient, type SupabaseClient } from "@supabase/supabase-js";
import { ALONE } from "./account/alone.ts";
import { onlySignedIn, passes } from "./account/guard.ts";
import { hasSession, SESSION, sessionDisk } from "./account/session";
import { deviceDb, fileDb } from "./localDb";
import { IS_APP } from "./native";
import { DEMO } from "./pulse/demoFlag.ts";
import { demoTables } from "./pulse/demo.ts";
import { BOARD } from "./pulse/storage.ts";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const setting = process.env.NEXT_PUBLIC_ACE_DATA;

/**
 * Where tasks, subjects and the schedule live.
 * - cloud: Supabase, shared between phone and computer. Only for who signs in (lib/account).
 * - file: the local development file. Production is never touched.
 * - device: only this device, without an account.
 * - demo: made-up data, apart from everything else.
 *
 * Grades are not here: they never leave the device (lib/pulse/storage.ts).
 */
export const DATA_MODE: "cloud" | "file" | "device" | "demo" = DEMO ? "demo" : setting === "local" ? "file" : setting === "device" || ALONE ? "device" : "cloud";

/** The app was built without the keys it needs, so everything stays on this device. */
export const CLOUD_MISSING = DATA_MODE === "cloud" && (!url || !anonKey);

/** The board is shared, and asks who it is for. */
export const CLOUD = DATA_MODE === "cloud" && !CLOUD_MISSING;

const { through, pass: passNow, owes } = passes(async () => (await auth.getSession()).data.session?.access_token ?? null);

/** What proves who is asking. null: nobody has signed in, or the session can't be renewed now. */
export const pass = async () => (CLOUD ? passNow() : null);

/** Signing in and out (lib/account), only for the shared board. It's apart so that the board never waits for it. */
export const auth = (CLOUD
  ? new GoTrueClient({ url: `${url}/auth/v1`, headers: { apikey: anonKey!, Authorization: `Bearer ${anonKey}` }, storage: sessionDisk, storageKey: SESSION, detectSessionInUrl: !IS_APP, fetch: through() })
  : null) as GoTrueClient;

export const supabase: SupabaseClient =
  DATA_MODE === "demo" ? (deviceDb("pulse.demo.tables", demoTables) as unknown as SupabaseClient)
  : DATA_MODE === "file" ? (fileDb as unknown as SupabaseClient)
  : !CLOUD ? (deviceDb(BOARD) as unknown as SupabaseClient)
  : createClient(url!, anonKey!, {
      accessToken: pass,
      global: { fetch: onlySignedIn(anonKey!, hasSession) },
      realtime: { params: { eventsPerSecond: 10 } },
    });

const unanswered = new Set<() => void>();
/** Told when the session is renewed at last, if the board had to go on without it. Returns how to stop. */
export function onRenewed(read: () => void) {
  unanswered.add(read);
  return () => void unanswered.delete(read);
}

if (CLOUD)
  auth.onAuthStateChange((event, session) => {
    // The connection for live changes keeps the pass it was given, so each new one is handed over.
    if (event !== "INITIAL_SESSION") void supabase.realtime.setAuth(session?.access_token);
    if (event === "TOKEN_REFRESHED" && owes()) for (const read of unanswered) read();
  });
