// The way to Google and back, as far as it can be checked without a browser.

import type { AuthTrouble } from "./words.ts";

/** They closed the browser, or said no there. Nothing went wrong. */
export const GAVE_UP = "gave_up";
/** How long a trip lasts. Whatever comes back later started somewhere else. */
export const LASTS = 15 * 60_000;

/** What the app keeps while they are in the browser. */
export interface Trip {
  id: string;
  at: number;
}

export const newTrip = (now: number): Trip => ({ id: Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join(""), at: now });

export function readTrip(text: string | null, now: number): Trip | null {
  try {
    const trip = JSON.parse(text ?? "null") as Trip | null;
    return trip && typeof trip.id === "string" && trip.id && now - trip.at >= 0 && now - trip.at < LASTS ? trip : null;
  } catch {
    return null;
  }
}

/** The part after "?" of the link the phone was opened with, if it belongs to this trip. */
export function fromLink(link: string, trip: Trip): string | null {
  const [path, query] = link.split("#")[0].split("?");
  return query && path.endsWith(`://entrar/${trip.id}`) ? query : null;
}

/** The code that came back. Throws what the server or Google said instead. */
export function readBack(query: string): string {
  const said = new URLSearchParams(query);
  const code = said.get("code");
  if (code) return code;
  const why = said.get("error_code");
  // Without a code of its own, a no is the person's, on Google's page.
  if (!why && said.get("error") === "access_denied") throw { code: GAVE_UP } satisfies AuthTrouble;
  throw { code: why ?? said.get("error") ?? undefined, message: said.get("error_description") ?? undefined } satisfies AuthTrouble;
}
