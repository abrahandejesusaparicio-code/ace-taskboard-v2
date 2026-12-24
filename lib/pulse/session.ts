// How this device stands with Moodle, said once for every screen.

import type { PartStatus } from "./storage.ts";

export type Session =
  /** The website: it never talks to Moodle. */
  | "none"
  | "checking"
  | "on"
  /** Nobody has signed in here yet: an invitation, not a problem. */
  | "never"
  /** Signed out by hand. What was read before is still here. */
  | "off"
  /** Moodle ended it. */
  | "expired";

export function sessionOf({ access, connected, grades }: { access: "app" | "dev" | "none" | "demo"; connected: boolean | null; grades: Pick<PartStatus, "at" | "auth"> }): Session {
  if (access === "none") return "none";
  if (access === "demo") return "on";
  if (grades.auth) return "expired";
  if (connected == null) return "checking";
  if (connected) return "on";
  return grades.at == null ? "never" : "off";
}
