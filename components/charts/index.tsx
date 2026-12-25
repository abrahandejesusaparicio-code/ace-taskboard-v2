"use client";

// Every chart shares one scale: position (or radius) is a grade from 0 to 100, and the
// color of a place on it always means the same. Exact numbers are always written next to
// the drawing, and each chart has a keyboard path to its details.

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { bandColor } from "@/components/app/words";
import { cx } from "@/components/ui";
import type { Analysis } from "@/lib/grades/analyze.ts";
import { grade, points } from "@/lib/grades/describe.ts";
import type { TimelinePoint } from "@/lib/grades/history.ts";
import { useT } from "@/lib/prefs";
import { monthShort, shortDate } from "@/lib/when.ts";

const pct = (x: number) => `${Math.min(100, Math.max(0, x))}%`;

export function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    setWidth(ref.current.clientWidth);
    const seen = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    seen.observe(ref.current);
    return () => seen.disconnect();
  }, []);
  return [ref, width];
}

/** A number that rolls to its new value when a confirmed grade changes, never on arrival. */
export function Count({ value, format = (x) => grade(x) }: { value: number; format?: (x: number) => string }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    if (start === value) return;
    from.current = value;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setShown(value);
    const t0 = performance.now();
    let frame = requestAnimationFrame(function step(t) {
      const k = Math.min(1, (t - t0) / 600);
      setShown(k === 1 ? value : start + (value - start) * (1 - (1 - k) ** 3));
      if (k < 1) frame = requestAnimationFrame(step);
    });
    return () => (cancelAnimationFrame(frame), setShown(value));
  }, [value]);
  return <>{format(shown)}</>;
}

function Tip({ x, children, className }: { x: number; children: ReactNode; className?: string }) {
  // Leans away from the edges so it never leaves the card.
  const lean = x < 22 ? "translate-x-[-12%]" : x > 78 ? "-translate-x-[88%]" : "-translate-x-1/2";
  return (
    <div role="tooltip" className={cx("pointer-events-none absolute z-20 w-max max-w-[240px] animate-fade rounded-ctl bg-ink px-3 py-2 text-left text-[12.5px] leading-snug text-canvas shadow-lift", lean, className)} style={{ left: pct(x) }}>
      {children}
    </div>
  );
}

// ───────────────────────────────────────────────────────────── the big 0–100 bar

export interface Bead {
  id: string | number;
  label: string;
  value: number;
  note?: string;
  color: string;
  href: string;
}

/** Room at both ends of the bar, so a dot on 0 or 100 stays inside it. */
const INSET = 14;

