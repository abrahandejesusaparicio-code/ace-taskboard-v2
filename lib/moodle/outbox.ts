"use client";

// The files the student chose for an assignment and hasn't sent yet. In the app they wait in
// a private folder of the device, so closing it doesn't lose them (src-tauri/src/handin.rs).
// In development and with the sample data they only live in this page.

import { invoke, IS_ANDROID_APP, IS_APP } from "../native";
import { DEMO } from "../pulse/demoFlag.ts";
import { moodleName, type RemoteFile } from "./files.ts";
import type { Hands, LocalFile } from "./handIn.ts";
import { NoAppError } from "./openFile.ts";

export type Waiting = Record<number, LocalFile[]>;

interface Outbox {
  list(): Promise<Waiting>;
  /** Copies a file here. One with the same name is replaced. */
  add(cmid: number, file: File, name: string, told: (part: number) => void): Promise<LocalFile>;
  remove(cmid: number, name: string): Promise<void>;
  /** One assignment's, or all of them. */
  clear(cmid?: number): Promise<void>;
  open(cmid: number, name: string): Promise<void>;
  upload(cmid: number): Hands["upload"];
  stop(): void;
}

const fail = (e: unknown) => {
  throw e instanceof Error ? e : new Error(String(e));
};

// ───────────────────────────────────────────────────────────── in the app

/** Commands take text, so a file crosses in pieces. A multiple of 3, to join them in base64 without padding. */
const PIECE = 768 * 1024;

const base64 = (part: Blob) =>
  new Promise<string>((done, no) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result).replace(/^[^,]*,/, ""));
    reader.onerror = () => no(reader.error ?? new Error("No se pudo leer el archivo."));
    reader.readAsDataURL(part);
  });

const device: Outbox = {
  list: async () => Object.fromEntries(await invoke<[number, LocalFile[]][]>("outbox_list").catch(fail)),
  async add(cmid, file, name, told) {
    let from = 0;
    for (;;) {
      const part = file.slice(from, from + PIECE);
      const last = from + part.size >= file.size;
      const done = await invoke<LocalFile | null>("outbox_add", { piece: { cmid, name, from, base64: part.size ? await base64(part) : "", last } }).catch(fail);
      from += part.size;
      told(file.size ? from / file.size : 1);
      if (last) return done!;
    }
  },
  remove: (cmid, name) => invoke<void>("outbox_remove", { cmid, name }).catch(fail),
  clear: (cmid) => invoke<void>("outbox_clear", { cmid: cmid ?? null }).catch(fail),
  async open(cmid, name) {
    const path = await invoke<string | null>("outbox_open", { cmid, name }).catch(fail);
    if (IS_ANDROID_APP && path != null && !window.AceFiles?.openWaiting(path)) throw new NoAppError(name);
  },
  upload: (cmid) => async (f, area, told) => {
    const { Channel } = await import("@tauri-apps/api/core");
    const channel = new Channel<number>();
    channel.onmessage = told;
    const from = "url" in f ? { moodle: { file: { url: f.url, name: f.name, at: f.at }, folder: f.folder } } : { waiting: { cmid, name: f.name } };
    return invoke<{ area: number; name: string; bytes: number }>("moodle_upload", { from, area, told: channel }).catch(fail);
  },
  stop: () => void invoke("moodle_upload_stop").catch(() => {}),
};

// ───────────────────────────────────────────────────────────── in this page

const kept = new Map<number, Map<string, File>>();
const about = (name: string, f: File): LocalFile => ({ name, bytes: f.size, at: f.lastModified });
let sending: XMLHttpRequest | null = null;

const page: Outbox = {
  list: async () => Object.fromEntries([...kept].map(([cmid, files]) => [cmid, [...files].map(([name, f]) => about(name, f))])),
  async add(cmid, file, name, told) {
    const files = kept.get(cmid) ?? new Map<string, File>();
    kept.set(cmid, files.set(name, file));
    told(1);
    return about(name, file);
  },
  remove: async (cmid, name) => void kept.get(cmid)?.delete(name),
  clear: async (cmid) => void (cmid == null ? kept.clear() : kept.delete(cmid)),
  async open(cmid, name) {
    const file = kept.get(cmid)?.get(name);
    if (!file) return;
    const url = URL.createObjectURL(file);
    Object.assign(document.createElement("a"), { href: url, target: "_blank", rel: "noopener" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },
  upload: (cmid) => async (f: RemoteFile | LocalFile, area, told) => {
    const body = "url" in f ? await (await fetch(`/api/moodle/file?${new URLSearchParams({ url: f.url, name: f.name })}`)).blob() : kept.get(cmid)?.get(f.name);
    if (!body) throw new Error("Ese archivo ya no está en este dispositivo.");
    return new Promise((done, no) => {
      // Not fetch: only this one says how much has gone up.
      const x = (sending = new XMLHttpRequest());
      x.open("POST", `/api/moodle/upload?${new URLSearchParams({ name: f.name, folder: "folder" in f ? f.folder : "/", area: String(area) })}`);
      x.setRequestHeader("content-type", "application/octet-stream");
      x.upload.onprogress = (e) => told(e.loaded);
      x.onload = () => {
        const { data, error } = JSON.parse(x.responseText || "{}");
        if (data) done(data);
        else no(new Error(error ?? "Moodle respondió algo inesperado."));
      };
      x.onerror = () => no(new Error("No se pudo conectar a Moodle."));
      x.onabort = () => no(new Error("Se detuvo la subida."));
      x.send(body);
    });
  },
  stop: () => sending?.abort(),
};

export const outbox: Outbox = IS_APP && !DEMO ? device : page;

/** The names files will wait under: as Moodle will call them, and without repeating inside one choice. */
export function namesFor(files: Pick<File, "name">[]): string[] {
  const used = new Set<string>();
  return files.map(({ name }) => {
    // The same as safe_name in src-tauri/src/files.rs: no dots in front, nothing that can't be seen.
    const clean = moodleName(name).replace(/[\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, "").replace(/[*?]/g, "_").replace(/^[. ]+|[. ]+$/g, "") || "archivo";
    const dot = clean.lastIndexOf(".");
    const [stem, end] = dot > 0 ? [clean.slice(0, dot), clean.slice(dot)] : [clean, ""];
    let out = clean;
    for (let n = 2; used.has(out); n++) out = `${stem} (${n})${end}`;
    used.add(out);
    return out;
  });
}
