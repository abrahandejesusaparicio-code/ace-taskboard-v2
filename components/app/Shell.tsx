"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Bell, BookOpen, CalendarDays, ChevronRight, Clapperboard, Home, KanbanSquare, LayoutGrid, Search, Settings, SlidersHorizontal, X } from "lucide-react";
import { cx, IconButton, Mark, Sheet, TONE, type Icon, type Tone } from "@/components/ui";
import { LOGO, LOGO_GREEN } from "@/lib/logo";
import { useGlide } from "@/lib/motion";
import { useT } from "@/lib/prefs";
import { go, href, useRoute, type View } from "@/lib/route";
import { SyncPanel, useSyncLabel } from "./SyncPanel";
import { NewsPanel, useUnread } from "./NewsPanel";
import { useApp } from "./state";
import { ThemeButton } from "./ThemeButton";
import { useUi } from "./ui-state";

interface Item {
  view: View;
  icon: Icon;
  label: string;
  /** What is there, for the menu that has room to say it. */
  about?: string;
  tone?: Tone;
}

function useNav(): { main: Item[]; more: Item[] } {
  const { t } = useT();
  return {
    main: [
      { view: "home", icon: Home, label: t("Inicio", "Home") },
      { view: "tasks", icon: KanbanSquare, label: t("Tareas", "Tasks") },
      { view: "subjects", icon: BookOpen, label: t("Materias", "Subjects") },
      { view: "simulator", icon: SlidersHorizontal, label: t("Simulador", "Simulator") },
    ],
    more: [
      { view: "calendar", icon: CalendarDays, label: t("Calendario", "Calendar"), about: t("Tu horario y lo que vence", "Your classes and what is due"), tone: "blue" },
      { view: "series", icon: Clapperboard, label: "Series", about: t("Lo que estás viendo", "What you are watching"), tone: "lavender" },
      { view: "settings", icon: Settings, label: t("Ajustes", "Settings"), about: t("Tu nombre, avisos y conexiones", "Your name, notifications and connections"), tone: "sage" },
    ],
  };
}

function RailLink({ item, on }: { item: Item; on: boolean }) {
  return (
    <a href={href(item.view)} aria-current={on ? "page" : undefined} className="group relative flex w-full flex-col items-center gap-1 rounded-2xl py-1">
      <span data-on={on || undefined} className={cx("grid h-11 w-11 place-items-center rounded-full transition duration-200 group-active:scale-90", on ? "text-ink" : "text-muted group-hover:bg-sunken group-hover:text-ink")}>
        <item.icon key={String(on)} className={cx("h-5 w-5", on && "animate-pop")} strokeWidth={on ? 2.2 : 1.8} />
      </span>
      <span className={cx("text-[11.5px] leading-none transition-colors duration-200", on ? "font-bold text-ink" : "font-medium text-muted")}>{item.label}</span>
    </a>
  );
}

function Logo() {
  return (
    <a href="#/" aria-label="Ace Taskboard" className="tap rounded-[20%] transition-transform [--give:0.9] hover:rotate-[-4deg]">
      <svg viewBox="0 0 512 512" className="h-12 w-12" aria-hidden data-mark>
        <rect width="512" height="512" rx="104" fill={LOGO_GREEN} />
        <path d={LOGO} fill="#fff" />
      </svg>
    </a>
  );
}

function SearchBox() {
  const { t } = useT();
  const { query, setQuery } = useUi();
  const { view } = useRoute();
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest?.("input, textarea, select, dialog");
      const asks = (e.key === "/" && !typing) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !document.querySelector("dialog[open]"));
      if (asks && ref.current?.offsetParent) (e.preventDefault(), ref.current.focus());
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return (
    <div className="relative hidden w-52 md:block xl:w-64">
      <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
      <input
        ref={ref}
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          if (e.target.value && view !== "tasks") go("tasks");
        }}
        onKeyDown={(e) => e.key === "Escape" && (setQuery(""), e.currentTarget.blur())}
        placeholder={t("Buscar tareas…", "Search tasks…")}
        aria-label={t("Buscar tareas", "Search tasks")}
        className="h-10 w-full rounded-full border border-line bg-surface pl-10 pr-9 text-sm outline-none transition-colors placeholder:text-muted hover:border-muted/50 focus:border-ink/60 [&::-webkit-search-cancel-button]:hidden"
      />
      {query && <button type="button" aria-label={t("Borrar", "Clear")} onClick={() => (setQuery(""), ref.current?.focus())} className="absolute right-2.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full text-muted hover:text-ink"><X className="h-3.5 w-3.5" /></button>}
    </div>
  );
}

/** The title of each screen lives here, beside what is always at hand. */
export function TopBar({ title, sub, back }: { title: ReactNode; sub?: ReactNode; back?: ReactNode }) {
  const { t } = useT();
  const { setPanel } = useUi();
  const sync = useSyncLabel();
  const unread = useUnread();
  return (
    <header className="flex items-start gap-3 pb-5 pt-1 md:pb-7">
      {back}
      <div className="min-w-0 flex-1 pt-0.5">
        <h1 className="text-[22px] leading-tight md:text-[27px]">{title}</h1>
        {sub && <p className="mt-0.5 text-sm text-muted">{sub}</p>}
      </div>
      <SearchBox />
      <button type="button" onClick={() => setPanel("sync")} aria-label={`Moodle: ${sync.text}`} title={sync.text} className={cx("flex h-10 max-w-[46vw] items-center gap-2 rounded-full border border-line px-3 text-[13px] font-semibold", sync.tone === "neutral" ? "bg-surface text-soft" : TONE[sync.tone])}>
        <sync.icon className={cx("h-4 w-4 shrink-0", sync.busy && "animate-spin")} strokeWidth={2} />
        <span className="truncate max-sm:hidden">{sync.text}</span>
      </button>
      <div className="relative">
        <IconButton icon={Bell} label={unread ? t(`Novedades: ${unread} sin leer`, `News: ${unread} unread`) : t("Novedades", "News")} onClick={() => setPanel("news")} className={cx("!h-10 !w-10 border border-line bg-surface", unread > 0 && "[&>svg]:animate-ring")} />
        {unread > 0 && <span key={unread} aria-hidden className="pointer-events-none absolute animate-pop -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-sim px-1 text-[11px] font-bold leading-none text-surface">{unread > 9 ? "9+" : unread}</span>}
      </div>
      <ThemeButton className="h-10 w-10 border border-line bg-surface text-muted hover:text-ink" />
    </header>
  );
}

