"use client";

// The shared parts every screen is built from.

import { useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ComponentPropsWithRef, type ComponentType, type HTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import { ChevronDown, Loader2, X } from "lucide-react";
import { leaveBehind, pullDown, useGlide, type Place } from "@/lib/motion";
import { useT } from "@/lib/prefs";

export const cx = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(" ");
export type Icon = ComponentType<{ className?: string; strokeWidth?: number }>;
export type Tone = "neutral" | "sage" | "blue" | "lavender" | "peach" | "terracotta";

export const TONE: Record<Tone, string> = {
  neutral: "bg-sunken text-soft",
  sage: "bg-sage text-sage-ink",
  blue: "bg-blue text-blue-ink",
  lavender: "bg-lavender text-lavender-ink",
  peach: "bg-peach text-peach-ink",
  terracotta: "bg-terracotta text-terracotta-ink",
};

export function Card({ className, pad = true, ...rest }: HTMLAttributes<HTMLElement> & { pad?: boolean }) {
  return <section {...rest} className={cx("rounded-card border border-line bg-surface shadow-card", pad && "p-5 sm:p-6", className)} />;
}

const KIND = {
  // On the darkest and the brightest of each theme, a touch has to say more to be seen.
  primary: "bg-ink text-canvas [--down:0.6] [--hover:0.32]",
  soft: "bg-sunken text-ink",
  outline: "border border-line bg-surface text-ink hover:border-muted/50",
  ghost: "text-soft hover:text-ink",
  danger: "bg-terracotta text-terracotta-ink",
  sim: "bg-lavender text-lavender-ink",
};
const SIZE = { sm: "h-8 gap-1.5 px-3 text-[13px]", md: "h-10 gap-2 px-4 text-sm" };

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  kind?: keyof typeof KIND;
  size?: keyof typeof SIZE;
  icon?: Icon;
  busy?: boolean;
}
const buttonClass = (kind: keyof typeof KIND, size: keyof typeof SIZE, className?: string) =>
  cx("inline-flex shrink-0 items-center justify-center whitespace-nowrap tap rounded-full font-semibold [--give:0.95] disabled:pointer-events-none disabled:opacity-45", KIND[kind], SIZE[size], className);

export function Button({ kind = "soft", size = "md", icon: I, busy, className, children, ...rest }: ButtonProps) {
  return (
    <button type="button" {...rest} disabled={rest.disabled || busy} className={buttonClass(kind, size, className)}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : I && <I className="h-4 w-4" strokeWidth={2} />}
      {children}
    </button>
  );
}

export function LinkButton({ kind = "soft", size = "md", icon: I, className, children, ...rest }: Omit<ButtonProps, "busy" | "type"> & { href: string; target?: string }) {
  const { href, target } = rest;
  return (
    <a href={href} target={target} rel={target ? "noopener noreferrer" : undefined} onClick={rest.onClick as never} className={buttonClass(kind, size, className)}>
      {I && <I className="h-4 w-4" strokeWidth={2} />}
      {children}
    </a>
  );
}

export function IconButton({ icon: I, label, active, className, ...rest }: ComponentPropsWithRef<"button"> & { icon: Icon; label: string; active?: boolean }) {
  return (
    <button type="button" title={label} aria-label={label} {...rest} className={cx("grid h-9 w-9 shrink-0 place-items-center rounded-full [--give:0.88] disabled:opacity-40", active ? "bg-ink text-canvas [--down:0.6] [--hover:0.32]" : "text-muted hover:text-ink", className)}>
      <I className="h-[18px] w-[18px]" strokeWidth={1.9} />
    </button>
  );
}

export function Pill({ tone = "neutral", icon: I, children, className, title }: { tone?: Tone; icon?: Icon; children: ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={cx("inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold leading-none", TONE[tone], className)}>
      {I && <I className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />}
      <span className="truncate leading-tight">{children}</span>
    </span>
  );
}

