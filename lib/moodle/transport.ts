"use client";

// How this build reaches Moodle. The session token never enters the web page: the native
// app keeps it on the Rust side, and in development the local server reads it from disk.

import { IS_APP, invoke } from "../native";
import { checkMoodle, flatten, type Caller, type Params } from "../sorter/moodleSource.ts";

/** none = the public website. Grades are private, so nothing there can ask for them. */
export const MOODLE_ACCESS: "app" | "dev" | "none" = IS_APP ? "app" : process.env.NODE_ENV !== "production" ? "dev" : "none";

const COMMAND = { read: "moodle_rest", survey: "moodle_survey", submit: "moodle_submit" };

const transport = (kind: keyof typeof COMMAND) =>
  (async (fn: string, params: Params = {}) => {
    if (MOODLE_ACCESS === "none") throw new Error("Moodle solo se puede leer desde la app.");
    if (MOODLE_ACCESS === "app") {
      const pairs: [string, string][] = [["wsfunction", fn]];
      flatten("", params, pairs);
      const json = await invoke(COMMAND[kind], { pairs }).catch((e) => {
        throw e instanceof Error ? e : new Error(String(e));
      });
      return checkMoodle(fn, json);
    }
    const res = await fetch("/api/moodle/rest", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind, fn, params }) });
    const body = (await res.json()) as { data?: unknown; error?: string };
    if (body.error) throw new Error(body.error);
    return body.data;
  }) as Caller;

/** Can only read: the other side refuses everything outside READ_FUNCTIONS. */
export const readMoodle = transport("read");
/** Only for answering an opinion survey after a click on a rating. */
export const answerMoodle = transport("survey");
/** Only for handing in, after the student saw what is going to be sent. */
export const submitMoodle = transport("submit");

let justNow = false;
/** The password goes straight to Moodle, and nobody here keeps it. */
export async function connectMoodle(username: string, password: string) {
  await invoke("moodle_login", { username, password }).catch((e) => {
    throw new Error(String(e));
  });
  justNow = true;
}
/** Whether it was connected before the board opened, on the sign-in page. Asked once. */
export function connectedJustNow() {
  const was = justNow;
  justNow = false;
  return was;
}

/** Whether there is a saved session. null = couldn't be checked, which is not the same as "no". */
export async function moodleConnected(): Promise<boolean | null> {
  try {
    if (MOODLE_ACCESS === "app") return await invoke<boolean>("moodle_connected");
    if (MOODLE_ACCESS === "dev") return ((await (await fetch("/api/moodle/rest")).json()) as { connected: boolean }).connected;
  } catch {
    return null;
  }
  return false;
}
