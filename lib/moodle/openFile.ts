"use client";

// Opening, saving and showing the files that live in Moodle. The app does it on the Rust side
// (src-tauri/src/files.rs), where the session is; in development, the local server does.

import { invoke, IS_ANDROID_APP, IS_APP } from "../native";
import { isMoodleFile, type RemoteFile } from "./files.ts";

declare global {
  interface Window {
    /** Files.kt, only in the Android app. */
    AceFiles?: { open(path: string): boolean; openWaiting(path: string): boolean; mayInstall(): boolean; askToInstall(): void; install(name: string): boolean };
  }
}

/** The phone has no app for this kind of file. */
export class NoAppError extends Error {}

const ask = ({ url, name, at }: RemoteFile) => ({ file: { url, name, at } });
const local = ({ url, name }: RemoteFile, save?: boolean) => `/api/moodle/file?${new URLSearchParams({ url, name, ...(save && { save: "1" }) })}`;
const go = (href: string) => Object.assign(document.createElement("a"), { href, target: "_blank", rel: "noopener noreferrer" }).click();
const said = (e: unknown) => {
  throw e instanceof Error ? e : new Error(String(e));
};

/** Shows it with the app the computer or the phone has for that kind of file. */
export async function openFile(f: RemoteFile): Promise<void> {
  // A teacher can attach something from another site: that is a page like any other.
  if (!isMoodleFile(f.url)) return IS_APP ? invoke<void>("open_link", { url: f.url }).catch(said) : go(f.url);
  if (!IS_APP) return go(local(f));
  const copy = await invoke<string | null>("moodle_open", ask(f)).catch(said);
  if (IS_ANDROID_APP && copy != null && !window.AceFiles?.open(copy)) throw new NoAppError(f.name);
}

/** Keeps a copy wherever the student says. false when they change their mind. */
export async function saveFile(f: RemoteFile): Promise<boolean> {
  if (IS_APP) return (await invoke<string | null>("moodle_save", ask(f)).catch(said)) != null;
  go(local(f, true));
  return true;
}

/** An address the page can show. Release it with URL.revokeObjectURL. */
export async function pictureOf(f: RemoteFile): Promise<string> {
  if (!IS_APP) {
    const res = await fetch(local(f));
    if (!res.ok) throw new Error(await res.text());
    return URL.createObjectURL(await res.blob());
  }
  return URL.createObjectURL(new Blob([await invoke<ArrayBuffer>("moodle_picture", ask(f)).catch(said)]));
}

/** Drops the copies this device keeps. They are still in Moodle. */
export const forgetFiles = () => (IS_APP ? invoke<void>("moodle_forget_files").catch(() => {}) : Promise.resolve());
