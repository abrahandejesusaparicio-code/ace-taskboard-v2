"use client";

// The logo rolls in from the left, hops once and gives way to the app, which is loading underneath.
// It starts before the first paint (lib/first.ts) and everything that moves is in the CSS. Here only
// the end: <html data-launch> goes from "in" to "out", and then it's gone until the next launch.

import { useEffect, useRef } from "react";
import { LOGO, LOGO_GREEN } from "@/lib/logo";
import styles from "./LaunchAnimation.module.css";

export default function LaunchAnimation({ ready }: { ready: boolean }) {
  const splash = useRef<HTMLDivElement>(null);

  // With the app ready behind it, the logo leaves as soon as it has landed.
  useEffect(() => {
    const page = document.documentElement;
    if (!ready || !splash.current || !page.dataset.launch) return;
    let timer = 0;
    const leave = () => {
      if (page.dataset.launch !== "in") return;
      clearTimeout(timer);
      // The sign-in page has the same disk in the same place, and opens it (components/login).
      if (document.querySelector("[data-login]")) return void delete page.dataset.launch;
      page.dataset.launch = "out";
      timer = window.setTimeout(() => delete page.dataset.launch, 320);
    };
    // The landing may never be announced, for example if the window is suspended.
    timer = window.setTimeout(leave, 2000);
    const moving = splash.current.getAnimations?.({ subtree: true }) ?? [];
    // One frame more, so that the app is already painted behind the logo and the fade is smooth.
    const painted = () => requestAnimationFrame(() => requestAnimationFrame(leave));
    Promise.all(moving.map((a) => a.finished)).then(painted, () => {});
  }, [ready]);

  return (
    <div ref={splash} aria-hidden className={styles.splash}>
      <div className={styles.origin}>
        <div className={styles.travel}>
          <div className={styles.bop}>
            <div className={styles.disk}>
              <svg viewBox="0 0 512 512">
                <circle cx="256" cy="256" r="256" fill={LOGO_GREEN} />
                <path d={LOGO} fill="#fff" />
              </svg>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