export function ScaleBar({ value, passing, retakeFrom, beads = [], label }: { value: number | null; passing: number; retakeFrom: number; beads?: Bead[]; label: string }) {
  const { t } = useT();
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<Bead["id"] | null>(null);
  const at = (v: number) => (width ? ((INSET + ((width - 2 * INSET) * v) / 100) / width) * 100 : v);
  // Dots that would touch stack up instead of hiding each other.
  const placed = useMemo(() => {
    const apart = width ? (18 / (width - 2 * INSET)) * 100 : 3;
    const out: (Bead & { row: number })[] = [];
    for (const b of [...beads].sort((a, z) => a.value - z.value)) {
      const row = [0, -1, 1].find((r) => !out.some((o) => o.row === r && Math.abs(o.value - b.value) < apart)) ?? 0;
      out.push({ ...b, row });
    }
    return out;
  }, [beads, width]);
  const shown = placed.find((b) => b.id === active);
  return (
    <figure aria-label={label} className="w-full">
      <div ref={ref} className="relative pt-2">
        <div className="relative h-[68px] overflow-hidden rounded-[18px] bg-sunken">
          {value != null && <div className="h-full animate-fill"><div className="grade-scale absolute inset-0 transition-[clip-path] duration-500 ease-calm" style={{ clipPath: `inset(0 ${pct(100 - at(value))} 0 0)` }} /></div>}
        </div>
        {value != null && <span aria-hidden className="absolute top-0 h-[84px] w-[3px] -translate-x-1/2 rounded-full bg-ink transition-[left] duration-500 ease-calm" style={{ left: pct(at(value)) }} />}
        {placed.map((b) => (
          <a
            key={b.id}
            href={b.href}
            aria-label={`${b.label}: ${grade(b.value)}`}
            onMouseEnter={() => setActive(b.id)}
            onMouseLeave={() => setActive(null)}
            onFocus={() => setActive(b.id)}
            onBlur={() => setActive(null)}
            className="tap absolute grid h-7 w-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full"
            style={{ left: pct(at(b.value)), top: 42 + b.row * 18 }}
          >
            <span className={cx("h-3.5 w-3.5 animate-pop rounded-full ring-2 ring-surface transition-transform duration-200", active === b.id && "scale-150")} style={{ background: b.color }} />
          </a>
        ))}
        {shown && (
          <Tip x={at(shown.value)} className="bottom-[calc(100%-4px)]">
            <b className="font-semibold">{shown.label}</b> · {grade(shown.value)}
            {shown.note && <span className="block opacity-75">{shown.note}</span>}
          </Tip>
        )}
      </div>
      <figcaption className="relative mt-3 h-5 text-[12.5px] text-muted">
        <span className="absolute -translate-x-1/2" style={{ left: pct(at(0)) }}>0</span>
        <span className="absolute -translate-x-full pr-2" style={{ left: pct(at(retakeFrom)) }}>
          <span className="max-sm:hidden">{t("reválida", "reválida")} </span>
          <b className="font-semibold text-soft">{grade(retakeFrom)}</b>
        </span>
        <span className="absolute whitespace-nowrap pl-2" style={{ left: pct(at(passing)) }}>
          <b className="font-semibold text-soft">{grade(passing)}</b>
          <span className="max-sm:hidden"> {t("para pasar", "to pass")}</span>
        </span>
        <span className="absolute -translate-x-1/2" style={{ left: pct(at(100)) }}>100</span>
        {[retakeFrom, passing].map((x) => <span key={x} aria-hidden className="absolute -top-3 h-2.5 w-px bg-muted" style={{ left: pct(at(x)) }} />)}
      </figcaption>
    </figure>
  );
}

// ───────────────────────────────────────────────────────────── the 100 points of a course

interface Part {
  key: string;
  value: number;
  label: string;
  className: string;
  stripe?: string;
  /** Too pale to stand alone in the legend. */
  outline?: boolean;
}

/** The 100 points of a final grade, split into named parts, with the target marked. */
function Meter({ parts: all, target, tall, legend, className }: { parts: Part[]; target: number; tall?: boolean; legend?: boolean; className?: string }) {
  const { t } = useT();
  const [active, setActive] = useState<string | null>(null);
  const parts = all.filter((p) => p.value > 0.05);
  let left = 0;
  const spans = parts.map((p) => ({ ...p, from: left, to: (left += p.value) }));
  const said = spans.map((p) => `${p.label}: ${points(p.value)}`).join(", ");
  const shown = spans.find((p) => p.key === active);
  const stripe = (p: Part) => (p.stripe ? ({ "--stripe": p.stripe } as object) : {});
  return (
    <div className={className}>
      <div className="relative py-1.5">
        <div className={cx("flex w-full animate-fill gap-0.5", tall ? "h-5" : "h-2.5")} role="img" aria-label={`${said}. ${t("Meta", "Target")}: ${grade(target)}`}>
          {spans.map((p) => (
            <div
              key={p.key}
              onMouseEnter={() => setActive(p.key)}
              onMouseLeave={() => setActive(null)}
              className={cx("h-full min-w-[3px] rounded-[5px] transition-[flex-grow] duration-500 ease-calm", p.className)}
              style={{ flex: `${p.value} 1 0`, ...stripe(p) }}
            />
          ))}
        </div>
        <span aria-hidden className="absolute inset-y-0 w-0.5 -translate-x-1/2 rounded-full bg-ink" style={{ left: pct(target) }} />
        {shown && <Tip x={(shown.from + shown.to) / 2} className="bottom-full mb-1">{shown.label}: <b className="font-semibold">{points(shown.value)}</b> {t("puntos", "points")}</Tip>}
      </div>
      {legend && (
        <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] text-soft">
          {spans.map((p) => (
            <li key={p.key} className="flex items-center gap-2">
              <span aria-hidden className={cx("h-3 w-3 rounded-[4px]", p.className, p.outline && "ring-1 ring-inset ring-muted/40")} style={stripe(p)} />
              {p.label} <b className="font-semibold text-ink">{points(p.value)}</b>
            </li>
          ))}
          <li className="flex items-center gap-2"><span aria-hidden className="h-3.5 w-0.5 rounded-full bg-ink" />{t("Meta", "Target")} <b className="font-semibold text-ink">{grade(target)}</b></li>
        </ul>
      )}
    </div>
  );
}

