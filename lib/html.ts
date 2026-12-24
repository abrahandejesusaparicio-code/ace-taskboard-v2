// A teacher's text: from Moodle's HTML to a small tree with only what a text needs. Nothing
// in it can run, because what isn't on these lists is dropped or left as plain text. The
// screens draw the tree (components/assignment/Html.tsx) and never touch the original.

import { Parser } from "htmlparser2";

type Line = "p" | "h" | "pre";
type Box = "ul" | "ol" | "li" | "quote" | "table" | "row" | "cell" | "head";
type Mark = "b" | "i" | "u" | "s" | "sub" | "sup" | "code" | "a";
export type Tag = Line | Box | Mark | "img" | "media" | "br" | "hr";

export type HtmlNode = string | HtmlElement;
export interface HtmlElement {
  tag: Tag;
  children: HtmlNode[];
  /**
   * Links, pictures and media: where to. Only http, https, mailto and, for pictures, data.
   * A picture without it is one that can't be shown here.
   */
  to?: string;
  alt?: string;
  /** Headings: 1 to 6. */
  level?: number;
  /** Lists that don't begin at 1. */
  start?: number;
  /** Cells that take several columns or rows. */
  cols?: number;
  rows?: number;
}

const LINES: Record<string, Line> = { p: "p", h1: "h", h2: "h", h3: "h", h4: "h", h5: "h", h6: "h", pre: "pre" };
const BOXES: Record<string, Box> = { ul: "ul", ol: "ol", menu: "ul", li: "li", blockquote: "quote", table: "table", tr: "row", td: "cell", th: "head" };
const MARKS: Record<string, Mark> = { b: "b", strong: "b", i: "i", em: "i", cite: "i", u: "u", ins: "u", s: "s", strike: "s", del: "s", sub: "sub", sup: "sup", code: "code", kbd: "code", tt: "code", a: "a" };
/** Blocks that only end the line before and after them. */
const PLAIN = new Set(["div", "section", "article", "header", "footer", "main", "aside", "nav", "address", "figure", "figcaption", "center", "dl", "dt", "dd", "details", "summary", "fieldset", "form", "caption"]);
/** Gone, along with everything inside. */
const DROPPED = new Set(["script", "style", "head", "title", "template", "noscript", "svg", "object", "embed", "applet", "canvas", "button", "input", "select", "textarea", "map"]);
const MEDIA = new Set(["iframe", "video", "audio"]);

const HOLDS_TEXT = new Set<Tag>(["li", "quote", "cell", "head"]);
const DEEPEST = 60;

function address(raw: string | undefined, base: string, kinds: RegExp): string | null {
  if (!raw?.trim()) return null;
  try {
    const url = new URL(raw.trim(), base);
    return kinds.test(url.href) ? url.href : null;
  } catch {
    return null;
  }
}

/** The page of a video instead of its player. */
const watchable = (url: string) => url.replace(/^https?:\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/embed\/([\w-]+).*$/, "https://www.youtube.com/watch?v=$1");
/** Columns or rows of a cell. */
const count = (raw: string | undefined) => (Number(raw) > 1 ? Math.min(Number(raw), 50) : undefined);

