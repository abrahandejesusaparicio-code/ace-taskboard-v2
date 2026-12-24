"use client";

// The folders as the screens use them: the real ones (src-tauri/src/folders.rs), or some that
// only live in this page, for the sample data and while developing.

import { invoke, IS_ANDROID_APP, IS_APP } from "../native";
import { DEMO } from "../pulse/demoFlag.ts";
import { memoryDisk, OneFileError, type MemoryDisk } from "./memory.ts";
import { DEFAULTS } from "./plan.ts";
import { isGeneral } from "./prepare.ts";
import { diskWith, type FolderDisk, type Look } from "./types.ts";

/** They live on the computer. The website has no disk, and the phone reads everything in the app. */
export const HAS_FOLDERS = !IS_ANDROID_APP && (IS_APP || DEMO || process.env.NODE_ENV === "development");

const fail = (e: unknown) => {
  throw e instanceof Error ? e : new Error(String(e));
};

const device: FolderDisk = {
  ...diskWith((ask) => invoke<never>("folders", { ask }).catch(fail)),
  pick: (term) => invoke<Look | null>("folders_pick", { term }).catch(fail),
  show: (term, cmid, path) => invoke<void>("folders_show", { term, cmid, path }).catch(fail),
  stop: () => void invoke("folders_stop").catch(() => {}),
};

/** In the sample term everything is already prepared. */
function sample(): FolderDisk {
  const disk = memoryDisk({ pick: () => ({ root: "~/Universidad/Tercer cuatrimestre" }) });
  return {
    ...disk,
    async look(term) {
      const now = await disk.look(term);
      if (now.root) return now;
      await disk.pick(term);
      return disk.set(term, DEFAULTS, true);
    },
    async open(term, job) {
      const made = await disk.open(term, job);
      const at = Date.now();
      if (/^Taller 3/.test(job.title) && !(await disk.folder(term, job.cmid)).work!.length) {
        disk.put(term, job.cmid, { path: "My Work/Borrador.docx", bytes: 212_000, at: at - 26 * 3_600_000, edited: false });
        disk.put(term, job.cmid, { path: "My Work/Taller 3 resuelto.pdf", bytes: 1_840_000, at: at - 40 * 60_000, edited: false });
      }
      return made;
    },
  };
}

declare global {
  interface Window {
    /** Only while developing: the folders of this page, and what goes wrong with the next steps, as "convert Guía.docx" → what it says. */
    aceFolders?: MemoryDisk & { spoiled: Record<string, string> };
  }
}

/** While developing: folders that can be looked into, and spoiled, to try the screens. */
function trial(): FolderDisk {
  const spoiled: Record<string, string> = {};
  const disk = memoryDisk({
    async before(what, name) {
      await new Promise((go) => setTimeout(go, what === "convert" ? 400 : what === "fetch" ? 250 : 0));
      const said = spoiled[`${what} ${name}`] ?? spoiled[what];
      if (said) throw isGeneral({ message: said }) ? new Error(said) : new OneFileError(said);
    },
    pick: () => ({ root: "~/Universidad/Tercer cuatrimestre", dirs: ["Español", "Fotos", "fisica aplicada ii"] }),
    show: (text) => void (text != null && window.open(URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" })))),
  });
  window.aceFolders = { ...disk, spoiled };
  return disk;
}

function choose(): FolderDisk {
  if (typeof window === "undefined") return memoryDisk();
  if (DEMO) return sample();
  return IS_APP ? device : process.env.NODE_ENV === "development" ? trial() : memoryDisk();
}
export const disk = choose();