/** Where the 100 points of a course are: earned, waiting, still possible and gone. */
export function PointsMeter({ a, tall, legend, className }: { a: Analysis; tall?: boolean; legend?: boolean; className?: string }) {
  const { t } = useT();
  if (a.earned == null) {
    return (
      <div className={className}>
        <div className={cx("w-full rounded-full border border-dashed border-muted/50", tall ? "h-5" : "h-2.5")} role="img" aria-label={t("No se puede repartir: faltan pesos", "Can't be split: weights are missing")} />
      </div>
    );
  }
  return (
    <Meter
      target={a.target}
      tall={tall}
      legend={legend}
      className={className}
      parts={[
        { key: "earned", value: a.earned, label: a.final ? t("Nota final", "Final grade") : t("Ganados", "Earned"), className: "bg-earned" },
        { key: "awaiting", value: a.awaiting ?? 0, label: t("Esperando la nota", "Waiting for the grade"), className: "stripes bg-awaiting/15", stripe: "var(--awaiting)" },
        { key: "remaining", value: a.remaining ?? 0, label: t("Por ganar", "Still to win"), className: "stripes bg-earned/15" },
        { key: "lost", value: a.lost ?? 0, label: t("Perdidos", "Lost"), className: "bg-sunken", outline: true },
      ]}
    />
  );
}

/** The same 100 points in a what-if: green is real, violet is made up. */
export function SimMeter({ real, set, expected, target, legend, className }: { real: number; set: number; expected: number; target: number; legend?: boolean; className?: string }) {
  const { t } = useT();
  return (
    <Meter
      target={target}
      tall={legend}
      legend={legend}
      className={className}
      parts={[
        { key: "real", value: real, label: t("Notas reales", "Real grades"), className: "bg-earned" },
        { key: "set", value: set, label: t("Lo que pusiste", "What you set"), className: "bg-sim" },
        { key: "expected", value: expected, label: t("Lo que se espera", "Expected"), className: "stripes bg-sim/15", stripe: "var(--sim)" },
        { key: "rest", value: 100 - real - set - expected, label: t("Sin ganar", "Not won"), className: "bg-sunken", outline: true },
      ]}
    />
  );
}

// ───────────────────────────────────────────────────────────── a single score

export function Ring({ score, passing, retakeFrom, size = 34 }: { score: number | null; passing: number; retakeFrom: number; size?: number }) {
  const r = 15;
  const around = 2 * Math.PI * r;
  return (
    <svg aria-hidden viewBox="0 0 36 36" width={size} height={size} className="shrink-0">
      <circle cx="18" cy="18" r={r} fill="none" stroke="rgb(var(--sunken))" strokeWidth="5" />
      {score != null && <circle cx="18" cy="18" r={r} fill="none" stroke={bandColor(score, passing, retakeFrom)} strokeWidth="5" strokeLinecap="round" strokeDasharray={`${(Math.min(100, Math.max(0, score)) / 100) * around} ${around}`} transform="rotate(-90 18 18)" className="animate-draw transition-[stroke-dasharray] duration-500 ease-calm" />}
    </svg>
  );
}

// ───────────────────────────────────────────────────────────── strengths by category

export interface Petal {
  id: string;
  name: string;
  score: number | null;
  note: string;
}

