// The automatic organizer: ULatina's Moodle → ACE (docs/ace-chatgpt-integration.md).
//
//   node scripts/sorter.ts [--dry] [--prod]  # Moodle API (default): pending work, submissions, overdue
//
// Legacy email sources (replaced by the Moodle API, kept for now):
//   node scripts/sorter.ts --fixtures lib/sorter/fixtures/moodle-2026-10.json --dry
//   node scripts/sorter.ts --gmail [--days 14] [--ai] [--dry]
//   node scripts/sorter.ts --gmail --prod     # writes to the live Supabase (service-role env)
//
// Default target is the local data file (.ace-local/db.json) the dev server shows.
// --dry runs everything against an in-memory copy and writes nothing.

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createOps } from "../lib/ace-ops/ops.ts";
import { fileStore } from "../lib/ace-ops/fileStore.ts";
import { MemoryStore, type Store } from "../lib/ace-ops/store.ts";
import { supabaseStore } from "../lib/ace-ops/supabaseStore.ts";
import { GMAIL_QUERY, type Email } from "../lib/sorter/moodle.ts";
import type { Caller, MoodleSource } from "../lib/sorter/moodleSource.ts";
import { Sorter, summary, type LogLine } from "../lib/sorter/plan.ts";

const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const value = (f: string) => {
  const i = args.indexOf(f);
  return i >= 0 ? args[i + 1] : undefined;
};

