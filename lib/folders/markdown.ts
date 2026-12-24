// A teacher's text as Markdown, to read it and work on it without Moodle: the same words in
// the same order. It is made from the small tree of lib/html.ts, so nothing can run in it.

import { plainText, type HtmlElement, type HtmlNode } from "../html.ts";

export interface Places {
  /** Where a link goes from here. */
  link(to: string): string;
  /** Where a picture is. null: it can only be seen in Moodle. */
  picture(to: string | undefined): string | null;
  words: { picture: string; missing: string; watch: (site: string) => string };
}

interface Context extends Places {
  /** How much the teacher's headings go down, to stay under the ones of the page. */
  lower: number;
  /** Inside a cell or a heading everything goes on one line. */
  flat: boolean;
  /** Marks already open: bold inside bold is still bold. */
  open: string[];
}
interface Block {
  text: string;
  list?: boolean;
}

const INLINE = new Set(["b", "i", "u", "s", "sub", "sup", "code", "a", "img", "media", "br"]);
const isInline = (n: HtmlNode) => typeof n === "string" || INLINE.has(n.tag);
const elements = (n: HtmlElement) => n.children.filter((c): c is HtmlElement => typeof c !== "string");
const levels = (nodes: HtmlNode[]): number[] => nodes.flatMap((n) => (typeof n === "string" ? [] : n.tag === "h" ? [n.level!] : levels(n.children)));

/** `under`: the level of the heading these go below. */
export function toMarkdown(nodes: HtmlNode[], places: Places, under = 2): string {
  const top = Math.min(6, ...levels(nodes));
  return join(blocks(nodes, { ...places, lower: under + 1 - top, flat: false, open: [] }));
}

const join = (all: Block[]) => all.map((b) => b.text).join("\n\n");

function blocks(nodes: HtmlNode[], c: Context): Block[] {
  const out: Block[] = [];
  let line: HtmlNode[] = [];
  const endLine = () => {
    out.push({ text: paragraph(line, c) });
    line = [];
  };
  for (const n of nodes) {
    if (isInline(n)) {
      line.push(n);
      continue;
    }
    endLine();
    const el = n as HtmlElement;
    if (el.tag === "p") out.push({ text: paragraph(el.children, c) });
    else if (el.tag === "h") {
      const text = inline(el.children, { ...c, flat: true }).trim();
      out.push({ text: !text ? "" : c.flat ? `**${text}**` : `${"#".repeat(Math.min(6, Math.max(1, el.level! + c.lower)))} ${text}` });
    } else if (el.tag === "pre") out.push({ text: c.flat ? code(preText(el.children)) : fence(preText(el.children)) });
    else if (el.tag === "ul" || el.tag === "ol") out.push({ text: list(el, c), list: true });
    else if (el.tag === "quote") out.push({ text: c.flat ? join(blocks(el.children, c)) : join(blocks(el.children, c)).replace(/^/gm, "> ").replace(/^> $/gm, ">") });
    else if (el.tag === "table") out.push({ text: table(el, c) });
    else if (el.tag === "hr") out.push({ text: "---" });
    else out.push(...blocks(el.children, c));
  }
  endLine();
  return numbered(out.filter((b) => b.text));
}

/** Numbered lists in a row would become a single one, with other numbers. Each keeps its own. */
function numbered(all: Block[]): Block[] {
  let before: { sign: string; next: number } | null = null;
  return all.map((b) => {
    const [, first, sign] = /^(\d{1,9})([.)])\s/.exec(b.text) ?? [];
    const joins = first && before?.sign === sign && (b.list || Number(first) !== before.next);
    // Written by hand, the number is part of the text. In a real list it is only a mark, and another sign starts a new one.
    if (joins && !b.list) return (before = null), { text: b.text.replace(sign, `\\${sign}`) };
    const other = joins ? (sign === "." ? ")" : ".") : sign;
    const text = joins ? b.text.replace(/^(\d+)[.)]/gm, `$1${other}`) : b.text;
    before = first ? { sign: other, next: Number([...text.matchAll(/^\d+/gm)].at(-1)![0]) + 1 } : null;
    return { ...b, text };
  });
}

