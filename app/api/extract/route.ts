import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { onlyOwner } from "@/lib/server/owner.ts";
import type { ExtractedTask, Priority } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_PDF_BYTES = 12 * 1024 * 1024; // 12 MB safety cap

/** Accent/case-fold a string for forgiving subject-name matching. */
function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();
}

function todayISO(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function buildSystemPrompt(subjectNames: string[]): string {
  const subjectBlock =
    subjectNames.length > 0
      ? `\nKnown subjects (choose the single best match by NAME, copy it exactly, or null):\n${subjectNames
          .map((n) => `- ${n}`)
          .join("\n")}`
      : "\nNo subject list was provided; always return null for subject.";

  return `You are an academic planning assistant for a Mechatronics Engineering student.
You read a to-do / planning document and turn it into a clean, actionable task list.
Today's date is ${todayISO()}.

Rules:
- Extract every concrete, actionable task. Merge obvious duplicates.
- Rewrite each task as a short, imperative line. If the document prefixes a task with a weekday (e.g. "martes:"), KEEP that prefix in the title.
- Assign a priority: "high", "medium", or "low".
  - Respect explicit priority headings in the document (HIGH / MID / LOW PRIORITY) when present.
  - Otherwise infer from urgency, deadlines, exams, and deliverables.
- "deadline": free-text deadline wording if mentioned (e.g. "tomorrow", "Friday"), else null.
- "due_date": a concrete calendar date in ISO "YYYY-MM-DD" ONLY when one can be confidently derived (an explicit date, or a clear relative reference resolved against today's date). Otherwise null. Do not guess.
- "subject": the best-matching subject NAME from the known list below, copied exactly. Use null if none clearly applies. Never invent a subject that is not in the list.
- Do not invent tasks that are not supported by the document.
- Return tasks ordered most-urgent first.${subjectBlock}`;
}

const TOOL_SCHEMA = {
  name: "record_tasks",
  description:
    "Record the structured list of tasks extracted from the document, each with a priority, optional deadline, optional concrete due date, and a predicted subject.",
  input_schema: {
    type: "object" as const,
    properties: {
      tasks: {
        type: "array",
        description: "All actionable tasks found in the document.",
        items: {
          type: "object",
          properties: {
            title: { type: "string", description: "Short imperative task description." },
            priority: {
              type: "string",
              enum: ["high", "medium", "low"],
              description: "Priority bucket for the task.",
            },
            deadline: {
              type: ["string", "null"],
              description: "Free-text deadline wording if mentioned, otherwise null.",
            },
            due_date: {
              type: ["string", "null"],
              description: 'Concrete date as "YYYY-MM-DD" when confidently derivable, else null.',
            },
            subject: {
              type: ["string", "null"],
              description:
                "Best-matching subject name from the provided list (copied exactly), or null.",
            },
          },
          required: ["title", "priority", "deadline", "due_date", "subject"],
          additionalProperties: false,
        },
      },
    },
    required: ["tasks"],
    additionalProperties: false,
  },
};

function sanitize(raw: unknown, subjectNames: string[]): ExtractedTask[] {
  const validPriorities: Priority[] = ["high", "medium", "low"];
  // Map folded name -> canonical name, so we only ever emit a name that exists.
  const canonical = new Map(subjectNames.map((n) => [fold(n), n]));
  const tasks = (raw as { tasks?: unknown })?.tasks;
  if (!Array.isArray(tasks)) return [];

  return tasks
    .map((t): ExtractedTask | null => {
      if (!t || typeof t !== "object") return null;
      const obj = t as Record<string, unknown>;
      const title = typeof obj.title === "string" ? obj.title.trim() : "";
      if (!title) return null;
      const priority = validPriorities.includes(obj.priority as Priority)
        ? (obj.priority as Priority)
        : "medium";
      const deadline =
        typeof obj.deadline === "string" && obj.deadline.trim().length > 0
          ? obj.deadline.trim()
          : null;
      const due_date =
        typeof obj.due_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(obj.due_date.trim())
          ? obj.due_date.trim()
          : null;
      const subject =
        typeof obj.subject === "string" ? canonical.get(fold(obj.subject)) ?? null : null;
      return { title: title.slice(0, 500), priority, deadline, due_date, subject };
    })
    .filter((t): t is ExtractedTask => t !== null);
}

/** Read the optional subjects payload the client posts alongside the PDF. */
function parseSubjectNames(value: FormDataEntryValue | null): string[] {
  if (typeof value !== "string" || !value) return [];
  try {
    const arr = JSON.parse(value);
    if (!Array.isArray(arr)) return [];
    return arr
      .map((s) => (s && typeof s === "object" ? (s as { name?: unknown }).name : null))
      .filter((n): n is string => typeof n === "string" && n.trim().length > 0)
      .map((n) => n.trim())
      .slice(0, 50);
  } catch {
    return [];
  }
}

export async function POST(request: Request) {
  const refused = await onlyOwner(request);
  if (refused) return refused;
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "Server is missing ANTHROPIC_API_KEY." },
      { status: 500 },
    );
  }

  let file: File | null = null;
  let subjectNames: string[] = [];
  try {
    const form = await request.formData();
    const value = form.get("file");
    if (value instanceof File) file = value;
    subjectNames = parseSubjectNames(form.get("subjects"));
  } catch {
    return NextResponse.json({ error: "Could not read upload." }, { status: 400 });
  }

  if (!file) {
    return NextResponse.json({ error: "No PDF file provided." }, { status: 400 });
  }
  if (file.type && file.type !== "application/pdf") {
    return NextResponse.json(
      { error: "Please upload a PDF file." },
      { status: 415 },
    );
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.byteLength === 0) {
    return NextResponse.json({ error: "The PDF is empty." }, { status: 400 });
  }
  if (bytes.byteLength > MAX_PDF_BYTES) {
    return NextResponse.json(
      { error: "PDF is too large (max 12 MB)." },
      { status: 413 },
    );
  }

  const base64 = bytes.toString("base64");
  const anthropic = new Anthropic({ apiKey });

  try {
    const message = await anthropic.messages.create({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 4096,
      system: buildSystemPrompt(subjectNames),
      tools: [TOOL_SCHEMA],
      tool_choice: { type: "tool", name: "record_tasks" },
      messages: [
        {
          role: "user",
          content: [
            {
              type: "document",
              source: {
                type: "base64",
                media_type: "application/pdf",
                data: base64,
              },
            },
            {
              type: "text",
              text: "Extract every actionable task from this document, categorize each by priority, and call record_tasks with the result.",
            },
          ],
        },
      ],
    });

    const toolUse = message.content.find((b) => b.type === "tool_use");
    if (!toolUse || toolUse.type !== "tool_use") {
      return NextResponse.json(
        { error: "The AI did not return a task list. Try a clearer document." },
        { status: 502 },
      );
    }

    const tasks = sanitize(toolUse.input, subjectNames);
    if (tasks.length === 0) {
      return NextResponse.json(
        { error: "No tasks were found in that document." },
        { status: 422 },
      );
    }

    return NextResponse.json({ tasks });
  } catch (err) {
    const status =
      err instanceof Anthropic.APIError && typeof err.status === "number"
        ? err.status
        : 500;
    const detail =
      err instanceof Anthropic.APIError ? err.message : "Unexpected error analyzing the PDF.";
    // eslint-disable-next-line no-console
    console.error("PDF extraction failed:", detail);
    return NextResponse.json(
      { error: "Could not analyze the PDF. " + detail },
      { status: status >= 400 && status < 600 ? status : 500 },
    );
  }
}
