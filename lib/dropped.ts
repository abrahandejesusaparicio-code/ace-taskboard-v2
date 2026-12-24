"use client";

// Files dragged onto the window. In the browser the page gets them. The web view of the desktop
// app doesn't hand them over, so there it is the native side that says which ones they are
// (src-tauri/src/dropped.rs), and each one is asked for by its number.

import { useEffect, useRef, useState } from "react";
import { invoke, IS_ANDROID_APP, IS_APP } from "./native";

/** One that only the native side can read. Its name and its size are where a File has them. */
export interface Dropped {
  dropped: number;
  name: string;
  size: number;
  lastModified: number;
}
export type AnyFile = File | Dropped;

/** With what it has inside, when it is this page that reads it. */
export async function whole(f: AnyFile): Promise<File> {
  if (f instanceof File) return f;
  return new File([await invoke<ArrayBuffer>("dropped_read", { which: f.dropped })], f.name, { lastModified: f.lastModified });
}

interface Taker {
  take(files: AnyFile[]): void;
  over(is: boolean): void;
}
/** Who waits for files. The last one is on top of the screen. */
const takers: Taker[] = [];
const top = () => takers.at(-1) ?? null;
let under: Taker | null = null;
function hover(taker: Taker | null) {
  if (taker === under) return;
  under?.over(false);
  under = taker;
  under?.over(true);
}

/** While this is on screen, what is dropped anywhere on the window is for it. Says if something is over it now. */
export function useDrop(take: (files: AnyFile[]) => void, on = true): boolean {
  const [over, setOver] = useState(false);
  const latest = useRef(take);
  latest.current = take;
  useEffect(() => {
    if (!on) return;
    const me: Taker = { take: (files) => latest.current(files), over: setOver };
    takers.push(me);
    return () => {
      takers.splice(takers.indexOf(me), 1);
      if (under === me) hover(null);
    };
  }, [on]);
  return over;
}

const NATIVE = IS_APP && !IS_ANDROID_APP;

/** Listens to the whole window. A file nobody waits for is refused: left alone, it would take the app's place. */
export function catchFiles() {
  let leaving: ReturnType<typeof setTimeout>;
  // For that web view, a file is a link.
  const brings = (e: DragEvent) => !!e.dataTransfer && (e.dataTransfer.types.includes("Files") || (NATIVE && e.dataTransfer.types.includes("text/uri-list")));
  const drag = (e: DragEvent) => {
    if (!brings(e)) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = top() ? "copy" : "none";
    if (NATIVE) return;
    hover(top());
    // Leaving is told for every element on the way, so it is over when nothing moves any more.
    clearTimeout(leaving);
    leaving = setTimeout(() => hover(null), 180);
  };
  const drop = (e: DragEvent) => {
    if (!brings(e)) return;
    e.preventDefault();
    if (NATIVE) return;
    hover(null);
    const files = [...e.dataTransfer!.files];
    if (files.length) top()?.take(files);
  };
  window.addEventListener("dragover", drag);
  window.addEventListener("drop", drop);

  let stop = () => {};
  let gone = false;
  if (NATIVE) {
    import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen<{ over?: boolean; files?: Dropped[] }>("drag", ({ payload: { over, files } }) => {
          hover(over ? top() : null);
          if (files?.length) top()?.take(files);
        }),
      )
      .then((end) => (gone ? end() : (stop = end)), () => {});
  }
  return () => {
    gone = true;
    stop();
    clearTimeout(leaving);
    window.removeEventListener("dragover", drag);
    window.removeEventListener("drop", drop);
  };
}