/** `base` completes the addresses that aren't whole. */
export function parseHtml(html: string, base = "https://moodle.ulatina.edu.pa/"): HtmlElement[] {
  const root: HtmlElement = { tag: "quote", children: [] };
  const boxes: HtmlElement[] = [root];
  /** The paragraph being written, and the marks open inside it. */
  let line: HtmlElement | null = null;
  let path: { mark: HtmlElement; node: HtmlElement }[] = [];
  const marks: { name: string; mark: HtmlElement }[] = [];
  /** Names of what is being dropped, to know where it ends. */
  const dropping: string[] = [];
  /** A video whose address comes in a <source>. */
  let waiting: string | null = null;

  const top = () => boxes[boxes.length - 1];
  const open = (el: HtmlElement) => {
    top().children.push(el);
    boxes.push(el);
  };
  const endLine = () => {
    line = null;
    path = [];
  };
  /** Text can't hang from a list or a table: it goes inside an item or a cell. */
  const settle = () => {
    const missing: Partial<Record<Tag, Box>> = { ul: "li", ol: "li", table: "row", row: "cell" };
    for (let box; (box = missing[top().tag]); ) open({ tag: box, children: [] });
  };
  const add = (node: HtmlNode) => {
    if (!line) {
      settle();
      line = { tag: "p", children: [] };
      top().children.push(line);
    }
    let same = 0;
    while (same < path.length && path[same].mark === marks[same]?.mark) same++;
    path = path.slice(0, same);
    for (const { mark } of marks.slice(same)) {
      const opened = { ...mark, children: [] };
      (path.at(-1)?.node ?? line).children.push(opened);
      path.push({ mark, node: opened });
    }
    (path.at(-1)?.node ?? line).children.push(node);
  };
  const media = (src: string | undefined) => {
    const to = address(src, base, /^https?:/);
    if (to) add({ tag: "media", to: watchable(to), children: [] });
  };
  /** Closes up to the nearest box of these kinds, without leaving the ones in `inside`. */
  const closeBox = (kinds: Tag[], inside: Tag[] = []) => {
    for (let i = boxes.length - 1; i > 0 && !inside.includes(boxes[i].tag); i--) {
      if (!kinds.includes(boxes[i].tag)) continue;
      boxes.length = i;
      return;
    }
  };

  const parser = new Parser({
    onopentag(name, attrs) {
      if (dropping.length) {
        if (waiting && name === "source" && attrs.src) (media(attrs.src), (waiting = null));
        if (name === dropping[0]) dropping.push(name);
        return;
      }
      if (DROPPED.has(name)) {
        // These never have an end.
        if (name !== "input" && name !== "embed") dropping.push(name);
      } else if (MEDIA.has(name)) {
        if (attrs.src) media(attrs.src);
        else waiting = name;
        dropping.push(name);
      } else if (name === "br") {
        // Before any text it is only empty space.
        if (line) add({ tag: "br", children: [] });
      } else if (name === "hr") {
        endLine();
        settle();
        top().children.push({ tag: "hr", children: [] });
      } else if (name === "img") {
        const to = address(attrs.src, base, /^(https?:|data:image\/(png|jpe?g|gif|webp);base64,)/);
        // Even without its address: part of what the teacher wrote is missing, and that has to show.
        add({ tag: "img", ...(to && { to }), alt: attrs.alt?.trim() || undefined, children: [] });
      } else if (MARKS[name]) {
        const to = name === "a" ? address(attrs.href, base, /^(https?|mailto):/) : undefined;
        if (to !== null) marks.push({ name, mark: { tag: MARKS[name], ...(to ? { to } : {}), children: [] } });
      } else if (LINES[name]) {
        endLine();
        settle();
        line = { tag: LINES[name], ...(name[0] === "h" ? { level: Number(name[1]) } : {}), children: [] };
        top().children.push(line);
      } else if (BOXES[name]) {
        endLine();
        const tag = BOXES[name];
        // Ends that were never written: the next item closes the one before.
        if (tag === "li") closeBox(["li"], ["ul", "ol"]);
        if (tag === "row") closeBox(["row"], ["table"]);
        if (tag === "cell" || tag === "head") closeBox(["cell", "head"], ["row", "table"]);
        if (tag !== "li" && tag !== "row" && tag !== "cell" && tag !== "head") settle();
        if (tag === "li" && !["ul", "ol"].includes(top().tag)) open({ tag: "ul", children: [] });
        if (tag === "row" && top().tag !== "table") open({ tag: "table", children: [] });
        if ((tag === "cell" || tag === "head") && top().tag !== "row") {
          if (top().tag !== "table") open({ tag: "table", children: [] });
          open({ tag: "row", children: [] });
        }
        const start = tag === "ol" && /^\d{1,4}$/.test(attrs.start ?? "") && attrs.start !== "1" ? Number(attrs.start) : undefined;
        const [cols, rows] = [count(attrs.colspan), count(attrs.rowspan)];
        const el: HtmlElement = { tag, ...(start != null && { start }), ...(cols && { cols }), ...(rows && { rows }), children: [] };
        // A page nested without end is not a text; past this point it stays flat.
        if (boxes.length < DEEPEST) open(el);
      } else if (PLAIN.has(name)) endLine();
    },
    ontext(text) {
      if (dropping.length || (!line && !text.trim())) return;
      add(text);
    },
    onclosetag(name) {
      if (dropping.length) {
        if (name === dropping[0]) dropping.pop();
        if (!dropping.length) waiting = null;
      } else if (MARKS[name]) {
        const at = marks.map((m) => m.name).lastIndexOf(name);
        if (at >= 0) marks.splice(at, 1);
      } else if (LINES[name] || PLAIN.has(name)) endLine();
      else if (BOXES[name]) {
        endLine();
        const tag = BOXES[name];
        closeBox([tag], tag === "li" ? ["ul", "ol"] : tag === "row" ? ["table"] : tag === "cell" || tag === "head" ? ["row", "table"] : []);
      }
    },
  });
  parser.write(html);
  parser.end();
  return tidyAll(root.children) as HtmlElement[];
}

