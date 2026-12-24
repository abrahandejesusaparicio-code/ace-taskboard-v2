// The AI step, for university emails that aren't a known Moodle pattern
// (professors' messages, direct mail). Runs Codex CLI signed in with ChatGPT —
// no API key, no per-use charges — read-only and with a JSON schema, and only
// proposes: the result is validated here and applied through ace-ops.

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Ops, Priority } from "../ace-ops/ops.ts";
import type { Email } from "./moodle.ts";

export interface Proposal {
  is_task: boolean;
  title: string | null;
  subject: string | null;
  due_date: string | null;
  due_time: string | null;
  priority: Priority | null;
  reason: string;
}

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["is_task", "title", "subject", "due_date", "due_time", "priority", "reason"],
  properties: {
    is_task: { type: "boolean" },
    title: { type: ["string", "null"] },
    subject: { type: ["string", "null"] },
    due_date: { type: ["string", "null"], description: "YYYY-MM-DD" },
    due_time: { type: ["string", "null"], description: "HH:MM 24h" },
    priority: { type: ["string", "null"], enum: ["high", "medium", "low", null] },
    reason: { type: "string" },
  },
};

const PROMPT = path.join(process.cwd(), "docs", "sorter-prompt.md");

export async function askCodex(email: Email, ops: Ops, today: string): Promise<Proposal> {
  const subjects = await ops.listSubjects();
  const pending = await ops.listTasks({ status: "pendientes" });
  const prompt = readFileSync(PROMPT, "utf8")
    .replace("{{TODAY}}", today)
    .replace("{{SUBJECTS}}", subjects.map((s) => `- ${s.name}`).join("\n") || "(ninguna)")
    .replace("{{PENDING}}", pending.map((t) => `- ${t.title}${t.due_date ? ` (vence ${t.due_date})` : ""}`).join("\n") || "(ninguna)")
    .replace("{{FROM}}", email.from)
    .replace("{{DATE}}", email.date)
    .replace("{{SUBJECT}}", email.subject)
    .replace("{{BODY}}", (email.body ?? email.snippet).slice(0, 4000));

  const dir = mkdtempSync(path.join(os.tmpdir(), "ace-sorter-"));
  try {
    const schema = path.join(dir, "schema.json");
    const out = path.join(dir, "out.json");
    writeFileSync(schema, JSON.stringify(SCHEMA));
    const r = spawnSync(
      "codex",
      ["exec", "--sandbox", "read-only", "--ephemeral", "--skip-git-repo-check", "--cd", dir, "--output-schema", schema, "--output-last-message", out, "-"],
      { input: prompt, encoding: "utf8", timeout: 180_000 },
    );
    if (r.status !== 0) throw new Error(`Codex falló (${r.status}): ${(r.stderr || "").slice(-400)}`);
    const p = JSON.parse(readFileSync(out, "utf8")) as Proposal;
    if (typeof p.is_task !== "boolean" || typeof p.reason !== "string") throw new Error("Codex devolvió un JSON incompleto");
    return p;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
