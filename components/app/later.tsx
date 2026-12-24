"use client";

import { useEffect, useState, type ComponentType } from "react";

const screens: (() => Promise<unknown>)[] = [];

/**
 * A screen whose code comes when it's needed. React.lazy remembers a failed download until
 * the page is reloaded; this one asks again every time the screen is opened.
 */
export function later<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  let ready: ComponentType<P> | null = null;
  const get = async () => (ready = (await load()).default);
  screens.push(get);
  return function Later(props: P) {
    const [Screen, setScreen] = useState(() => ready);
    const [failed, setFailed] = useState<Error | null>(null);
    useEffect(() => {
      if (!Screen) get().then((c) => setScreen(() => c), setFailed);
    }, [Screen]);
    if (failed) throw failed;
    return Screen && <Screen {...props} />;
  };
}

/** Brings every screen in, one at a time, so they open even if the connection drops later. */
export async function bringScreens() {
  for (const get of screens) await get().catch(() => {});
}
