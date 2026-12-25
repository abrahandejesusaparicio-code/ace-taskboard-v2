"use client";

import { disk } from "./disk";
import { DATA_MODE } from "./supabaseClient";

// The last good copy of the shared tables, on this device: the app opens at once, and
// without internet it still shows what it knew.

const key = (name: string) => `pulse.v1.cache.${name}`;

export function lastCopy<T>(name: string): T | null {
  if (DATA_MODE !== "cloud" || typeof window === "undefined") return null;
  try {
    return JSON.parse(disk.getItem(key(name)) ?? "null") as T | null;
  } catch {
    return null;
  }
}

export function keepCopy(name: string, value: unknown) {
  if (DATA_MODE !== "cloud") return;
  try {
    disk.setItem(key(name), JSON.stringify(value));
  } catch {
    // no room: next time it starts from the network
  }
}

/** Another person's board, or one that was signed out of, doesn't stay on the device. */
export function dropCopies() {
  for (const k of disk.keys()) if (k.startsWith(key(""))) disk.removeItem(k);
}