// Escritorio (si hay) y, con NTFY_TOPIC en el env, el teléfono (ntfy): en el servidor no hay escritorio.
async function notify(title: string, body: string) {
  spawnSync("notify-send", ["-a", "ACE", title, body], { stdio: "ignore" });
  const topic = process.env.NTFY_TOPIC;
  if (!topic) return;
  await fetch("https://ntfy.sh/", {
    method: "POST",
    body: JSON.stringify({ topic, title, message: body || title, tags: ["books"] }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => {});
}

function targetStore(): Store {
  const target: Store = flag("--prod") ? supabaseStore() : fileStore;
  return flag("--dry") ? new MemoryStore(target, `simulación sobre ${target.label}`) : target;
}

async function moodle() {
  const { call, moodleSourceWith, moodleToken } = await import("../lib/sorter/moodleApi.ts");
  const { syncMoodle } = await import("../lib/sorter/moodleSync.ts");
  const { runner } = await import("../lib/moodle/run.ts");
  const store = targetStore();
  console.log(`ACE · organizador (Moodle) — destino: ${store.label}`);
  const { recordSync } = await import("../lib/sorter/syncStatus.ts");
  let log;
  // What the board and the folders both need is asked once.
  const ask = runner((fn, params) => call(moodleToken(), fn, params));
  const source = moodleSourceWith(ask);
  try {
    log = await syncMoodle(createOps(store), source);
  } catch (e) {
    if (!flag("--dry")) await recordSync(store, false, (e as Error).message);
    throw e;
  }
  for (const l of log) console.log(`${ICON[l.action]} ${l.action.padEnd(12)} ${l.text}`);
  const s = summary(log.map((l) => ({ ...l, email: undefined as never, event: "due" as const })));
  console.log(`\nResumen: ${s}${flag("--dry") ? " (simulación: no se escribió nada)" : ""}`);
  if (!flag("--dry")) await recordSync(store, true, s);
  if (flag("--dry")) return;
  // one notification per new assignment, then due-soon/overdue reminders
  for (const l of log.filter((x) => x.action === "creada")) await notify("Nueva entrega en Moodle", l.text.replace(/"/g, ""));
  await remind(createOps(store));
  await folders(ask, source);
}

/** The folders of the term, when the student chose one in the app and the app is closed. The board is already up to date: trouble here isn't a failure. */
async function folders(ask: Caller, source: MoodleSource) {
  const { prepareFolders } = await import("../lib/folders/organizer.ts");
  try {
    for (const { term, folders, files, trouble } of (await prepareFolders(ask, source)) ?? []) {
      console.log(`\nCarpetas ${term}: ${folders} revisadas, archivos nuevos: ${files}`);
      for (const line of trouble) console.log(`${ICON.aviso} ${line}`);
    }
  } catch (e) {
    console.log(`\nCarpetas: ${(e as Error).message}`);
  }
}

/**
 * Due-soon (≤24 h) and overdue reminders for every open task with a date, Moodle's or
 * typed by hand, each sent once (state: ~/.local/state/ace-sorter/reminded.json).
 */
async function remind(ops: ReturnType<typeof createOps>) {
  const { mkdirSync, writeFileSync, existsSync } = await import("node:fs");
  const { homedir } = await import("node:os");
  const dir = `${process.env.XDG_STATE_HOME || `${homedir()}/.local/state`}/ace-sorter`;
  const file = `${dir}/reminded.json`;
  const sent = new Set<string>(existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : []);
  const now = Date.now();
  const open = (await ops.listTasks()).filter((t) => !t.completed && t.due_date);
  const keep = new Set<string>();
  for (const t of open) {
    const due = Date.parse(`${t.due_date}T${t.due_time ?? "23:59"}:00-05:00`);
    const left = due - now;
    const key = left <= 0 ? `late:${t.id}` : left <= 24 * 3600_000 ? `24h:${t.id}` : null;
    for (const k of sent) if (k.endsWith(t.id)) keep.add(k);
    if (!key) continue;
    keep.add(key);
    if (sent.has(key)) continue;
    const when = new Date(due).toLocaleString("es-PA", { timeZone: "America/Panama", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
    await notify(left <= 0 ? "Vencida sin entregar" : "Vence en menos de 24 h", `${t.title} · ${when}`);
  }
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, JSON.stringify([...keep]));
}

async function main() {
  if (!value("--fixtures") && !flag("--gmail")) return moodle();
  let emails: Email[];
  if (value("--fixtures")) emails = JSON.parse(readFileSync(value("--fixtures")!, "utf8"));
  else if (flag("--gmail")) {
    const { fetchEmails } = await import("../lib/sorter/gmail.ts");
    emails = await fetchEmails(GMAIL_QUERY, Number(value("--days") ?? 14));
  } else return;

  const store = targetStore();
  const ops = createOps(store);
  const sorter = new Sorter(ops);
  console.log(`ACE · organizador — ${emails.length} correos · destino: ${store.label}`);

  const today = new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);
  const onAi = flag("--ai")
    ? async (email: Email) => {
        const { askCodex } = await import("../lib/sorter/codex.ts");
        try {
          const p = await askCodex(email, ops, today);
          if (!p.is_task || !p.title) {
            sorter.log.push({ email, event: "ai", action: "ignorado", text: `IA: ${p.reason}` });
            return;
          }
          const { task } = await ops.createTask({
            title: p.title,
            subject_id: p.subject,
            due_date: p.due_date,
            due_time: p.due_time,
            priority: p.priority ?? undefined,
            source: "email",
            external_id: `email:${email.id}`,
          });
          sorter.log.push({ email, event: "ai", action: "creada", text: `IA: "${task.title}" — ${p.reason}`, taskId: task.id });
        } catch (e) {
          sorter.log.push({ email, event: "ai", action: "aviso", text: `IA no disponible: ${(e as Error).message}` });
        }
      }
    : undefined;

  const log = await sorter.run(emails, { onAi });
  print(log);
  const s = summary(log);
  console.log(`\nResumen: ${s}${flag("--dry") ? " (simulación: no se escribió nada)" : ""}`);
  if (!flag("--dry") && s !== "sin cambios") await notify("ACE se actualizó", s);
}

const ICON: Record<LogLine["action"], string> = {
  creada: "＋",
  actualizada: "↻",
  completada: "✓",
  nota: "✎",
  "sin cambios": "·",
  ignorado: "–",
  aviso: "!",
  "pendiente IA": "?",
};

function print(log: LogLine[]) {
  for (const l of log) {
    const day = l.email.date.slice(5, 10);
    console.log(`${ICON[l.action]} ${day}  ${l.action.padEnd(12)} ${l.text}`);
  }
}

main().catch(async (e) => {
  console.error("El organizador falló:", e instanceof Error ? e.message : e);
  await notify("ACE: el organizador falló", e instanceof Error ? e.message : String(e));
  process.exit(1);
});