/** The one mark behind whatever is chosen: it slides from the last one to the next (useGlide). Without a place there is none. */
export function Mark({ place, className }: { place: Place | null; className?: string }) {
  const [moves, setMoves] = useState(false);
  // It appears where it belongs, and only from then on does it slide.
  useEffect(() => {
    if (!place) return setMoves(false);
    const frame = requestAnimationFrame(() => setMoves(true));
    return () => cancelAnimationFrame(frame);
  }, [place]);
  if (!place) return null;
  return <span aria-hidden className={cx("pointer-events-none absolute left-0 top-0", moves && "transition-[transform,width,height] duration-300 ease-calm", className)} style={{ width: place.w, height: place.h, transform: `translate(${place.x}px, ${place.y}px)` }} />;
}

/** A small set of exclusive choices. */
export function Segmented<T extends string | number>({ value, options, onChange, label, className, wrap }: { value: T; options: { value: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void; label: string; className?: string; wrap?: boolean }) {
  const [box, place] = useGlide<HTMLDivElement>(value);
  return (
    <div ref={box} role="radiogroup" aria-label={label} className={cx("relative inline-flex max-w-full gap-0.5 rounded-full bg-sunken p-1", wrap ? "flex-wrap rounded-[22px]" : "overflow-x-auto [scrollbar-width:none]", className)}>
      <Mark place={place} className="rounded-full bg-ink" />
      {options.map((o) => (
        <button
          key={o.value}
          data-on={o.value === value || undefined}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value || !options.some((x) => x.value === value) ? 0 : -1}
          title={o.title}
          onClick={() => onChange(o.value)}
          onKeyDown={(e) => {
            const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
            if (!step) return;
            e.preventDefault();
            const at = options.findIndex((x) => x.value === value);
            const next = (at + step + options.length) % options.length;
            onChange(options[next].value);
            e.currentTarget.parentElement?.querySelectorAll<HTMLElement>("[role=radio]")[next]?.focus();
          }}
          className={cx("relative h-8 whitespace-nowrap rounded-full px-3.5 text-[13px] font-semibold", o.value === value ? "text-canvas" : "text-soft hover:text-ink")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className={cx("group relative h-8 w-[52px] shrink-0 rounded-full", on ? "bg-earned [--hover:0.1]" : "bg-muted/35")}>
      {/* Pressed, the knob stretches towards where it is going. */}
      <span className={cx("absolute top-1 h-6 w-6 rounded-full bg-[#fff] shadow transition-all duration-300 ease-[cubic-bezier(0.3,1.4,0.5,1)] group-active:w-7", on ? "left-6 group-active:left-5" : "left-1")} />
    </button>
  );
}

export function Field({ label, hint, children, className }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx("block", className)}>
      <span className="mb-1.5 block text-[13px] font-semibold text-soft">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[12.5px] leading-snug text-muted">{hint}</span>}
    </label>
  );
}

const parse = (text: string) => {
  const n = Number(text.trim().replace(",", "."));
  return text.trim() === "" || !Number.isFinite(n) ? null : n;
};

/**
 * A number you can clear and retype: it reports null while empty and only pulls the value
 * into range when you leave it. Accepts "72,5" as well as "72.5".
 */
export function NumberField({ value, onValue, min = 0, max = 100, digits = 2, lazy, className, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & { value: number | null; onValue: (v: number | null) => void; min?: number; max?: number; digits?: number; /** Wait until the field is left: for numbers that would pass through nonsense while typed. */ lazy?: boolean }) {
  const show = (v: number | null) => (v == null ? "" : String(Number(v.toFixed(digits))));
  const [draft, setDraft] = useState<string | null>(null);
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  return (
    <input
      type="text"
      inputMode="decimal"
      {...rest}
      value={draft ?? show(value)}
      onFocus={(e) => (setDraft(show(value)), e.currentTarget.select())}
      onChange={(e) => {
        const text = e.target.value.replace(/[^\d.,-]/g, "");
        setDraft(text);
        if (lazy) return;
        const n = parse(text);
        if (n == null) onValue(null);
        else if (n === clamp(n)) onValue(n);
      }}
      onBlur={() => {
        const n = draft == null ? null : parse(draft);
        if (n != null && (lazy ? clamp(n) !== value : n !== clamp(n))) onValue(Number(clamp(n).toFixed(digits)));
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault();
        const next = clamp((parse(draft ?? show(value)) ?? 0) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1));
        setDraft(show(next));
        onValue(next);
      }}
      className={cx("field text-right tabular-nums", className)}
    />
  );
}

// Next reloads the page when it goes back to a step of the history that isn't marked as its
// own, and following a link to "#/…" makes a step without the mark. So it is kept from the start.
let marks: Record<string, unknown> = {};
export function keepHistoryMarks() {
  const { sheet: _sheet, ...own } = history.state ?? {};
  if (own.__NA) marks = own;
}

let leaving: ReturnType<typeof setTimeout> | undefined;
/** The panels that are open, by the step they added. */
const opened = new Set<string>();
/** What waits until the browser has gone back. null: it isn't going back. */
let waiting: Set<() => void> | null = null;

/**
 * Takes away the step of a panel that was closed. The browser goes back a moment later (up to a
 * second on a slow phone) and would undo whatever was opened meanwhile. So another panel waits,
 * and another screen is opened again.
 */
function stepBack() {
  const here = location.hash;
  let to = here;
  waiting = new Set();
  const away = () => {
    if (location.hash !== here) to = location.hash;
  };
  const back = () => {
    if (location.hash !== here) return away();
    // The step of another one that is closed too.
    if (history.state?.sheet && !opened.has(history.state.sheet)) return history.back();
    done();
  };
  const done = () => {
    clearTimeout(late);
    window.removeEventListener("popstate", back);
    window.removeEventListener("hashchange", away);
    const next = waiting;
    waiting = null;
    if (to !== here) location.hash = to;
    next?.forEach((start) => start());
  };
  const late = setTimeout(done, 3000);
  window.addEventListener("popstate", back);
  window.addEventListener("hashchange", away);
  history.back();
}

/**
 * While something is open over the screen, "back" closes it instead of leaving. It adds one
 * step to the history and takes it away again when closed some other way.
 */
export function useBackCloses(open: boolean, id: string, onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const mine = () => history.state?.sheet === id;
    clearTimeout(leaving);
    const back = () => mine() || close.current();
    const start = () => {
      if (!mine()) history.pushState({ ...marks, sheet: id }, "");
      window.addEventListener("popstate", back);
    };
    opened.add(id);
    if (waiting) waiting.add(start);
    else start();
    return () => {
      opened.delete(id);
      waiting?.delete(start);
      window.removeEventListener("popstate", back);
      // Later, because a link inside may be about to go somewhere: then there is nothing to undo.
      leaving = setTimeout(() => mine() && !waiting && stepBack(), 0);
    };
  }, [open, id]);
}

