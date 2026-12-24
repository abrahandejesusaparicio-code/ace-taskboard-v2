// "UDH-B1-001-FIS-014A-26-03-G2" → term 26-03: third quarter of 2026.

/** Anchored to the group, so "IMP-02-26-01-G2" reads 26-01 and not 02-26. */
export function termFrom(text: string): string | null {
  const m = text.match(/-(\d{2})-(\d{2})-G\d+/i);
  return m && Number(m[2]) >= 1 && Number(m[2]) <= 4 ? `${m[1]}-${m[2]}` : null;
}

const ROMAN = ["", "I", "II", "III", "IV"];

export function termLabel(term: string | null, lang: "es" | "en" = "es"): string {
  if (!term) return lang === "es" ? "Sin periodo" : "No term";
  const [yy, n] = term.split("-").map(Number);
  return lang === "es" ? `${ROMAN[n] ?? n} cuatrimestre ${2000 + yy}` : `Term ${ROMAN[n] ?? n}, ${2000 + yy}`;
}

export const termShort = (term: string | null) => {
  if (!term) return "–";
  const [yy, n] = term.split("-").map(Number);
  return `${ROMAN[n] ?? n} · ${2000 + yy}`;
};

/** Newest first; courses without a term go last. */
export const compareTerms = (a: string | null, b: string | null) => (a === b ? 0 : a == null ? 1 : b == null ? -1 : b.localeCompare(a));

const monday = (at: number) => {
  const d = new Date(at);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
};

const middle = (list: number[]) => list.sort((a, b) => a - b)[Math.floor(list.length / 2)];

/**
 * Which week of the term it is, counted from Monday. null outside the term or without
 * dates. It goes by the date most courses share: now and then one is off by a whole year.
 */
export function termWeek(courses: { startsAt: number | null; endsAt: number | null }[], now: number): { week: number; of: number } | null {
  const dated = courses.filter((c) => c.startsAt && c.endsAt);
  if (!dated.length) return null;
  const start = middle(dated.map((c) => c.startsAt!));
  const end = middle(dated.map((c) => c.endsAt!));
  if (now < start || now > end) return null;
  const week = (at: number) => Math.round((monday(at) - monday(start)) / (7 * 86_400_000)) + 1;
  return { week: week(now), of: week(end) };
}
