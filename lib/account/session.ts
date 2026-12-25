"use client";

// Where this device keeps the session: in the apps, a file that only they can read
// (src-tauri/src/session.rs); on the website, the browser's own storage. The password is never kept.

import { invoke, IS_APP } from "../native";
import { atHand } from "./guard.ts";

export const SESSION = "pulse.v1.session";

let there = false;
/** Someone signed in on this device, whether or not the session can be renewed now. */
export const hasSession = () => there;

const file = {
  read: () => invoke<string | null>("session_read"),
  write: (text: string | null) => invoke<void>("session_write", { text }),
};
const browser = {
  read: async () => window.localStorage.getItem(SESSION),
  write: async (text: string | null) => (text == null ? window.localStorage.removeItem(SESSION) : window.localStorage.setItem(SESSION, text)),
};
const place = IS_APP ? atHand(file) : browser;

/** What the library asks for. It has other keys too, for ways of signing in that aren't used here. */
export const sessionDisk = {
  async getItem(key: string) {
    if (key !== SESSION) return null;
    const text = await place.read().catch(() => null);
    there = text != null;
    return text;
  },
  async setItem(key: string, value: string) {
    if (key !== SESSION) return;
    there = true;
    await place.write(value);
  },
  async removeItem(key: string) {
    if (key !== SESSION) return;
    there = false;
    await place.write(null);
  },
};
