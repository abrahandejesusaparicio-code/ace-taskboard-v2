"use client";

// A teacher's text, drawn from the small tree lib/html.ts makes of it. Nothing here touches
// the original HTML.

import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { ImageOff, Play } from "lucide-react";
import { cx } from "@/components/ui";
import { parseHtml, type HtmlElement, type HtmlNode } from "@/lib/html.ts";
import { fileAt, isMoodleFile, type RemoteFile } from "@/lib/moodle/files.ts";
import { pictureOf } from "@/lib/moodle/openFile.ts";
import { useT } from "@/lib/prefs";
import { useOpenFile } from "./Files";

export function Html({ html, files, className }: { html: string; files: RemoteFile[]; className?: string }) {
  const nodes = useMemo(() => parseHtml(html), [html]);
  return <div className={cx("space-y-3 leading-relaxed [overflow-wrap:anywhere]", className)}>{nodes.map((n, i) => <Fragment key={i}>{draw(n, files)}</Fragment>)}</div>;
}

const all = (nodes: HtmlNode[], files: RemoteFile[]): ReactNode => nodes.map((n, i) => <Fragment key={i}>{draw(n, files)}</Fragment>);

function draw(n: HtmlNode, files: RemoteFile[]): ReactNode {
  if (typeof n === "string") return n;
  const inside = all(n.children, files);
  switch (n.tag) {
    case "p": return <p>{inside}</p>;
    case "h": return n.level! <= 3 ? <h4 className="pt-1 text-base font-semibold">{inside}</h4> : <h5 className="pt-1 font-semibold">{inside}</h5>;
    case "pre": return <pre className="overflow-x-auto rounded-ctl bg-sunken px-3 py-2 text-[13px]">{inside}</pre>;
    case "ul": return <ul className="list-disc space-y-1 pl-5 marker:text-muted">{inside}</ul>;
    case "ol": return <ol start={n.start} className="list-decimal space-y-1 pl-6 marker:text-muted">{inside}</ol>;
    case "li": return <li className="space-y-1.5 pl-0.5">{inside}</li>;
    case "quote": return <blockquote className="space-y-2 border-l-2 border-line pl-4 text-soft">{inside}</blockquote>;
    case "table": return <div className="overflow-x-auto"><table className="border-collapse text-sm"><tbody>{inside}</tbody></table></div>;
    case "row": return <tr>{inside}</tr>;
    case "head": return <th colSpan={n.cols} rowSpan={n.rows} className="border border-line bg-sunken px-3 py-1.5 text-left align-top font-semibold">{inside}</th>;
    case "cell": return <td colSpan={n.cols} rowSpan={n.rows} className="space-y-1.5 border border-line px-3 py-1.5 align-top">{inside}</td>;
    case "b": return <strong className="font-semibold">{inside}</strong>;
    case "i": return <em>{inside}</em>;
    case "u": return <u className="underline-offset-2">{inside}</u>;
    case "s": return <s>{inside}</s>;
    case "sub": return <sub className="text-[0.75em]">{inside}</sub>;
    case "sup": return <sup className="text-[0.75em]">{inside}</sup>;
    case "code": return <code className="rounded bg-sunken px-1 py-0.5 text-[0.9em]">{inside}</code>;
    case "a": return <TextLink to={n.to} files={files}>{inside}</TextLink>;
    case "media": return <VideoLink to={n.to!} />;
    case "img": return <Picture image={n} files={files} />;
    case "br": return <br />;
    case "hr": return <hr className="border-line" />;
  }
}

const LINK = "font-semibold text-blue-ink underline decoration-blue-ink/40 underline-offset-4 hover:decoration-current";

/** Links open outside; the ones to a file of Moodle's open the file. */
function TextLink({ to, files, children }: { to?: string; files: RemoteFile[]; children: ReactNode }) {
  const { open, busy, trouble } = useOpenFile();
  if (!to) return children;
  if (!isMoodleFile(to)) return <a href={to} target="_blank" rel="noopener noreferrer" className={LINK}>{children}</a>;
  return (
    <>
      <button type="button" onClick={() => open(fileAt(to, files))} disabled={busy} className={cx(LINK, "text-left", busy && "opacity-60")}>{children}</button>
      {trouble && <span role="alert" className="text-[13px] text-terracotta-ink"> ({trouble})</span>}
    </>
  );
}

function VideoLink({ to }: { to: string }) {
  const { t } = useT();
  return (
    <a href={to} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-2 rounded-full bg-sunken py-1.5 pl-2 pr-4 text-[13px] font-semibold hover:bg-line">
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-ink text-canvas"><Play className="h-3 w-3 fill-current" /></span>
      <span className="truncate">{t("Ver el video en", "Watch the video on")} {new URL(to).hostname.replace(/^www\./, "")}</span>
    </a>
  );
}

/** Moodle's pictures need the session, so they are fetched apart and shown from memory. */
function Picture({ image, files }: { image: HtmlElement; files: RemoteFile[] }) {
  const { t } = useT();
  const { open } = useOpenFile();
  const { to, alt } = image;
  const file = useMemo(() => (to && isMoodleFile(to) ? fileAt(to, files) : null), [to, files]);
  const [shown, setShown] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  // Every reading brings a new object for the same file: it's another picture only if its address or date changed.
  const same = file && `${file.url} ${file.at ?? ""} ${file.bytes ?? ""}`;
  useEffect(() => {
    if (!file) return;
    let mine: string | null = null;
    let gone = false;
    setShown(null);
    setFailed(false);
    pictureOf(file).then((src) => (gone ? URL.revokeObjectURL(src) : setShown((mine = src))), () => gone || setFailed(true));
    return () => {
      gone = true;
      if (mine) URL.revokeObjectURL(mine);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [same]);
  if (!to || failed) {
    return (
      <span className="inline-flex max-w-full items-center gap-2 rounded-ctl bg-sunken px-3 py-2 text-[13px] text-muted">
        <ImageOff className="h-4 w-4 shrink-0" />{t("Aquí hay una imagen que solo se ve en Moodle", "There is a picture here that only shows in Moodle")}{alt ? `: ${alt}` : ""}
      </span>
    );
  }
  const src = file ? shown : to;
  if (!src) return <span aria-label={t("Cargando imagen", "Loading picture")} className="inline-block h-24 w-40 max-w-full animate-pulse rounded-ctl bg-sunken align-middle" />;
  // eslint-disable-next-line @next/next/no-img-element
  const picture = <img src={src} alt={alt ?? ""} referrerPolicy="no-referrer" onError={() => setFailed(true)} className="inline-block max-h-[70vh] max-w-full rounded-lg bg-white align-middle" />;
  return file ? <button type="button" onClick={() => open(file)} title={t("Abrir la imagen", "Open the picture")} className="max-w-full cursor-zoom-in align-middle">{picture}</button> : picture;
}
