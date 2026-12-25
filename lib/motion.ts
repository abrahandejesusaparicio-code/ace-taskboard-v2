"use client";

// What moves by hand, because CSS alone can't know it: where the finger is, where the chosen thing
// was before, and what is leaving the page. All of it stays still for whoever asked for less motion.

import { useLayoutEffect, useRef, useState } from "react";

export const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The same shapes as in the CSS (app/globals.css). */
const CALM = "cubic-bezier(0.22, 0.8, 0.3, 1)";
const SPRING = "cubic-bezier(0.3, 1.5, 0.5, 1)";

const TOUCHED = "button, summary, .tap";

/** A wave that starts under the finger, in anything that can be touched. The CSS paints it. */
export function followTouch() {
  const down = (e: PointerEvent) => {
    const on = e.target instanceof Element ? e.target.closest<HTMLElement>(TOUCHED) : null;
    if (!on || e.button !== 0 || on.matches(".plain, :disabled") || still()) return;
    const box = on.getBoundingClientRect();
    on.style.setProperty("--rx", `${e.clientX - box.left}px`);
    on.style.setProperty("--ry", `${e.clientY - box.top}px`);
    try {
      on.animate(
        [{ "--wave": 0, "--wave-lit": 0.9 }, { "--wave": 100, "--wave-lit": 0.7, offset: 0.6 }, { "--wave": 120, "--wave-lit": 0 }] as unknown as Keyframe[],
        { duration: 520, easing: "ease-out" },
      );
    } catch {
      // an old web engine: the button still darkens
    }
  };
  document.addEventListener("pointerdown", down, true);
  return () => document.removeEventListener("pointerdown", down, true);
}

let turns = 0;
/** How many times in a row it took too long to get ready: a slow device is better off without the opening. */
let heavy = 0;

/**
 * Changes the whole page at once, opening from the place that was touched. Meanwhile nothing changes
 * colour on its own (data-turning, in the CSS): nobody would see it, and it makes the change slower.
 */
export function reveal(change: () => void, from?: { x: number; y: number }) {
  const page = document.documentElement;
  const mine = ++turns;
  // One touch after another skips the first, and the second is still turning.
  const over = () => {
    if (mine === turns) delete page.dataset.turning;
  };
  page.dataset.turning = "";
  if (!from || heavy > 1 || !document.startViewTransition || still()) {
    change();
    requestAnimationFrame(() => requestAnimationFrame(over));
    return;
  }
  page.style.setProperty("--from", `${Math.round(from.x)}px ${Math.round(from.y)}px`);
  const asked = performance.now();
  const turn = document.startViewTransition(change);
  turn.ready.then(() => (heavy = performance.now() - asked > 350 ? heavy + 1 : 0), () => {}); // skipped: nothing to say
  void turn.finished.catch(() => {}).then(over);
}

