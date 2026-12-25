"use client";

// System notifications while the app is open. A browser asks the person for permission. The
// desktop app has its own switch and the native side shows them, because its web view never
// answers that question. On Android the background worker does it all (MoodleWatch.kt), except
// telling how a submission ended, which only the app knows.

import { disk } from "./disk";
import { IS_ANDROID_APP, IS_APP, invoke } from "./native";
import { DEMO } from "./pulse/demoFlag.ts";

declare global {
  interface Window {
    AceNotices?: { ask?(): void; handin(tag: string, title: string, text: string): void };
  }
}

export type Permission = "default" | "granted" | "denied" | "unsupported";

const KEY = "ace-notices";
const DESKTOP_APP = IS_APP && !IS_ANDROID_APP;
const inBrowser = () => typeof window !== "undefined" && "Notification" in window;

/** Only the desktop app turns them off by itself; in a browser that is the browser's setting. */
export const CAN_TURN_OFF = DESKTOP_APP;

export function permission(): Permission {
  if (DESKTOP_APP) return disk.getItem(KEY) === "on" ? "granted" : "default";
  return inBrowser() ? (Notification.permission as Permission) : "unsupported";
}

/** `sample` is shown right away in the desktop app: it proves that this desktop shows them. */
export async function askPermission(sample: string): Promise<Permission> {
  if (!DESKTOP_APP) return inBrowser() ? ((await Notification.requestPermission()) as Permission) : "unsupported";
  try {
    await invoke("notice", { title: "Ace Taskboard", body: sample });
  } catch {
    return "unsupported";
  }
  disk.setItem(KEY, "on");
  return "granted";
}

/** On Android the watcher needs permission too. It's asked once Moodle or the timetable is connected, which is when there is something to tell. */
export function askOnPhone() {
  if (!DEMO) window.AceNotices?.ask?.();
}

export function turnOff(): Permission {
  disk.removeItem(KEY);
  return permission();
}

/** `tag` replaces an earlier notification about the same thing instead of piling up. The sample never sends any. */
export function notify(title: string, body = "", tag?: string) {
  if (DEMO || permission() !== "granted") return;
  if (DESKTOP_APP) {
    invoke("notice", { title, body }).catch(() => {});
    return;
  }
  try {
    new Notification(title, { body, tag, icon: "/icon.png" });
  } catch {
    // some browsers only allow them from a service worker
  }
}

/** How a submission ended, for whoever left the app while it was going up. */
export function notifyHandIn(title: string, body: string, tag: string) {
  if (IS_ANDROID_APP && !DEMO) window.AceNotices?.handin(tag, title, body);
  else notify(title, body, tag);
}
