// One-time Gmail sign-in for the sorter (read-only).
//
//   1. Google Cloud console → new project → enable "Gmail API"
//   2. OAuth consent screen: External, add yourself as a test user
//   3. Credentials → Create → OAuth client ID → "Desktop app" → download JSON
//   4. Save it as ~/.config/ace-sorter/client_secret.json
//   5. node scripts/gmail-login.ts   (opens the browser; approve read-only access)

import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { randomBytes, createHash } from "node:crypto";
import { CONFIG_DIR, SCOPE, loadClient, saveToken } from "../lib/sorter/gmail.ts";

const PORT = 8787;
const redirect = `http://127.0.0.1:${PORT}/callback`;
const { client_id, client_secret } = loadClient();
const verifier = randomBytes(32).toString("base64url");
const challenge = createHash("sha256").update(verifier).digest("base64url");
const state = randomBytes(12).toString("hex");

const url =
  "https://accounts.google.com/o/oauth2/v2/auth?" +
  new URLSearchParams({
    client_id,
    redirect_uri: redirect,
    response_type: "code",
    scope: SCOPE,
    access_type: "offline",
    prompt: "consent",
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
  });

const server = createServer(async (req, res) => {
  const u = new URL(req.url ?? "/", redirect);
  if (u.pathname !== "/callback") return void res.writeHead(404).end();
  const code = u.searchParams.get("code");
  if (!code || u.searchParams.get("state") !== state) {
    res.writeHead(400).end("Respuesta inválida de Google.");
    return;
  }
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id, client_secret, code, code_verifier: verifier, redirect_uri: redirect, grant_type: "authorization_code" }),
  });
  const t = (await r.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string };
  if (!t.refresh_token || !t.access_token) {
    res.writeHead(500).end(`No se obtuvo la sesión: ${t.error ?? "sin refresh_token"}`);
    console.error("Error:", t);
    process.exit(1);
  }
  saveToken({ access_token: t.access_token, refresh_token: t.refresh_token, expires_at: Date.now() + (t.expires_in ?? 3600) * 1000, scope: t.scope });
  res.writeHead(200, { "content-type": "text/plain; charset=utf-8" }).end("Listo: ACE ya puede leer (solo leer) tus correos. Puedes cerrar esta pestaña.");
  console.log(`Sesión guardada en ${CONFIG_DIR}/token.json (permiso: ${t.scope})`);
  server.close();
});

server.listen(PORT, "127.0.0.1", () => {
  console.log("Abriendo el navegador para autorizar solo lectura de Gmail…\nSi no se abre, visita:\n" + url);
  spawn("xdg-open", [url], { stdio: "ignore", detached: true }).unref();
});
