// The menu in the order each person wants it. A phone's bar holds the first few, and the rest wait
// under "More", so putting something in the bar is only moving it up.

import type { View } from "./route.ts";

export const MENU: readonly View[] = ["home", "tasks", "subjects", "simulator", "calendar", "settings"];
/** How many fit in a phone's bar beside "More" with their names in full. */
export const IN_BAR = 4;

/** The saved order, without what no longer exists and with whatever came later at the end. */
export function menuOrder(saved: unknown): View[] {
  const known = (Array.isArray(saved) ? saved : []).filter((v): v is View => MENU.includes(v as View));
  return [...new Set([...known, ...MENU])];
}

export function moved(order: View[], from: number, to: number): View[] {
  if (from === to || !order[from] || !order[to]) return order;
  const next = [...order];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export const isUsual = (order: View[]) => order.every((v, i) => v === MENU[i]);
