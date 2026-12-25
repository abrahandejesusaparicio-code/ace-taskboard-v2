"use client";

// New versions of the app. The native side looks for them, checks who signed them and puts them in
// their place (src-tauri/src/update.rs), and on Android the phone has the last word. The website is
// always the last version, so it has nothing to look for.

import { useSyncExternalStore } from "react";
import { invoke, IS_APP } from "./native";

export const VERSION = process.env.NEXT_PUBLIC_ACE_VERSION ?? "";

export interface Newer {
  version: string;
  /** By language. */
  news: Record<string, string[]>;
  bytes: number;
}

export interface Update {
  newer: Newer | null;
  /** "allow": Android has to be told that this app may install. "confirm": the phone is asking. */
  step: "none" | "looking" | "getting" | "allow" | "confirm" | "restarting";
  /** How many bytes have come. */
  came: number;
  wrong: string | null;
  open: boolean;
  /** Not now: it isn't offered again until the app is opened another time. */
  later: boolean;
  /** Something is on its way to Moodle, and starting again would cut it. */
  held: boolean;
}

let update: Update = { newer: null, step: "none", came: 0, wrong: null, open: false, later: false, held: false };
const heard = new Set<() => void>();
const set = (some: Partial<Update>) => {
  update = { ...update, ...some };
  for (const tell of heard) tell();
};
export const useUpdate = () =>
  useSyncExternalStore(
    (changed) => (heard.add(changed), () => void heard.delete(changed)),
    () => update,
    () => update,
  );

export const hold = (held: boolean) => void (held !== update.held && set({ held }));
export const showUpdate = () => set({ open: true, wrong: null });
export const notNow = () => set({ open: false, later: true });

let looked = 0;
const AGAIN = 6 * 60 * 60 * 1000;

/** Whether there is one. When somebody `asked`, they also hear that it couldn't be known. */
export async function look(asked = false): Promise<boolean> {
  if (!IS_APP || update.step !== "none" || (!asked && Date.now() - looked < AGAIN)) return !!update.newer;
  if (asked) set({ step: "looking" });
  try {
    const newer = await invoke<Newer | null>("update_look");
    looked = Date.now();
    // Someone may have started installing the one that was already there.
    if (update.step === "none" || update.step === "looking") set({ newer, step: "none", later: update.later && !asked });
    return !!newer;
  } catch (e) {
    if (asked) set({ step: "none" });
    if (asked) throw new Error(String(e));
    return false;
  }
}

/** What Android has to install, once it is here. */
let file: string | null = null;
let stopped = false;

/** Downloads it and starts again as the new version. */
export async function install() {
  if (!update.newer || update.held || update.step !== "none") return;
  stopped = false;
  set({ open: true, step: "getting", came: 0, wrong: null });
  try {
    const { Channel } = await import("@tauri-apps/api/core");
    const told = new Channel<number>();
    told.onmessage = (came) => update.step === "getting" && set({ came });
    file = await invoke<string | null>("update_get", { told });
    // Stopped too late: it is already in its place, for the next time the app is opened.
    if (stopped) return set({ step: "none", open: false, newer: null });
    if (file != null) return confirm();
    set({ step: "restarting" });
    await invoke("update_restart");
  } catch (e) {
    set(stopped ? { step: "none", open: false } : { step: "none", wrong: String(e) });
  }
}

/** The phone installs it, if it already knows that this app may ask for that. */
export function confirm() {
  if (!file || !window.AceFiles) return;
  if (!window.AceFiles.mayInstall()) return set({ step: "allow" });
  set({ step: "confirm" });
  window.AceFiles.install(file);
}

export const allow = () => window.AceFiles?.askToInstall();

/** Closing the sheet: what is coming stops, and what is done stays offered. */
export function close() {
  if (update.step === "restarting") return;
  if (update.step === "getting") {
    stopped = true;
    void invoke("update_stop").catch(() => {});
    return;
  }
  set({ open: false, step: "none" });
}

/** Looks every so often while the app is open, and goes on after the phone's permission. */
export function watchVersions() {
  if (!IS_APP) return;
  const first = setTimeout(look, 4000); // once the entry animation is over
  const back = () => {
    if (document.visibilityState !== "visible") return;
    if (update.step === "allow" && window.AceFiles?.mayInstall()) confirm();
    else void look();
  };
  document.addEventListener("visibilitychange", back);
  return () => {
    clearTimeout(first);
    document.removeEventListener("visibilitychange", back);
  };
}
