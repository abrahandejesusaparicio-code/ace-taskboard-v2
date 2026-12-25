"use client";

import { invoke, IS_APP } from "./native";
import { CLOUD, DATA_MODE, pass } from "./supabaseClient";

async function toBase64(file: Blob) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Whether this board can have a PDF read: the AI belongs to the board's owner, so it needs an account. */
export const READS_PDF = CLOUD || DATA_MODE === "file";

const signed = (who: string | null): HeadersInit => (who ? { authorization: `Bearer ${who}` } : {});

/** The website's server brings Moodle's tasks to the board. */
export const syncOnServer = async () => fetch("/api/moodle/sync", { method: "POST", headers: signed(await pass()) });

/**
 * POST a form to one of the board's /api routes: same-origin on the web, via Rust in the app. The
 * session goes along, because the server reads nothing for someone it doesn't know (lib/server/owner.ts).
 */
export async function apiPost(path: string, body: FormData): Promise<Response> {
  const who = await pass();
  if (!IS_APP) return fetch(path, { method: "POST", body, headers: signed(who) });
  const fields: [string, string][] = [];
  let file: { field: string; filename: string; mime: string; base64: string } | null = null;
  for (const [k, v] of body.entries()) {
    if (typeof v === "string") fields.push([k, v]);
    else file = { field: k, filename: v.name || "file", mime: v.type || "application/octet-stream", base64: await toBase64(v) };
  }
  try {
    const r = await invoke<{ status: number; body: string }>("backend_post", { path, fields, file, proof: who });
    return new Response(r.body, { status: r.status, headers: { "content-type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), { status: 502, headers: { "content-type": "application/json" } });
  }
}