/** A dialog: from the side on a computer, from the bottom on a phone. It starts in the field marked `data-first`. */
export function Sheet({ open, ...rest }: SheetProps & { open: boolean }) {
  return open ? <Panel {...rest} /> : null;
}

interface SheetProps {
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  center?: boolean;
}

function Panel({ onClose, title, subtitle, children, footer, wide, center }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const id = useId();
  const { t } = useT();
  useBackCloses(true, id, onClose);
  // It leaves the way it came. Here, because later it's no longer on the page.
  useLayoutEffect(() => {
    const d = ref.current!;
    return () => leaveBehind(d);
  }, []);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (!d.open) {
      opener.current = document.activeElement;
      d.showModal();
      // Left to itself the browser takes the first link or button, and WebKit draws a ring around it.
      (d.querySelector<HTMLElement>("[data-first]") ?? d).focus();
    }
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = "";
      // The sheet is already off the page, so the browser no longer gives the focus back by itself.
      if (document.activeElement === document.body && opener.current instanceof HTMLElement) opener.current.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      aria-labelledby={id}
      onClose={onClose}
      onCancel={(e) => (e.preventDefault(), onClose())}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      className={cx(
        "m-0 max-h-[min(92dvh,calc(100dvh-var(--safe-top)-0.5rem))] w-full max-w-full animate-up flex-col overflow-hidden rounded-t-[26px] open:flex border border-line bg-surface p-0 text-ink shadow-lift outline-none max-sm:mt-auto",
        center ? "sm:m-auto sm:animate-grow sm:rounded-card" : "sm:mb-3 sm:ml-auto sm:mr-[calc(0.75rem+var(--safe-right))] sm:mt-[max(0.75rem,var(--safe-top))] sm:h-[calc(100dvh-0.75rem-max(0.75rem,var(--safe-top)))] sm:max-h-none sm:animate-slide sm:rounded-card",
        wide ? "sm:w-[720px]" : "sm:w-[460px]",
      )}
    >
      <header onPointerDown={(e) => pullDown(ref.current!, e.nativeEvent, onClose)} className="relative flex items-start gap-3 border-b border-line px-5 pb-4 pt-5 max-sm:touch-none sm:px-6 sm:pt-4">
        <span aria-hidden className="absolute left-1/2 top-2 h-1 w-10 -translate-x-1/2 rounded-full bg-muted/35 sm:hidden" />
        <div className="min-w-0 flex-1">
          <h2 id={id} className="text-lg leading-snug">{title}</h2>
          {subtitle && <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p>}
        </div>
        <IconButton icon={X} label={t("Cerrar", "Close")} onClick={onClose} className="-mr-2 -mt-1" />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.25rem,var(--safe-bottom))] pt-5 sm:px-6">{children}</div>
      {footer && <footer className="empty:hidden flex flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-4 pb-[max(1rem,var(--safe-bottom))] sm:px-6">{footer}</footer>}
    </dialog>
  );
}

