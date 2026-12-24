// Where this device keeps what the app saves: the browser's own storage, except in the Android app.
// There, the web engine can take minutes to write it to the disk, and closing the app before that
// loses the change. So the Android app keeps each value in a file, saved at once (Disk.kt).

export interface Disk {
  getItem(key: string): string | null;
  /** Throws when it couldn't be saved, usually because there is no room. */
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  keys(): string[];
}

/** What Disk.kt offers. A missing value arrives as undefined, and the list of keys as JSON. */
export interface NativeDisk {
  getItem(key: string): string | null | undefined;
  setItem(key: string, value: string): boolean;
  removeItem(key: string): void;
  keys(): string;
}

declare global {
  interface Window {
    AceDisk?: NativeDisk;
  }
}

const browser: Disk = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
  removeItem: (key) => localStorage.removeItem(key),
  keys: () => Object.keys(localStorage),
};

const MOVED = "disk.moved";

/** The files of the Android app. The first time, they take what the first version left in the web engine. */
export function nativeDisk(native: NativeDisk, before: Disk): Disk {
  const files: Disk = {
    getItem: (key) => native.getItem(key) ?? null,
    setItem: (key, value) => {
      if (!native.setItem(key, value)) throw new Error("No room left on this phone.");
    },
    removeItem: (key) => native.removeItem(key),
    keys: () => (JSON.parse(native.keys()) as string[]).filter((key) => key !== MOVED),
  };
  if (files.getItem(MOVED) == null) {
    try {
      for (const key of before.keys()) if (files.getItem(key) == null) files.setItem(key, before.getItem(key) ?? "");
      files.setItem(MOVED, "1");
    } catch {
      // no room: it tries again next time
    }
  }
  return files;
}

export const disk: Disk = typeof window !== "undefined" && window.AceDisk ? nativeDisk(window.AceDisk, browser) : browser;
