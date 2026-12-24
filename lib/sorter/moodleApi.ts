// Reads ULatina's Moodle directly through its mobile web-service API (the same one
// the official Moodle app uses), with the session token Burden Over saves after
// login. Replaces reading Moodle's notification emails: dates come exact and
// "submitted" is something Moodle says, not something an email implies.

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

/** MOODLE_TOKEN, else the token Burden Over saved (~/.config/moodle-opinion-bot/token). */
export function moodleToken(): string {
  if (process.env.MOODLE_TOKEN) return process.env.MOODLE_TOKEN.trim();
  const dir = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
  try {
    return readFileSync(join(dir, "moodle-opinion-bot", "token"), "utf8").trim();
  } catch {
    throw new Error("No hay sesión de Moodle: abre Burden Over e inicia sesión (o define MOODLE_TOKEN).");
  }
}

export async function call<T = any>(token: string, fn: string, params: Params = {}): Promise<T> {
  const pairs: [string, string][] = [["wstoken", token], ["wsfunction", fn], ["moodlewsrestformat", "json"]];
  flatten("", params, pairs);
  const body = new URLSearchParams(pairs).toString();
  const text = await new Promise<string>((resolve, reject) => {
    const req = https.request(
      `${SITE}/webservice/rest/server.php`,
      { method: "POST", ca: CA, timeout: 60_000, headers: { "content-type": "application/x-www-form-urlencoded", "content-length": Buffer.byteLength(body), "user-agent": "MoodleMobile" } },
      (res) => {
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (data += c));
        res.on("end", () => resolve(data));
      },
    );
    req.on("timeout", () => req.destroy(new Error("Moodle no respondió a tiempo")));
    req.on("error", reject);
    req.end(body);
  });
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
