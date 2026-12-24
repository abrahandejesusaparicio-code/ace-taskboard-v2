// Read-only Gmail access for the sorter (scope gmail.readonly: it can't send,
// delete or label). Credentials live outside the repo in ~/.config/ace-sorter/:
//   client_secret.json  — the "Desktop app" OAuth client from Google Cloud
//   token.json          — written by `node scripts/gmail-login.ts`

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Email } from "./moodle.ts";

export const CONFIG_DIR = process.env.ACE_SORTER_CONFIG ?? path.join(os.homedir(), ".config", "ace-sorter");
export const SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const TOKEN = path.join(CONFIG_DIR, "token.json");
const API = "https://gmail.googleapis.com/gmail/v1/users/me";

interface Client {
  client_id: string;
  client_secret: string;
}

export function loadClient(): Client {
  const raw = JSON.parse(readFileSync(path.join(CONFIG_DIR, "client_secret.json"), "utf8"));
  const c = raw.installed ?? raw.web;
  if (!c?.client_id) throw new Error("client_secret.json no parece un cliente OAuth de Google");
  return { client_id: c.client_id, client_secret: c.client_secret };
}

export function saveToken(token: unknown) {
  mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  writeFileSync(TOKEN, JSON.stringify(token, null, 1), { mode: 0o600 });
}

async function accessToken(): Promise<string> {
  let token: { access_token: string; refresh_token: string; expires_at: number };
  try {
    token = JSON.parse(readFileSync(TOKEN, "utf8"));
  } catch {
    throw new Error(`No hay sesión de Gmail. Corre: node scripts/gmail-login.ts (guarda ${TOKEN})`);
  }
  if (Date.now() < token.expires_at - 60_000) return token.access_token;
  const { client_id, client_secret } = loadClient();
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id, client_secret, refresh_token: token.refresh_token, grant_type: "refresh_token" }),
  });
  if (!res.ok) throw new Error(`Google rechazó la renovación de la sesión (${res.status}). Vuelve a correr gmail-login.`);
  const fresh = (await res.json()) as { access_token: string; expires_in: number };
  token = { ...token, access_token: fresh.access_token, expires_at: Date.now() + fresh.expires_in * 1000 };
  saveToken(token);
  return token.access_token;
}

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { authorization: `Bearer ${await accessToken()}` } });
  if (!res.ok) {
    const detail = ((await res.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message;
    throw new Error(`Gmail respondió ${res.status} para ${url.replace(API, "")}${detail ? `: ${detail}` : ""}`);
  }
  return (await res.json()) as T;
}

interface Part {
  mimeType: string;
  body?: { data?: string };
  parts?: Part[];
}

/** The text/plain body (or text/html stripped of tags), decoded. */
function bodyText(part: Part): string {
  const decode = (d: string) => Buffer.from(d.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
  if (part.mimeType === "text/plain" && part.body?.data) return decode(part.body.data);
  for (const p of part.parts ?? []) {
    const t = bodyText(p);
    if (t) return t;
  }
  if (part.mimeType === "text/html" && part.body?.data) return decode(part.body.data).replace(/<[^>]+>/g, " ");
  return "";
}

/** University emails from the last `days` days, newest first. */
export async function fetchEmails(query: string, days: number, max = 200): Promise<Email[]> {
  const ids: string[] = [];
  let pageToken = "";
  do {
    const q = new URLSearchParams({ q: `${query} newer_than:${days}d`, maxResults: "100", ...(pageToken ? { pageToken } : {}) });
    const page = await get<{ messages?: { id: string }[]; nextPageToken?: string }>(`${API}/messages?${q}`);
    ids.push(...(page.messages ?? []).map((m) => m.id));
    pageToken = page.nextPageToken ?? "";
  } while (pageToken && ids.length < max);

  const out: Email[] = [];
  for (const id of ids.slice(0, max)) {
    const m = await get<{ id: string; internalDate: string; snippet: string; payload: Part & { headers: { name: string; value: string }[] } }>(`${API}/messages/${id}?format=full`);
    const header = (n: string) => m.payload.headers.find((h) => h.name.toLowerCase() === n)?.value ?? "";
    out.push({
      id: m.id,
      date: new Date(Number(m.internalDate)).toISOString(),
      from: header("from").match(/<([^>]+)>/)?.[1] ?? header("from"),
      subject: header("subject"),
      snippet: m.snippet,
      body: bodyText(m.payload).replace(/\s+/g, " ").slice(0, 4000),
    });
  }
  return out;
}
