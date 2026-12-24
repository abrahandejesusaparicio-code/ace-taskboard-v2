"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { deviceDb, fileDb } from "./localDb";
import { DEMO } from "./pulse/demoFlag.ts";
import { demoTables } from "./pulse/demo.ts";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const setting = process.env.NEXT_PUBLIC_ACE_DATA;

/**
 * Where tasks, subjects and the schedule live.
 * - cloud: Supabase, shared between phone and computer.
 * - file: the local development file. Production is never touched.
 * - device: only this device.
 * - demo: made-up data, apart from everything else.
 *
 * Grades are not here: they never leave the device (lib/pulse/storage.ts).
 */
export const DATA_MODE: "cloud" | "file" | "device" | "demo" = DEMO ? "demo" : setting === "local" ? "file" : setting === "device" ? "device" : "cloud";

/** The app was built without the keys it needs. Shown in the interface instead of crashing it. */
export const CLOUD_MISSING = DATA_MODE === "cloud" && (!url || !anonKey);

export const supabase: SupabaseClient =
  DATA_MODE === "demo" ? (deviceDb("pulse.demo.tables", demoTables) as unknown as SupabaseClient)
  : DATA_MODE === "file" ? (fileDb as unknown as SupabaseClient)
  : DATA_MODE === "device" || CLOUD_MISSING ? (deviceDb("pulse.v1.tables") as unknown as SupabaseClient)
  : createClient(url!, anonKey!, { realtime: { params: { eventsPerSecond: 10 } } });
