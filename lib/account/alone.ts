// Using the app without an account: the whole board stays on this device. Like the sample, it is read
// once when the page loads and changing it reloads the page, so two boards can't be mixed.

import { disk } from "../disk.ts";

const KEY = "pulse.v1.alone";

const read = () => {
  try {
    return typeof window !== "undefined" && disk.getItem(KEY) === "1";
  } catch {
    return false;
  }
};

export const ALONE: boolean = read();

/** What was written without an account stays on the device, and is there again on coming back. */
export function setAlone(on: boolean) {
  if (on) disk.setItem(KEY, "1");
  else disk.removeItem(KEY);
  window.location.reload();
}