/** Text that is saved when you leave it. What isn't valid stays marked and unsaved. */
export function SavedInput({ value, onSave, valid, className, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & { value: string; onSave: (v: string) => void; valid?: (v: string) => boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const text = (draft ?? value).trim();
  const wrong = draft != null && !!valid && !valid(text);
  return (
    <input
      {...rest}
      value={draft ?? value}
      aria-invalid={wrong || undefined}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft == null || wrong) return;
        if (text !== value) onSave(text);
        setDraft(null);
      }}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      className={cx("field", wrong && "!border-terracotta-ink", className)}
    />
  );
}

export function Disclosure({ title, aside, children, open: initial = false, className }: { title: ReactNode; aside?: ReactNode; children: ReactNode; open?: boolean; className?: string }) {
  const [open, setOpen] = useState(initial);
  const id = useId();
  return (
    <div className={className}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)} className="tap -mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-ctl px-2 py-2 text-left">
        <span className="min-w-0 flex-1">{title}</span>
        {aside}
        <ChevronDown className={cx("h-4 w-4 shrink-0 text-muted transition-transform duration-300 ease-calm", open && "rotate-180")} />
      </button>
      {/* Grid rows animate the height without measuring it. */}
      <div id={id} className={cx("grid transition-[grid-template-rows] duration-300 ease-calm", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
        <div className={cx("min-h-0", open ? "overflow-visible" : "invisible overflow-hidden")}>{open && <div className="animate-fade pb-2 pt-1">{children}</div>}</div>
      </div>
    </div>
  );
}

export function Empty({ icon: I, title, children, action }: { icon: Icon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-4 py-10 text-center">
      <span className="mb-4 grid h-14 w-14 animate-grow place-items-center rounded-[20px] bg-sunken text-soft"><I className="h-6 w-6" strokeWidth={1.7} /></span>
      <h3 className="text-base">{title}</h3>
      {children && <p className="mt-1 max-w-sm text-sm text-muted">{children}</p>}
      {action && <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

/** A labelled number in a hairline-split row. */
export function Stat({ label, value, note, title }: { label: ReactNode; value: ReactNode; note?: ReactNode; title?: string }) {
  return (
    <div className="min-w-0 py-1" title={title}>
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="mt-0.5 text-[22px] font-semibold leading-tight tracking-tight">{value}</dd>
      {note && <dd className="mt-0.5 text-[12.5px] leading-snug text-muted">{note}</dd>}
    </div>
  );
}

export const Dot = ({ color, className }: { color: string; className?: string }) => <span aria-hidden className={cx("inline-block h-2.5 w-2.5 shrink-0 rounded-full", className)} style={{ background: color }} />;

/** Asks once more before something that can't be undone. */
export function ConfirmButton({ onConfirm, children, ask, ...rest }: ButtonProps & { onConfirm: () => void; ask: ReactNode }) {
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return;
    const timer = setTimeout(() => setSure(false), 4000);
    return () => clearTimeout(timer);
  }, [sure]);
  return (
    <Button {...rest} kind={sure ? "danger" : (rest.kind ?? "ghost")} onClick={() => (sure ? (setSure(false), onConfirm()) : setSure(true))}>
      {sure ? ask : children}
    </Button>
  );
}