// ───────────────────────────────────────────────────────────── tidying up

const isElement = (n: HtmlNode): n is HtmlElement => typeof n !== "string";

/** Text pasted from Word brings empty paragraphs, doubled spaces and line breaks for looks. */
function tidyAll(nodes: HtmlNode[]): HtmlNode[] {
  const out: HtmlNode[] = [];
  for (const n of nodes) {
    if (!isElement(n)) continue;
    if (n.tag === "hr") {
      if (out.length) out.push(n);
    } else if (n.tag === "p" || n.tag === "h") {
      const children = tidyLine(n.children);
      if (children.length) out.push({ ...n, children });
    } else if (n.tag === "pre") {
      if (plainText(n.children).trim()) out.push(n);
    } else {
      const children = tidyAll(n.children);
      // An empty cell keeps the others in their column.
      if (!children.length && n.tag !== "cell" && n.tag !== "head") continue;
      out.push({ ...n, children: HOLDS_TEXT.has(n.tag) && n.tag !== "quote" ? unwrap(children) : children });
    }
  }
  while (out.length && isElement(out.at(-1)!) && (out.at(-1) as HtmlElement).tag === "hr") out.pop();
  return out;
}

/** The only paragraph of an item or a cell is the item itself. */
function unwrap(children: HtmlNode[]): HtmlNode[] {
  const lines = children.filter((c) => isElement(c) && c.tag === "p");
  return lines.length === 1 ? children.flatMap((c) => (c === lines[0] ? (c as HtmlElement).children : [c])) : children;
}

function tidyLine(nodes: HtmlNode[]): HtmlNode[] {
  // Spaces become one, and none stays at the beginning of a line.
  let space = true;
  const squeeze = (list: HtmlNode[]): HtmlNode[] =>
    list.flatMap((n): HtmlNode[] => {
      if (!isElement(n)) {
        let text = n.replace(/[\s\u00a0\u200b]+/g, " ");
        if (space) text = text.replace(/^ /, "");
        if (text) space = text.endsWith(" ");
        return text ? [text] : [];
      }
      if (n.tag === "br") space = true;
      if (n.tag === "br" || n.tag === "img" || n.tag === "media") {
        if (n.tag !== "br") space = false;
        return [n];
      }
      const children = squeeze(n.children);
      return children.length ? [{ ...n, children }] : [];
    });
  const trimEnd = (list: HtmlNode[]): HtmlNode[] => {
    const out = [...list];
    while (out.length) {
      const last = out.at(-1)!;
      if (!isElement(last)) {
        const text = last.trimEnd();
        if (text) return [...out.slice(0, -1), text];
      } else if (last.tag !== "br") {
        if (last.tag === "img" || last.tag === "media") return out;
        const children = trimEnd(last.children);
        if (children.length) return [...out.slice(0, -1), { ...last, children }];
      }
      out.pop();
    }
    return out;
  };
  const out = trimEnd(squeeze(nodes));
  while (out.length && isElement(out[0]) && out[0].tag === "br") out.shift();
  // Several breaks in a row were a way to leave room.
  return out.filter((n, i) => !(isElement(n) && n.tag === "br" && i > 1 && [out[i - 1], out[i - 2]].every((b) => isElement(b) && b.tag === "br")));
}

/** Only the words, with a space between blocks. */
export function plainText(nodes: HtmlNode[]): string {
  const inline = new Set<Tag>(["b", "i", "u", "s", "sub", "sup", "code", "a"]);
  return nodes.map((n) => (isElement(n) ? (inline.has(n.tag) ? plainText(n.children) : `${plainText(n.children)} `) : n)).join("").replace(/[ \t]+/g, " ");
}