/** "Reportes de laboratorio" → two short lines. */
function twoLines(name: string, max = 13): string[] {
  const lines = [""];
  for (const word of name.split(/\s+/)) {
    const last = lines.length - 1;
    if (!lines[last] || `${lines[last]} ${word}`.length <= max) lines[last] = `${lines[last]} ${word}`.trim();
    else lines.push(word);
  }
  const cut = (x: string) => (x.length > max ? `${x.slice(0, max - 1).trimEnd()}…` : x);
  return lines.length > 2 ? [cut(lines[0]), `${cut(lines[1]).replace(/…$/, "")}…`] : lines.map(cut);
}

/** One petal per category; how far it is filled is the average there. */
export function Petals({ petals }: { petals: Petal[] }) {
  const { t } = useT();
  const id = useId();
  const [active, setActive] = useState<string | null>(null);
  const n = petals.length;
  const inner = 20;
  const outer = 96;
  const half = Math.min(Math.PI / n, 0.62);
  // A rounded leaf from the center out: two curves and a round end.
  const leaf = (() => {
    const w = Math.sin(half) * outer * 0.86;
    return `M ${inner} 0 C ${inner + 22} ${-w * 0.45}, ${outer - 44} ${-w}, ${outer - 18} ${-w * 0.86} C ${outer + 4} ${-w * 0.6}, ${outer + 4} ${w * 0.6}, ${outer - 18} ${w * 0.86} C ${outer - 44} ${w}, ${inner + 22} ${w * 0.45}, ${inner} 0 Z`;
  })();
  const shown = petals.find((p) => p.id === active);
  // An odd number of petals doesn't reach as far down as up.
  const lowest = Math.max(...petals.map((_, i) => Math.sin(((-90 + (360 / n) * i) * Math.PI) / 180)));
  const bottom = lowest > 0.9 ? 138 : Math.max(76, lowest * 96 + 42);
  return (
    <figure className="relative mx-auto w-full max-w-[340px]" aria-label={t("Promedio por categoría", "Average by category")}>
      <svg viewBox={`-170 -138 340 ${138 + bottom}`} className="w-full overflow-visible">
        <defs>
          <radialGradient id={`${id}g`} gradientUnits="userSpaceOnUse" cx="0" cy="0" r={outer}>
            <stop offset="0.2" stopColor="rgb(var(--scale-low))" />
            <stop offset="0.68" stopColor="rgb(var(--scale-mid))" />
            <stop offset="0.86" stopColor="rgb(var(--scale-high))" />
          </radialGradient>
          {petals.map((p) => p.score != null && <clipPath key={p.id} id={`${id}${p.id}`}><circle r={inner + ((outer - inner) * p.score) / 100} /></clipPath>)}
        </defs>
        {petals.map((p, i) => {
          const turn = -90 + (360 / n) * i;
          const rad = (turn * Math.PI) / 180;
          const [lx, ly] = [Math.cos(rad), Math.sin(rad)];
          const side = Math.abs(lx) < 0.3 ? "middle" : lx > 0 ? "start" : "end";
          const lines = twoLines(p.name);
          const top = side === "middle" ? (ly < 0 ? -4 - 13 * (lines.length - 1) : 12) : 4 - 6.5 * (lines.length - 1);
          return (
            <g key={p.id} tabIndex={0} role="img" aria-label={`${p.name}: ${p.score == null ? t("sin notas", "no grades") : grade(p.score)}. ${p.note}`} onMouseEnter={() => setActive(p.id)} onMouseLeave={() => setActive(null)} onFocus={() => setActive(p.id)} onBlur={() => setActive(null)} className="outline-none">
              <g transform={`rotate(${turn})`}>
                <path d={leaf} fill="rgb(var(--sunken))" stroke={active === p.id ? "rgb(var(--ink))" : "rgb(var(--surface))"} strokeWidth="2" />
                {p.score != null && <path d={leaf} fill={`url(#${id}g)`} clipPath={`url(#${id}${p.id})`} className="pointer-events-none" />}
              </g>
              <text x={lx * 68} y={ly * 68 + 5} textAnchor="middle" className="pointer-events-none fill-ink text-[15px] font-semibold">{p.score == null ? "–" : grade(p.score, 0)}</text>
              <text textAnchor={side} className="pointer-events-none fill-muted text-[11.5px] font-medium">{lines.map((words, k) => <tspan key={k} x={lx * 108} y={ly * 108 + top + 13 * k}>{words}</tspan>)}</text>
            </g>
          );
        })}
        <circle r={inner - 4} fill="rgb(var(--surface))" stroke="rgb(var(--line))" />
      </svg>
      {shown && <Tip x={50} className="bottom-1"><b className="font-semibold">{shown.name}</b>: {shown.score == null ? t("sin notas", "no grades") : grade(shown.score)}<span className="block opacity-75">{shown.note}</span></Tip>}
    </figure>
  );
}

