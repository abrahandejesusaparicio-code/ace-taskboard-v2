import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { onlyOwner } from "@/lib/server/owner.ts";
import type { DayOfWeek, ParsedSchedule } from "@/lib/scheduleTypes";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_PDF_BYTES = 12 * 1024 * 1024; // 12 MB safety cap

const VALID_DAYS: DayOfWeek[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];

/** Spanish (and accent-stripped) day names → canonical English DayOfWeek. */
const DAY_ALIASES: Record<string, DayOfWeek> = {
  lunes: "monday",
  martes: "tuesday",
  miercoles: "wednesday",
  jueves: "thursday",
  viernes: "friday",
  sabado: "saturday",
  domingo: "sunday",
  mon: "monday",
  tue: "tuesday",
  wed: "wednesday",
  thu: "thursday",
  fri: "friday",
  sat: "saturday",
  sun: "sunday",
};

function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();
}

function normalizeDay(value: unknown): DayOfWeek | null {
  if (typeof value !== "string") return null;
  const f = fold(value);
  if ((VALID_DAYS as string[]).includes(f)) return f as DayOfWeek;
  return DAY_ALIASES[f] ?? null;
}

/** Coerce loose "8:00", "8.00", "14h30" forms into strict 24h "HH:MM". */
function normalizeTime(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const m = /^(\d{1,2})[:.h]?(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

const SYSTEM_PROMPT = `You are a university class-schedule extractor for Latin American (especially Panamanian) universities.
You read a student's enrollment / schedule PDF and turn it into clean structured data.

Known Panamanian universities (normalise the name to one of these when it matches):
- Universidad de Panamá (UP)
- Universidad Tecnológica de Panamá (UTP)
- Universidad Latina de Panamá
- Universidad Autónoma de Chiriquí (UNACHI)
- Universidad Santa María La Antigua (USMA)
- Universidad Interamericana de Panamá (UIP)
- Universidad del Istmo (UDI)
- Universidad Especializada de las Américas (UDELAS)
- Universidad Marítima Internacional de Panamá (UMIP)
- Universidad Metropolitana de Educación, Ciencia y Tecnología (UMECIT)
- Columbus University
- Florida State University Panama
- Nova Southeastern University Panama
- Universidad Católica Santa Rosa de Lima
- Universidad Americana (UA)

Rules:
- Times MUST be 24-hour "HH:MM" (e.g. 08:00, 14:30, 20:00).
- Days MUST be lowercase English: monday tuesday wednesday thursday friday saturday sunday.
  Spanish maps: lunes=monday, martes=tuesday, miércoles=wednesday, jueves=thursday, viernes=friday, sábado=saturday, domingo=sunday.
- Each class meeting on a distinct day or time slot is a SEPARATE entry.
- Keep course codes exactly as printed (e.g. "MAT-201").
- For any missing field use an empty string "".
- Do not invent classes that are not in the document.`;

const TOOL_SCHEMA = {
  name: "record_schedule",
  description:
    "Record the full parsed class schedule: the student, their enrolled courses, and every weekly class block.",
  input_schema: {
    type: "object" as const,
    properties: {
      university: { type: "string", description: "University name as shown in the PDF." },
      studentName: { type: "string", description: "Full student name, or empty string." },
      studentId: { type: "string", description: "Student ID number, or empty string." },
      degree: { type: "string", description: "Program / degree name, or empty string." },
      courses: {
        type: "array",
        description: "Every enrolled course (deduplicated).",
        items: {
          type: "object",
          properties: {
            code: { type: "string" },
            name: { type: "string" },
            group: { type: "string" },
            modality: { type: "string", description: 'e.g. "Presencial", "Virtual".' },
            professor: { type: "string" },
            status: { type: "string", description: 'e.g. "Regular", "Pre-matriculado".' },
          },
          required: ["code", "name", "group", "modality", "professor", "status"],
          additionalProperties: false,
        },
      },
      entries: {
        type: "array",
        description: "Every weekly class block.",
        items: {
          type: "object",
          properties: {
            courseCode: { type: "string" },
            courseName: { type: "string" },
            professor: { type: "string" },
            classroom: { type: "string" },
            day: {
              type: "string",
              enum: VALID_DAYS,
              description: "Lowercase English day of week.",
            },
            startTime: { type: "string", description: '24h "HH:MM".' },
            endTime: { type: "string", description: '24h "HH:MM".' },
            group: { type: "string" },
            modality: { type: "string" },
          },
          required: [
            "courseCode",
            "courseName",
            "professor",
            "classroom",
            "day",
            "startTime",
            "endTime",
            "group",
            "modality",
          ],
          additionalProperties: false,
        },
      },
    },
    required: ["university", "studentName", "studentId", "degree", "courses", "entries"],
    additionalProperties: false,
  },
};

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function sanitize(raw: unknown): ParsedSchedule | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;

  const courses = Array.isArray(obj.courses)
    ? obj.courses
        .map((c) => {
          if (!c || typeof c !== "object") return null;
          const o = c as Record<string, unknown>;
          const code = str(o.code);
          const name = str(o.name);
          if (!code && !name) return null;
          return {
            code,
            name,
            group: str(o.group),
            modality: str(o.modality),
            professor: str(o.professor),
            status: str(o.status),
          };
        })
        .filter((c): c is NonNullable<typeof c> => c !== null)
    : [];

  const entries = Array.isArray(obj.entries)
    ? obj.entries
        .map((e) => {
          if (!e || typeof e !== "object") return null;
          const o = e as Record<string, unknown>;
          const day = normalizeDay(o.day);
          const startTime = normalizeTime(o.startTime);
          const endTime = normalizeTime(o.endTime);
          const courseName = str(o.courseName);
          if (!day || !startTime || !endTime || !courseName) return null;
          return {
            courseCode: str(o.courseCode) || courseName.slice(0, 12).toUpperCase(),
            courseName,
            professor: str(o.professor),
            classroom: str(o.classroom),
            day,
            startTime,
            endTime,
            group: str(o.group),
            modality: str(o.modality),
          };
        })
        .filter((e): e is NonNullable<typeof e> => e !== null)
    : [];

  if (entries.length === 0) return null;

  return {
    university: str(obj.university),
    studentName: str(obj.studentName),
    studentId: str(obj.studentId),
    degree: str(obj.degree),
    courses,
    entries,
  };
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
  let universityHint = "";
  try {
    const form = await request.formData();
    const value = form.get("file");
    if (value instanceof File) file = value;
    universityHint = str(form.get("university"));
  } catch {
    return NextResponse.json({ error: "Could not read upload." }, { status: 400 });
  }

  if (!file) {
    return NextResponse.json({ error: "No PDF file provided." }, { status: 400 });
  }
  if (file.type && file.type !== "application/pdf") {
    return NextResponse.json({ error: "Please upload a PDF file." }, { status: 415 });
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.byteLength === 0) {
    return NextResponse.json({ error: "The PDF is empty." }, { status: 400 });
  }
  if (bytes.byteLength > MAX_PDF_BYTES) {
    return NextResponse.json({ error: "PDF is too large (max 12 MB)." }, { status: 413 });
  }

  const base64 = bytes.toString("base64");
  const anthropic = new Anthropic({ apiKey });
  const hint = universityHint
    ? `The student says they attend "${universityHint}". Prefer that institution's schedule conventions.`
    : "The university is unknown — infer it from the document.";

  try {
    const message = await anthropic.messages.create({
      model: "claude-sonnet-4-6",
      max_tokens: 4096,
      system: SYSTEM_PROMPT,
      tools: [TOOL_SCHEMA],
      tool_choice: { type: "tool", name: "record_schedule" },
      messages: [
        {
          role: "user",
          content: [
            {
              type: "document",
              source: { type: "base64", media_type: "application/pdf", data: base64 },
            },
            {
              type: "text",
              text: `${hint}\n\nExtract the full schedule from this PDF and call record_schedule with the result.`,
            },
          ],
        },
      ],
    });

    const toolUse = message.content.find((b) => b.type === "tool_use");
    if (!toolUse || toolUse.type !== "tool_use") {
      return NextResponse.json(
        { error: "The AI did not return a schedule. Try a clearer document." },
        { status: 502 },
      );
    }

    const schedule = sanitize(toolUse.input);
    if (!schedule) {
      return NextResponse.json(
        { error: "No class schedule could be read from that document." },
        { status: 422 },
      );
    }

    return NextResponse.json({ schedule });
  } catch (err) {
    const status =
      err instanceof Anthropic.APIError && typeof err.status === "number" ? err.status : 500;
    const detail =
      err instanceof Anthropic.APIError ? err.message : "Unexpected error analyzing the PDF.";
    // eslint-disable-next-line no-console
    console.error("Schedule extraction failed:", detail);
    return NextResponse.json(
      { error: "Could not analyze the schedule PDF. " + detail },
      { status: status >= 400 && status < 600 ? status : 500 },
    );
  }
}
