// Reads ULatina's Moodle directly through its mobile web-service API (the same one
// the official Moodle app uses), with the session token Burden Over saves after
// login. Replaces reading Moodle's notification emails: dates come exact and
// "submitted" is something Moodle says, not something an email implies.

import http from "node:http";
import https from "node:https";
import tls from "node:tls";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { SECTIGO_DV_R36 } from "./certs.ts";
import { SITE, checkMoodle, flatten, moodleSourceWith, type MoodleSource, type Params } from "./moodleSource.ts";

export * from "./moodleSource.ts";

// ULatina's server doesn't send its intermediate certificate; Node won't fill it
// in, so it is bundled (verification stays on).
const CA = [...tls.rootCertificates, SECTIGO_DV_R36];

/** A Moodle on this computer to test with (scripts/sim-moodle.ts), or null: the real one. */
export const SIM = process.env.ACE_MOODLE_SIM || null;
if (SIM && !SIM.startsWith("http://127.0.0.1:")) throw new Error("ACE_MOODLE_SIM tiene que ser una dirección de esta computadora.");

/** MOODLE_TOKEN, else the token Burden Over saved (~/.config/moodle-opinion-bot/token). Neither goes to a test Moodle. */
export function moodleToken(): string {
  if (SIM) return "sim";
  if (process.env.MOODLE_TOKEN) return process.env.MOODLE_TOKEN.trim();
  const dir = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
  try {
    return readFileSync(join(dir, "moodle-opinion-bot", "token"), "utf8").trim();
  } catch {
    throw new Error("No hay sesión de Moodle: abre Burden Over e inicia sesión (o define MOODLE_TOKEN).");
  }
}

export function post(url: string, body: string | Uint8Array, type = "application/x-www-form-urlencoded"): Promise<{ status: number; type: string; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const how = { method: "POST", ca: CA, timeout: 60_000, headers: { "content-type": type, "content-length": Buffer.byteLength(body), "user-agent": "MoodleMobile" } };
    const req = (SIM ? http : https).request(SIM ? url.replace(SITE, SIM) : url, how, (res) => {
      const parts: Buffer[] = [];
      res.on("data", (part: Buffer) => parts.push(part));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, type: res.headers["content-type"] ?? "application/octet-stream", body: Buffer.concat(parts) }));
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("Moodle no respondió a tiempo")));
    req.on("error", reject);
    req.end(body);
  });
}

/** A file of Moodle's, for development. The app does this in src-tauri/src/files.rs. */
export async function moodleFile(token: string, url: string) {
  const answer = await post(url, new URLSearchParams({ token }).toString());
  if (answer.type.startsWith("application/json") && answer.body.includes('"errorcode"')) checkMoodle("archivo", JSON.parse(answer.body.toString("utf8")));
  if (answer.status !== 200) throw new Error(`Moodle no dio el archivo (respuesta ${answer.status}).`);
  return answer;
}

export async function call<T = any>(token: string, fn: string, params: Params = {}): Promise<T> {
  const pairs: [string, string][] = [["wstoken", token], ["wsfunction", fn], ["moodlewsrestformat", "json"]];
  flatten("", params, pairs);
  const text = (await post(`${SITE}/webservice/rest/server.php`, new URLSearchParams(pairs).toString())).body.toString("utf8");
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`${fn}: Moodle respondió algo que no es JSON`);
  }
  return checkMoodle<T>(fn, json);
}

export function moodleSource(token = moodleToken(), opts: { now?: number; lookbackDays?: number } = {}): MoodleSource {
  return moodleSourceWith((fn, params) => call(token, fn, params), opts);
}
