// Static UI for the native app (Tauri): `next build` as an export, with the server-
// only files set aside, since an export can't contain POST route handlers. They are
// always put back, and a stash left by an interrupted run is restored first.
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";

const SERVER_ONLY = ["app/api", "app/manifest.ts"];
const STASH = ".app-build-stash";

const restore = () => {
  for (const f of SERVER_ONLY) {
    const s = `${STASH}/${f}`;
    if (existsSync(s) && !existsSync(f)) renameSync(s, f);
  }
  rmSync(STASH, { recursive: true, force: true });
};

restore();
if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
  console.error("Faltan NEXT_PUBLIC_SUPABASE_URL/ANON_KEY: carga ~/.config/ace-taskboard/app.env (scripts/build-apps.sh lo hace).");
  process.exit(1);
}
let status = 1;
try {
  for (const f of SERVER_ONLY) {
    mkdirSync(`${STASH}/${f.split("/").slice(0, -1).join("/")}`, { recursive: true });
    renameSync(f, `${STASH}/${f}`);
  }
  const r = spawnSync("npx", ["next", "build"], { stdio: "inherit", env: { ...process.env, ACE_APP_BUILD: "1" } });
  status = r.status ?? 1;
} finally {
  restore();
}
process.exit(status);