// ───────────────────────────────────────────────────────────── how the range closed in

/** Grade by grade, the finals that were still possible. It narrows until it is one number. */
export function Cone({ line, target, until }: { line: TimelinePoint[]; target: number; until: number }) {
  const { t, lang } = useT();
  const [ref, width] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const height = 230;
  const pad = { top: 14, right: 12, bottom: 26, left: 30 };
  const start = line[0].at;
  const end = Math.max(until, line[line.length - 1].at + 1);
  const X = (ms: number) => pad.left + ((ms - start) / (end - start)) * Math.max(1, width - pad.left - pad.right);
  const Y = (v: number) => pad.top + (1 - v / 100) * (height - pad.top - pad.bottom);
  const last = line[line.length - 1];

  // Bounds hold until the next grade arrives, so they move in steps.
  const steps = (key: "worst" | "best") => line.map((p, i) => `${i ? `H ${X(p.at)} V ${Y(p[key])}` : `M ${X(p.at)} ${Y(p[key])}`}`).join(" ") + ` H ${X(end)}`;
  const backwards = [...line].reverse().map((p, i, all) => `V ${Y(p.worst)} H ${X(p.at)}${i < all.length - 1 ? "" : " Z"}`).join(" ");
  const average = line.filter((p) => p.current != null);
  const months = useMemo(() => {
    const out: number[] = [];
    const d = new Date(start);
    for (let m = new Date(d.getFullYear(), d.getMonth() + 1, 1); m.getTime() < end; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) out.push(m.getTime());
    return out;
  }, [start, end]);
  const shown = at == null ? null : line[at];
  const move = (step: number) => setAt((i) => Math.min(line.length - 1, Math.max(0, (i ?? line.length - 1) + step)));

  return (
    <figure>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-soft">
          <li className="flex items-center gap-2"><span aria-hidden className="h-3 w-3 rounded-[4px] bg-earned/25 ring-1 ring-inset ring-earned" />{t("Final posible", "Possible final")}</li>
          <li className="flex items-center gap-2"><span aria-hidden className="h-0.5 w-4 rounded-full bg-ink" />{t("Promedio hasta ese día", "Average up to that day")}</li>
        </ul>
        <button type="button" onClick={() => setTable((v) => !v)} className="plain text-[13px] font-semibold text-soft underline-offset-4 hover:underline">{table ? t("Ver gráfica", "Show chart") : t("Ver tabla", "Show table")}</button>
      </div>
      {table ? (
        <div className="max-h-[260px] overflow-auto">
          <table className="w-full text-[13px] tabular-nums">
            <thead className="sticky top-0 bg-surface text-left text-muted"><tr>{[t("Fecha", "Date"), t("Notas", "Grades"), t("Mínimo", "Lowest"), t("Máximo", "Highest"), t("Promedio", "Average")].map((h, i) => <th key={h} className={cx("py-1.5 pr-3 font-medium", i > 1 && "text-right")}>{h}</th>)}</tr></thead>
            <tbody>
              {[...line].reverse().map((p) => (
                <tr key={p.at} className="border-t border-line align-top">
                  <td className="whitespace-nowrap py-1.5 pr-3">{shortDate(p.at, lang)}</td>
                  <td className="py-1.5 pr-3">{p.items.map((i) => `${i.name}: ${grade(i.score)}`).join(", ") || "–"}</td>
                  <td className="py-1.5 pr-3 text-right">{grade(p.worst, 1, target)}</td>
                  <td className="py-1.5 pr-3 text-right">{grade(p.best, 1, target)}</td>
                  <td className="py-1.5 pr-3 text-right">{p.current == null ? "–" : grade(p.current)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div
          ref={ref}
          tabIndex={0}
          role="group"
          aria-label={t("Cómo se fue cerrando tu nota final. Usa las flechas para recorrerla.", "How your final grade closed in. Use the arrow keys to move through it.")}
          onKeyDown={(e) => {
            const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
            if (step) (e.preventDefault(), move(step));
          }}
          onBlur={() => setAt(null)}
          onPointerMove={(e) => {
            const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
            // The state on a given day is the one left by the last grade before it.
            const i = line.reduce((best, p, k) => (X(p.at) <= x + 4 ? k : best), 0);
            setAt(i);
          }}
          onPointerLeave={() => setAt(null)}
          className="relative rounded-ctl"
          style={{ height }}
        >
          {width > 0 && (
            <svg width={width} height={height} aria-hidden className="block">
              {[0, 25, 50, 75, 100].map((v) => (
                <g key={v}>
                  <line x1={pad.left} x2={width - pad.right} y1={Y(v)} y2={Y(v)} stroke="rgb(var(--line))" />
                  <text x={pad.left - 8} y={Y(v) + 4} textAnchor="end" className="fill-muted text-[11px] tabular-nums">{v}</text>
                </g>
              ))}
              {months.map((m) => X(m) < width - 30 && <text key={m} x={X(m)} y={height - 6} className="fill-muted text-[11px]">{monthShort(m, lang)}</text>)}
              <path d={`${steps("best")} ${backwards}`} fill="rgb(var(--earned) / 0.16)" />
              <path d={steps("best")} fill="none" stroke="rgb(var(--earned))" strokeWidth="1.5" strokeOpacity="0.65" />
              <path d={steps("worst")} fill="none" stroke="rgb(var(--earned))" strokeWidth="2" />
              <line x1={pad.left} x2={width - pad.right} y1={Y(target)} y2={Y(target)} stroke="rgb(var(--soft))" strokeWidth="1.5" strokeDasharray="5 5" />
              <text x={pad.left + 6} y={Y(target) - 6} className="fill-soft text-[11.5px] font-semibold">{t("Meta", "Target")} {grade(target)}</text>
              <path d={average.map((p, i) => `${i ? "L" : "M"} ${X(p.at)} ${Y(p.current!)}`).join(" ")} fill="none" stroke="rgb(var(--ink))" strokeWidth="2" strokeLinejoin="round" />
              {average.map((p) => <circle key={p.at} cx={X(p.at)} cy={Y(p.current!)} r={shown === p ? 6 : 4} fill="rgb(var(--ink))" stroke="rgb(var(--surface))" strokeWidth="2" />)}
              {shown && <line x1={X(shown.at)} x2={X(shown.at)} y1={pad.top} y2={height - pad.bottom} stroke="rgb(var(--ink))" strokeOpacity="0.35" />}
            </svg>
          )}
          {shown && width > 0 && (
            <Tip x={(X(shown.at) / width) * 100} className="top-1">
              <span className="block opacity-75">{shortDate(shown.at, lang)}</span>
              {shown.items.map((i) => <span key={i.id} className="block">{i.name}: <b className="font-semibold">{grade(i.score)}</b></span>)}
              <span className="block">{shown.best - shown.worst < 0.05 ? t("Final", "Final") : t("Final posible", "Possible final")}: <b className="font-semibold">{shown.best - shown.worst < 0.05 ? grade(shown.worst) : `${grade(shown.worst, 1, target)} – ${grade(shown.best, 1, target)}`}</b></span>
            </Tip>
          )}
          <span className="sr-only" aria-live="polite">{shown ? `${shortDate(shown.at, lang)}: ${grade(shown.worst, 1, target)} – ${grade(shown.best, 1, target)}` : ""}</span>
        </div>
      )}
      <figcaption className="sr-only">{t("Último rango posible", "Latest possible range")}: {grade(last.worst, 1, target)} – {grade(last.best, 1, target)}</figcaption>
    </figure>
  );
}
