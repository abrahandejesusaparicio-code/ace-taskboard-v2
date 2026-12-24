"use client";

import { invoke, IS_APP } from "./native";

/**
 * Saves text as a file. The app asks where; `path` says where it ended up when that is a
 * place one can go to (Android gives an internal address instead).
 */
export async function saveFile(name: string, text: string): Promise<{ saved: boolean; path: string | null }> {
  if (IS_APP) {
    const target = await invoke<string | null>("save_file", { name, text });
    return { saved: target != null, path: target?.startsWith("content:") ? null : target };
  }
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return { saved: true, path: null };
}
