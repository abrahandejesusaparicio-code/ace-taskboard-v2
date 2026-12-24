// Reads Universidad Latina de Panamá emails (Moodle notifications and the Moodle
// calendar mirrored into Google Calendar) into events the planner can act on.
// Deterministic: no AI here. Anything that isn't a known Moodle pattern but
// comes from a ulatina.edu.pa address is handed to the AI step ("ai").

export interface Email {
  id: string;
  /** ISO timestamp the email was received. */
  date: string;
  from: string;
  subject: string;
  snippet: string;
  /** Full plain-text body, when available (Gmail); the snippet is truncated. */
  body?: string;
}

export interface Course {
  /** Short code that identifies the course, e.g. "FIS-014A". */
  code: string;
  /** e.g. "Física Aplicada II", when the email names it. */
  name?: string;
}

export interface Due {
  date: string; // YYYY-MM-DD
  time: string; // HH:MM, 24h
}

export interface Item {
  title: string;
  course?: Course;
  due?: Due;
}

export type MoodleEvent =
  | ({ kind: "due" } & Item)
  | ({ kind: "submitted" } & Item)
  | ({ kind: "overdue" } & Item)
  | ({ kind: "cancelled" } & Item)
  | ({ kind: "feedback" } & Item)
  | ({ kind: "opens" } & Item)
  | { kind: "digest"; items: Item[] }
  | { kind: "ai"; reason: string }
  | { kind: "ignored"; reason: string };

/** Only these senders are read at all. */
export const GMAIL_QUERY = '(from:ulatina.edu.pa OR (from:calendar-notification@google.com "moodle.ulatina.edu.pa"))';

const MONTHS: Record<string, number> = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
  ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, sept: 9, oct: 10, nov: 11, dic: 12,
};

const pad = (n: number) => String(n).padStart(2, "0");

const decode = (s: string) =>
  s
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");

/** Collapse Moodle's double spaces; keep the original wording. */
const clean = (s: string) => decode(s).replace(/\s+/g, " ").trim();

/** Drop the markers the 7-day digest puts before titles: "* TALLER 6", "[1] * EXAMEN 1". */
const bare = (s: string) => clean(s).replace(/^(?:\[\d+\]\s*)?\*\s*/, "");

/** Google Calendar cuts long titles: "DISENE UN PROGRAMA EN C++ QUE CARGUE UN AR...". */
export const isTruncated = (title: string) => /(?:\.\.\.|…)$/.test(title.trim());

/** Lowercase, no accents, no punctuation, single spaces: how titles are compared. */
export function normalizeTitle(s: string): string {
  return bare(s)
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9#]+/g, " ")
    .trim();
}

/** "TALLER POTENCIAL ELECTRICO" → "Taller Potencial Electrico" (Moodle titles are often all caps). */
export function prettyTitle(s: string): string {
  const t = bare(s);
  const letters = t.replace(/\bNo\./g, "").replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, "");
  if (!letters || letters !== letters.toUpperCase()) return t;
  const small = new Set(["de", "del", "la", "el", "en", "y", "con", "un", "una", "que", "a", "los", "las", "por", "para"]);
  return t
    .toLowerCase()
    .split(" ")
    .map((w, i) => (i > 0 && small.has(w) ? w : w.replace(/^\p{L}/u, (c) => c.toUpperCase())))
    .join(" ")
    .replace(/\bc\+\+/gi, "C++")
    // Roman numerals stay uppercase: "PARCIAL II" → "Parcial II", not "Parcial Ii"
    .replace(/(?<=\s)(?:Ii|Iii|Iv|Vi|Vii|Viii|Ix)(?=\s|$)/g, (r) => r.toUpperCase())
    .replace(/\bNo\.\s*/g, "No. ");
}

export const externalId = (course: Course | undefined, title: string) => `moodle:${course?.code ?? "?"}:${normalizeTitle(title)}`;

/** The longer key, with the activity's own number in Moodle: for when the plain one is taken. */
export const exactId = (course: Course | undefined, title: string, cmid: number) => `${externalId(course, title)}:${cmid}`;
/** The activity's number in a longer key, or null. */
export const cmidOf = (key?: string | null): number | null => Number(/^moodle:[^:]*:[^:]*:(\d+)$/.exec(key ?? "")?.[1]) || null;

/**
 * The key of everything one course has, by its number in Moodle. Teachers do repeat titles:
 * the first activity keeps the plain key and the others get the longer one, so that each is
 * a task of its own.
 */
export function externalIds(list: { cmid: number; title: string; course?: Course }[]): Map<number, string> {
  const out = new Map<number, string>();
  const taken = new Set<string>();
  for (const a of [...list].sort((x, y) => x.cmid - y.cmid)) {
    if (out.has(a.cmid)) continue;
    const key = externalId(a.course, a.title);
    out.set(a.cmid, taken.has(key) ? exactId(a.course, a.title, a.cmid) : key);
    taken.add(key);
  }
  return out;
}

/** "viernes, 16 de octubre de 2026, 18:00" (time optional). */
export function parseLongDate(s: string): Due | undefined {
  const m = s.match(/(\d{1,2}) de ([a-záéíóú]+) de (\d{4})(?:,?\s*(\d{1,2}):(\d{2}))?/i);
  if (!m) return undefined;
  const month = MONTHS[m[2].toLowerCase()];
  if (!month) return undefined;
  return { date: `${m[3]}-${pad(month)}-${pad(+m[1])}`, time: m[4] ? `${pad(+m[4])}:${m[5]}` : "23:59" };
}

