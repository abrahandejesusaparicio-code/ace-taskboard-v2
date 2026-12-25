// The demo switch, read once when the page loads: changing it reloads the page, so real
// and made-up data can never be on screen together.

import { disk } from "../disk.ts";

const KEY = "pulse.demo.on";
/** Raise it when the example gets something new. One left open by an earlier version is made again. */
const EDITION = "2";

function start(on: boolean) {
  for (const k of disk.keys()) if (k.startsWith("pulse.demo.")) disk.removeItem(k);
  if (on) disk.setItem(KEY, EDITION);
}

const read = () => {
  try {
    const made = typeof window !== "undefined" && disk.getItem(KEY);
    if (made && made !== EDITION) start(true);
    return Boolean(made);
  } catch {
    return false;
  }
};

export const DEMO: boolean = read();

/** Turning it on always starts from a fresh copy of the example. */
export function setDemo(on: boolean) {
  start(on);
  window.location.reload();
}