function list(el: HtmlElement, c: Context): string {
  let at = el.start ?? 1;
  const items = elements(el).map((item) => {
    const mark = el.tag === "ol" ? `${at++}. ` : "- ";
    // A list inside goes right under its text; another paragraph needs some air.
    const inside = blocks(item.tag === "li" ? item.children : [item], c).reduce((text, b) => (text ? `${text}${b.list ? "\n" : "\n\n"}${b.text}` : b.text), "");
    return mark + inside.replace(/\n(?=[^\n])/g, `\n${" ".repeat(mark.length)}`);
  });
  return items.join(items.some((i) => i.includes("\n\n")) ? "\n\n" : "\n");
}

function table(el: HtmlElement, c: Context): string {
  const rows = elements(el).filter((r) => r.tag === "row");
  // A frame drawn with a table: what matters is inside.
  if (rows.every((r) => r.children.length <= 1)) return join(blocks(rows.flatMap((r) => elements(r).flatMap((x) => x.children)), c));
  const grid: string[][] = rows.map(() => []);
  rows.forEach((row, y) => {
    let x = 0;
    for (const cell of elements(row)) {
      while (grid[y][x] != null) x++;
      const { cols = 1, rows: tall = 1 } = cell;
      for (let dy = 0; dy < tall && y + dy < rows.length; dy++) for (let dx = 0; dx < cols; dx++) grid[y + dy][x + dx] = "";
      grid[y][x] = blocks(cell.children, { ...c, flat: true }).map((b) => b.text).join("<br>").replace(/\s*\n\s*/g, "<br>").replace(/\|/g, "\\|");
      x += cols;
    }
  });
  const wide = Math.max(...grid.map((r) => r.length));
  const line = (r: string[]) => `| ${Array.from({ length: wide }, (_, i) => r[i] ?? "").join(" | ")} |`;
  return [line(grid[0]), `|${" --- |".repeat(wide)}`, ...grid.slice(1).map(line)].join("\n");
}