/** The middle of whatever was touched, also when it was with the keyboard. */
export function middleOf(on: Element) {
  const box = on.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

export interface Place {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Where the chosen one is inside its box, so that a single mark can slide from one to the next.
 * The chosen one carries `data-on`. `key` is what is chosen.
 */
export function useGlide<T extends HTMLElement>(key: unknown) {
  const box = useRef<T>(null);
  const [place, setPlace] = useState<Place | null>(null);
  useLayoutEffect(() => {
    const at = box.current;
    if (!at) return;
    const look = () => {
      const on = at.querySelector<HTMLElement>("[data-on]");
      let next: Place | null = null;
      if (on?.offsetWidth) {
        next = { x: 0, y: 0, w: on.offsetWidth, h: on.offsetHeight };
        // Added up box by box, because these don't move with what is being pressed or is coming in.
        for (let part: Element | null = on; part instanceof HTMLElement && part !== at; part = part.offsetParent) (next.x += part.offsetLeft, next.y += part.offsetTop);
      }
      setPlace((was) => (was && next && was.x === next.x && was.y === next.y && was.w === next.w && was.h === next.h ? was : next));
    };
    look();
    const watch = new ResizeObserver(look);
    watch.observe(at);
    for (const child of at.children) watch.observe(child);
    return () => watch.disconnect();
  }, [key]);
  return [box, place] as const;
}

/** When something enters, leaves or changes place in a list, the rest slide to where they belong. Each child has `data-slide`. */
export function useSlide<T extends HTMLElement>(skip = false) {
  const list = useRef<T>(null);
  const were = useRef(new Map<string, { x: number; y: number }>());
  useLayoutEffect(() => {
    const at = list.current;
    if (!at) return;
    const quiet = skip || still();
    const now = new Map<string, { x: number; y: number }>();
    // Measured from the list itself: scrolling the page isn't moving.
    const base = at.getBoundingClientRect();
    for (const child of at.querySelectorAll<HTMLElement>("[data-slide]")) {
      const box = child.getBoundingClientRect();
      const [name, x, y] = [child.dataset.slide!, box.left - base.left, box.top - base.top];
      now.set(name, { x, y });
      const was = were.current.get(name);
      if (quiet || !was || (Math.abs(was.x - x) < 1 && Math.abs(was.y - y) < 1)) continue;
      child.animate([{ translate: `${was.x - x}px ${was.y - y}px` }, { translate: "0px 0px" }], { duration: 340, easing: CALM });
    }
    were.current = now;
  });
  return list;
}

/** A few sparks where something was finished. They live outside the card, which may already be gone. */
export function burst(on: Element) {
  if (still()) return;
  const { x, y } = middleOf(on);
  const sky = document.createElement("div");
  sky.setAttribute("aria-hidden", "true");
  sky.style.cssText = `position:fixed;left:${x}px;top:${y}px;z-index:70;pointer-events:none`;
  const COLORS = ["--earned", "--awaiting", "--sim", "--scale-mid"];
  const done: Promise<unknown>[] = [];
  const add = (css: string, frames: Keyframe[], duration: number) => {
    const bit = document.createElement("i");
    bit.style.cssText = `position:absolute;border-radius:99px;${css}`;
    sky.append(bit);
    done.push(bit.animate(frames, { duration, easing: "cubic-bezier(0.15, 0.7, 0.3, 1)", fill: "both" }).finished);
  };
  document.body.append(sky);
  add("left:-20px;top:-20px;width:40px;height:40px;border:2px solid rgb(var(--earned))", [{ scale: 0.4, opacity: 0.8 }, { scale: 1.3, opacity: 0 }], 460);
  for (let i = 0; i < 10; i++) {
    const [turn, far, size] = [(i / 10) * 2 * Math.PI + 0.3, i % 2 ? 34 : 24, i % 2 ? 5 : 7];
    add(`left:${-size / 2}px;top:${-size / 2}px;width:${size}px;height:${size}px;background:rgb(var(${COLORS[i % COLORS.length]}))`, [{ translate: "0px 0px", scale: 0.6, opacity: 1 }, { translate: `${Math.cos(turn) * far}px ${Math.sin(turn) * far}px`, scale: 1, opacity: 1, offset: 0.6 }, { translate: `${Math.cos(turn) * far * 1.15}px ${Math.sin(turn) * far * 1.15 + 6}px`, scale: 0, opacity: 0 }], 620);
  }
  void Promise.allSettled(done).then(() => sky.remove());
}

/**
 * A panel that closes is taken away at once, and a picture of it finishes the movement: nothing
 * waits for an animation, so closing one and opening another can't get in each other's way.
 * Call it just before the panel leaves; the picture only appears if it does.
 */
export function leaveBehind(panel: HTMLElement) {
  if (still() || !panel.isConnected) return;
  const box = panel.getBoundingClientRect();
  if (!box.width) return;
  const picture = document.createElement("div");
  picture.className = panel.className.replace(/(\S*:)?animate-\S+/g, "");
  picture.append(...[...panel.childNodes].map((x) => x.cloneNode(true)));
  picture.querySelectorAll("[id]").forEach((x) => x.removeAttribute("id"));
  picture.inert = true;
  picture.setAttribute("aria-hidden", "true");
  picture.style.cssText = `position:fixed;display:flex;margin:0;max-height:none;max-width:none;z-index:71;pointer-events:none;left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px`;
  const scrolled = [...panel.querySelectorAll<HTMLElement>("*")].map((x) => x.scrollTop);
  const veil = document.createElement("div");
  veil.className = "veil";
  const [wide, middle] = [innerWidth >= 640, Math.abs(box.left + box.width / 2 - innerWidth / 2) < 4];
  queueMicrotask(() => {
    if (panel.isConnected) return;
    document.body.append(veil, picture);
    picture.querySelectorAll<HTMLElement>("*").forEach((x, i) => scrolled[i] && (x.scrollTop = scrolled[i]));
    const away: Keyframe = !wide ? { translate: `0 ${innerHeight - box.top}px` } : middle ? { scale: 0.95, opacity: 0 } : { translate: "40px 0", opacity: 0 };
    const time = { duration: wide ? 170 : 230, easing: "cubic-bezier(0.4, 0, 0.8, 0.4)", fill: "forwards" as const };
    veil.animate([{ opacity: 0 }], time);
    picture.animate([away], time).finished.catch(() => {}).then(() => (picture.remove(), veil.remove()));
  });
}

/** On a phone, a panel that came up from the bottom can be pulled down again by its top. */
export function pullDown(panel: HTMLElement, e: PointerEvent, close: () => void) {
  if (innerWidth >= 640 || e.button !== 0 || (e.target as Element).closest("button, a, input")) return;
  const [id, from] = [e.pointerId, e.clientY];
  let [far, last, speed, at] = [0, from, 0, e.timeStamp];
  const move = (m: PointerEvent) => {
    if (m.pointerId !== id) return;
    speed = (m.clientY - last) / Math.max(1, m.timeStamp - at);
    [last, at] = [m.clientY, m.timeStamp];
    far = Math.max(0, m.clientY - from);
    panel.style.translate = `0 ${far}px`;
  };
  const end = (u: PointerEvent) => {
    if (u.pointerId !== id) return;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", end);
    window.removeEventListener("pointercancel", end);
    const back = () => {
      if (!panel.isConnected) return;
      panel.style.translate = "";
      if (far && !still()) panel.animate([{ translate: `0 ${far}px` }, { translate: "0 0" }], { duration: 320, easing: SPRING });
    };
    if (u.type === "pointerup" && (far > 110 || (far > 24 && speed > 0.5))) {
      close();
      setTimeout(back, 60); // it had a reason to stay open
    } else back();
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
}