const TAB = "group relative flex min-w-0 flex-1 flex-col items-center gap-1 pb-2 pt-2.5 text-[11.5px] leading-[1.5]";

function TabIcon({ icon: I, on }: { icon: Icon; on: boolean }) {
  return <span data-on={on || undefined} className={cx("grid h-7 w-12 place-items-center rounded-full transition duration-200 group-active:scale-90", on && "text-sage-ink")}><I key={String(on)} className={cx("h-5 w-5", on && "animate-pop")} strokeWidth={on ? 2.2 : 1.8} /></span>;
}

export function Shell({ children }: { children: ReactNode }) {
  const { t } = useT();
  const { view, id } = useRoute();
  const { main, more } = useNav();
  const { panel, setPanel } = useUi();
  const { pulse } = useApp();
  const [rail, onRail] = useGlide<HTMLElement>(view);
  const [bar, onBar] = useGlide<HTMLDivElement>(view);
  const inMore = more.some((i) => i.view === view);
  // A new screen closes whatever was open over the old one.
  useEffect(() => setPanel(null), [view, id, setPanel]);

  return (
    <>
      <a href="#content" onClick={(e) => (e.preventDefault(), document.getElementById("content")?.focus())} className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-full focus:bg-ink focus:px-4 focus:py-2 focus:text-canvas">
        {t("Ir al contenido", "Skip to content")}
      </a>
      <div className="mx-auto flex min-h-dvh max-w-[1480px] overflow-x-clip pl-[var(--safe-left)] pr-[var(--safe-right)]">
        <nav ref={rail} aria-label={t("Principal", "Main")} className="sticky top-0 hidden h-dvh w-[92px] shrink-0 flex-col items-center gap-2.5 overflow-y-auto px-2 pb-5 pt-[max(1.25rem,var(--safe-top))] [scrollbar-width:none] md:flex">
          <Mark place={onRail} className="rounded-full border border-line bg-surface shadow-card" />
          <Logo />
          <div className="mt-5 flex w-full flex-col gap-2.5">{[...main, more[0]].map((i) => <RailLink key={i.view} item={i} on={view === i.view} />)}</div>
          <div className="mt-auto flex w-full flex-col gap-2.5 pt-4">{more.slice(1).map((i) => <RailLink key={i.view} item={i} on={view === i.view} />)}</div>
        </nav>
        <main id="content" tabIndex={-1} className="min-w-0 flex-1 px-4 pb-[calc(6.5rem+var(--safe-bottom))] pt-[max(1rem,var(--safe-top))] outline-none md:px-7 md:pb-14 md:pt-[max(1.5rem,var(--safe-top))] xl:pr-10">
          {pulse.ready && children}
        </main>
      </div>
      {/* What scrolls by fades under the phone's clock. Without a status bar it has no height. */}
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-30 h-[var(--safe-top)] bg-gradient-to-b from-canvas from-65% to-canvas/0" />
      <nav aria-label={t("Principal", "Main")} className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-surface/95 pb-[var(--safe-bottom)] pl-[var(--safe-left)] pr-[var(--safe-right)] backdrop-blur md:hidden">
        <div ref={bar} className="relative flex flex-1">
          <Mark place={onBar} className="rounded-full bg-sage" />
          {main.map((i) => (
            <a key={i.view} href={href(i.view)} aria-current={view === i.view ? "page" : undefined} className={cx(TAB, view === i.view ? "font-bold text-ink" : "font-medium text-muted")}><TabIcon icon={i.icon} on={view === i.view} />{i.label}</a>
          ))}
          <button type="button" onClick={() => setPanel("more")} aria-haspopup="dialog" aria-expanded={panel === "more"} className={cx(TAB, "plain", inMore ? "font-bold text-ink" : "font-medium text-muted")}><TabIcon icon={LayoutGrid} on={inMore} />{t("Más", "More")}</button>
        </div>
      </nav>
      <SyncPanel open={panel === "sync"} onClose={() => setPanel(null)} />
      <NewsPanel open={panel === "news"} onClose={() => setPanel(null)} />
      <Sheet open={panel === "more"} onClose={() => setPanel(null)} title={t("Más", "More")}>
        <ul className="cascade -my-1.5">
          {more.map((i) => (
            <li key={i.view}>
              <a href={href(i.view)} onClick={() => setPanel(null)} aria-current={view === i.view ? "page" : undefined} className="tap -mx-2 flex items-center gap-4 rounded-[18px] px-2 py-2.5">
                <span className={cx("grid h-12 w-12 shrink-0 place-items-center rounded-2xl", TONE[i.tone ?? "neutral"])}><i.icon className="h-[22px] w-[22px]" strokeWidth={1.9} /></span>
                <span className="min-w-0 flex-1"><b className="block font-semibold">{i.label}</b><span className="block text-[13px] leading-snug text-muted">{i.about}</span></span>
                <ChevronRight aria-hidden className="h-4 w-4 text-muted" />
              </a>
            </li>
          ))}
        </ul>
      </Sheet>
    </>
  );
}
