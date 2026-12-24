// The demo switch, read once when the page loads: changing it reloads the page, so real
// and made-up data can never be on screen together.

import { disk } from "../disk.ts";

const KEY = "pulse.demo.on";

const read = () => {
  try {
    return typeof window !== "undefined" && disk.getItem(KEY) === "1";
  } catch {
    return false;
  }
};

export const DEMO: boolean = read();

/** Turning it on always starts from a fresh copy of the example. */
export function setDemo(on: boolean) {
  for (const k of disk.keys()) if (k.startsWith("pulse.demo.")) disk.removeItem(k);
  if (on) disk.setItem(KEY, "1");
  window.location.reload();
}
