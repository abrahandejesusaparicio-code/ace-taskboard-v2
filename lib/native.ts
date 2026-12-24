"use client";

// The native app (Tauri) vs the plain website. In the app, network work that a
// browser can't do (ULatina's Moodle, the AI backend across origins) goes through
// Rust commands; the website keeps using its own /api routes.

export const IS_APP = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
export const IS_ANDROID_APP = IS_APP && /Android/i.test(navigator.userAgent);

export async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

async function toBase64(file: Blob) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** POST a form to one of the board's /api routes: same-origin on the web, via Rust in the app. */
export async function apiPost(path: string, body: FormData): Promise<Response> {
  if (!IS_APP) return fetch(path, { method: "POST", body });
  const fields: [string, string][] = [];
  let file: { field: string; filename: string; mime: string; base64: string } | null = null;
  for (const [k, v] of body.entries()) {
    if (typeof v === "string") fields.push([k, v]);
    else file = { field: k, filename: v.name || "file", mime: v.type || "application/octet-stream", base64: await toBase64(v) };
  }
  try {
    const r = await invoke<{ status: number; body: string }>("backend_post", { path, fields, file });
    return new Response(r.body, { status: r.status, headers: { "content-type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), { status: 502, headers: { "content-type": "application/json" } });
  }
}

/** What the Android app offers to the page: src-tauri/gen/android/…/MainActivity.kt. */
declare global {
  interface Window {
    AceBars?: { size(): string; dark(on: boolean): void };
  }
}

/** Room for the phone's own bars and camera hole. Older Android web engines answer 0 to env(safe-area-inset-*). */
export function followSystemBars() {
  const bars = window.AceBars;
  if (!bars) return;
  const apply = () => {
    const sizes = bars.size().split(",");
    ["top", "right", "bottom", "left"].forEach((side, i) => document.documentElement.style.setProperty(`--bar-${side}`, `${sizes[i]}px`));
  };
  apply();
  window.addEventListener("ace-bars", apply);
  return () => window.removeEventListener("ace-bars", apply);
}

/** So the app opens next time in the color it was left in. On the phone, the icons of the system bars follow it too. */
export function tellTheme(dark: boolean) {
  if (window.AceBars) window.AceBars.dark(dark);
  else if (IS_APP) invoke("look", { dark }).catch(() => {});
}

/** Other sites open in the browser: left alone, the web view ignores the link or replaces the app with it. */
export function openLinksOutside() {
  if (!IS_APP) return;
  const click = (e: MouseEvent) => {
    const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[target=_blank]") : null;
    if (!link || !/^https?:/.test(link.href)) return;
    e.preventDefault();
    invoke("open_link", { url: link.href }).catch(() => {});
  };
  document.addEventListener("click", click);
  return () => document.removeEventListener("click", click);
}