/** "vie 16 de oct de 2026 6pm" / "12am" / "11:59pm" (Google Calendar subjects). */
function parseCalendarDate(s: string): Due | undefined {
  const m = s.match(/(\d{1,2}) de ([a-z]{3,4})\.? de (\d{4})\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);
  if (!m) return undefined;
  const month = MONTHS[m[2].toLowerCase()];
  if (!month) return undefined;
  let h = +m[4] % 12;
  if (m[6].toLowerCase() === "pm") h += 12;
  return { date: `${m[3]}-${pad(month)}-${pad(+m[1])}`, time: `${pad(h)}:${m[5] ?? "00"}` };
}

/** "11:59 PM" → "23:59". */
function parseClock(s: string): string | undefined {
  const m = s.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!m) return undefined;
  let h = +m[1] % 12;
  if (m[3].toUpperCase() === "PM") h += 12;
  return `${pad(h)}:${m[2]}`;
}

/** "UDH-B1-001-FIS-014A-26-03-G2 - Física Aplicada II" → { code: "FIS-014A", name } */
export function findCourse(text: string): Course | undefined {
  const m = text.match(/UDH-[A-Z0-9]+-\d{3}-([A-Z]{2,4}-\d{2,3}[A-Z]?)(?:-[A-Z0-9]+)*/);
  if (!m) return undefined;
  const rest = text.slice(m.index! + m[0].length);
  const name = rest.match(/^\s+-\s+(.+?)(?=\s+(?:vence|venció|abre|Vencimiento|Apertura)(?![\p{L}])|\.|$)/iu)?.[1].trim();
  return { code: m[1], ...(name ? { name } : {}) };
}

export function classify(email: Email): MoodleEvent {
  const subject = clean(email.subject);
  const text = clean(email.body ?? email.snippet);
  const from = email.from.toLowerCase();
  const course = findCourse(text);

  if (from.includes("calendar-notification@google.com")) {
    let m = subject.match(/^Evento cancelado: Vencimiento de (.+?) (?:lun|mar|mié|mie|jue|vie|sáb|sab|dom)\.? \d/i);
    if (m) return { kind: "cancelled", title: m[1], due: parseCalendarDate(subject) };
    m = subject.match(/^Nuevo evento: Vencimiento de (.+?) (?:lun|mar|mié|mie|jue|vie|sáb|sab|dom)\.? \d/i);
    if (m) return { kind: "due", title: m[1], due: parseCalendarDate(subject) };
    return { kind: "ignored", reason: "evento de calendario que no es un vencimiento" };
  }

  if (!from.endsWith("ulatina.edu.pa")) return { kind: "ignored", reason: "no es de la Universidad Latina" };

  let m = subject.match(/^Usted ha realizado su entrega en la tarea (.+)$/i);
  if (m) return { kind: "submitted", title: m[1], course };

  m = subject.match(/^Vence el (.+?\d{1,2}:\d{2}): (.+)$/i);
  if (m) return { kind: "due", title: m[2], course, due: parseLongDate(m[1]) };

  m = subject.match(/^Vencida: (.+)$/i);
  if (m) return { kind: "overdue", title: m[1], course, due: parseLongDate(text) };

  m = subject.match(/^Abre en (.+?\d{1,2}:\d{2}): (.+)$/i);
  if (m) {
    const closes = text.match(/Cierre:\s*([^]+?\d{4}(?:,\s*\d{1,2}:\d{2})?)/i);
    return { kind: "opens", title: m[2], course, due: closes ? parseLongDate(closes[1]) : undefined };
  }

  if (/^Tiene tareas con fecha de entrega en \d+ d[ií]as$/i.test(subject)) {
    const day = text.match(/vencer[aá]n en ([^.]+?\d{4})/i);
    const date = day ? parseLongDate(day[1])?.date : undefined;
    const items: Item[] = [];
    const rx = /(?:\d{4}\.\s+|actividad\s+)(.+?) en curso (UDH-\S+ - .+?) Vencimiento: (\d{1,2}:\d{2}\s*[AP]M)/gi;
    for (const it of text.matchAll(rx)) {
      const time = parseClock(it[3]);
      items.push({ title: it[1].trim(), course: findCourse(it[2] + " vence"), due: date && time ? { date, time } : undefined });
    }
    return items.length ? { kind: "digest", items } : { kind: "ai", reason: "aviso de 7 días que no se pudo leer" };
  }

  m = subject.match(/^(.+?) ha hecho un comentario en la tarea (.+)$/i);
  if (m) return { kind: "feedback", title: m[2], course };

  if (/^Resumen del foro/i.test(subject)) return { kind: "ignored", reason: "resumen del foro" };
  if (/^Mensaje nuevo de \(/i.test(subject)) return { kind: "ai", reason: "mensaje de un profesor en Moodle" };
  if (from.startsWith("no_reply@")) return { kind: "ai", reason: "aviso de Moodle con un formato desconocido" };
  return { kind: "ai", reason: "correo directo de la universidad" };
}