const preText = (nodes: HtmlNode[]): string => nodes.map((n) => (typeof n === "string" ? n : n.tag === "br" ? "\n" : preText(n.children))).join("");
const ticks = (text: string, least: number) => "`".repeat(Math.max(least, 1 + Math.max(0, ...[...text.matchAll(/`+/g)].map((m) => m[0].length))));
function fence(text: string): string {
  const mark = ticks(text, 3);
  return `${mark}\n${text.replace(/^\n+|\s+$/g, "")}\n${mark}`;
}
function code(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const mark = ticks(flat, 1);
  const room = /^`|`$/.test(flat) ? " " : "";
  return flat && `${mark}${room}${flat}${room}${mark}`;
}

/** One paragraph. What would read as something else at the beginning of a line is escaped. */
function paragraph(nodes: HtmlNode[], c: Context): string {
  return inline(nodes, c).trim().replace(/^(#{1,6}(?=\s|$)|>|={2,}\s*$|-{2,}\s*$)/gm, "\\$1");
}

const TAGS: Record<string, [string, string]> = { b: ["**", "strong"], i: ["*", "em"], s: ["~~", "del"] };
const LOW = "₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₙ";
const HIGH = "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿ";
const SMALL = "0123456789+-=()n";

function inline(nodes: HtmlNode[], c: Context): string {
  const all = merge(nodes);
  const inside = (n: HtmlElement) => inline(n.children, { ...c, open: [...c.open, n.tag] });
  const said = all.map((n) => {
    if (typeof n === "string") return words(n);
    if (c.open.includes(n.tag)) return inline(n.children, c);
    if (n.tag === "br") return c.flat ? " " : "  \n";
    if (n.tag === "code") return code(plainText(n.children));
    if (n.tag === "img") return picture(n, c);
    if (n.tag === "media") return `[${c.words.watch(new URL(n.to!).hostname.replace(/^www\./, ""))}](${address(c.link(n.to!))})`;
    if (n.tag === "a") return link(n, inside(n), c);
    if (n.tag === "sub" || n.tag === "sup") return small(n, inside(n));
    return inside(n);
  });
  return said.reduce((out, text, i) => {
    const n = all[i];
    if (typeof n === "string" || c.open.includes(n.tag) || !(TAGS[n.tag] || n.tag === "u")) return out + text;
    // Markdown only takes a mark that touches its words.
    const [, before, core, after] = /^(\s*)([^]*?)(\s*)$/.exec(text)!;
    if (!core) return out + text;
    const next = after || said.slice(i + 1).join("");
    const [mark, tag] = TAGS[n.tag] ?? ["", "u"];
    const fits = mark && !(SIGN.test(core) && LETTER_END.test(before || out)) && !(SIGN_END.test(core) && LETTER.test(next));
    return out + before + (fits ? mark + core + mark : `<${tag}>${core}</${tag}>`) + after;
  }, "");
}
const SIGN = /^[^\p{L}\p{N}\s]/u;
const SIGN_END = /[^\p{L}\p{N}\s]$/u;
const LETTER = /^[\p{L}\p{N}]/u;
const LETTER_END = /[\p{L}\p{N}]$/u;

/** Pieces of one text, and marks cut in two, are one again. */
function merge(nodes: HtmlNode[]): HtmlNode[] {
  const out: HtmlNode[] = [];
  for (const n of nodes) {
    const last = out.at(-1);
    if (typeof n === "string" && typeof last === "string") out[out.length - 1] = last + n;
    else if (typeof n !== "string" && last && typeof last !== "string" && n.tag === last.tag && (TAGS[n.tag] || n.tag === "u" || (n.tag === "a" && n.to === last.to))) out[out.length - 1] = { ...last, children: [...last.children, ...n.children] };
    else out.push(n);
  }
  return out;
}

function small(n: HtmlElement, text: string): string {
  const raw = plainText(n.children).trim();
  const signs = n.tag === "sub" ? LOW : HIGH;
  return raw && [...raw].every((x) => SMALL.includes(x)) ? [...raw].map((x) => signs[SMALL.indexOf(x)]).join("") : `<${n.tag}>${text}</${n.tag}>`;
}

function link(n: HtmlElement, text: string, c: Context): string {
  if (!n.to) return text;
  const to = c.link(n.to);
  const [, before, core, after] = /^(\s*)([^]*?)(\s*)$/.exec(text)!;
  if (!core) return text;
  const bare = plainText(n.children).trim();
  return `${before}${/^https?:/.test(to) && (bare === n.to || bare === to) ? `<${to}>` : `[${core}](${address(to)})`}${after}`;
}

function picture(n: HtmlElement, c: Context): string {
  const at = c.picture(n.to);
  const alt = n.alt?.replace(/[[\]\n]/g, " ").trim();
  if (at) return `![${alt || c.words.picture}](${address(at)})`;
  const text = `${c.words.missing}${alt ? `: ${alt}` : ""}`;
  return n.to && /^https?:/.test(n.to) ? `[${text}](${address(c.link(n.to))})` : `*(${text})*`;
}

/** An address that can go between parentheses. Accents stay, so it can be read. */
export const address = (to: string) => to.replace(/[\s()<>\\]/g, (x) => encodeURIComponent(x).replace("(", "%28").replace(")", "%29"));

/** Formulas stay as they are, between the signs Markdown uses for them. */
const FORMULA = /(\\\([^]+?\\\)|\\\[[^]+?\\\]|\$\$[^]+?\$\$)/;
const words = (s: string) =>
  s
    .split(FORMULA)
    .map((part, i) => {
      if (i % 2 === 0) return escape(part);
      const inside = part.slice(2, -2).trim();
      return part.startsWith("\\(") ? `$${inside}$` : `$$${inside}$$`;
    })
    .join("");

/** Only what Markdown would take for something else. The rest is left alone, to be read as it is. */
function escape(s: string): string {
  const money = (s.match(/\$/g)?.length ?? 0) > 1;
  return s
    .replace(/[\\`*]/g, "\\$&")
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, "\\_")
    .replace(/<(?=[a-z!/?])/gi, "\\<")
    .replace(/&(?=#?\w+;)/g, "\\&")
    .replace(/\[(?=[^\]]*\]\s?[(:[])/g, "\\[")
    .replace(/~~/g, "\\~~")
    .replace(/\$/g, money ? "\\$" : "$");
}
