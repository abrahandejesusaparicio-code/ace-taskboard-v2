"use client";

import { useSyncExternalStore } from "react";

// Screens live in the address (#/subjects/9001), so the back button works everywhere,
// including Android's, and a static native build needs no server routes.

export const VIEWS = ["home", "tasks", "subjects", "simulator", "calendar", "series", "settings"] as const;
export type View = (typeof VIEWS)[number];

export interface Route {
  view: View;
  /** What the screen is about: a course id, a tab… */
  id: string | null;
  /** Something inside it: an activity in the simulator. */
  sub: string | null;
}

const HOME: Route = { view: "home", id: null, sub: null };

export function parseRoute(hash: string): Route {
  const [view, id, sub] = hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  // Anything unknown, such as a bookmark to the removed Labs screen, lands on Home.
  return (VIEWS as readonly string[]).includes(view) ? { view: view as View, id: id || null, sub: sub || null } : HOME;
}

export const href = (view: View, ...rest: (string | number | null | undefined)[]) =>
  view === "home" ? "#/" : `#/${[view, ...rest.filter((x) => x != null)].map((x) => encodeURIComponent(x!)).join("/")}`;

export function go(view: View, id?: string | number | null) {
  window.location.hash = href(view, id);
}

let last: { hash: string; route: Route } | null = null;
const snapshot = () => {
  const { hash } = window.location;
  return (last?.hash === hash ? last : (last = { hash, route: parseRoute(hash) })).route;
};

export const useRoute = () =>
  useSyncExternalStore(
    (changed) => {
      window.addEventListener("hashchange", changed);
      return () => window.removeEventListener("hashchange", changed);
    },
    snapshot,
    () => HOME,
  );
