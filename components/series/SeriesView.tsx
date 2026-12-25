"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, Clapperboard, ExternalLink, Film, Pencil, Plus, Trash2, Tv2, Undo2 } from "lucide-react";
import { TopBar } from "@/components/app/Shell";
import { Button, Card, ConfirmButton, Empty, Field, IconButton, LinkButton, NumberField, Pill, SavedInput, Segmented, Sheet } from "@/components/ui";
import { disk } from "@/lib/disk";
import { usePrefs } from "@/lib/prefs";
import { DEMO } from "@/lib/pulse/demoFlag.ts";
import { finishEpisode, isLink, newSeries, parsePosition, positionOf, readSeries, SERIES_KEY, undoFinish, type Category, type Episode, type Series } from "@/lib/series.ts";

const KEY = DEMO ? "pulse.demo.series" : SERIES_KEY;

const SAMPLE = (): Series[] => {
  const seen = (s: Series, n: number) => Array.from({ length: n }).reduce<Series>((x) => finishEpisode(x, new Date()), s);
  const place = (s: Series, minutes: number, seconds: number) => ({ ...s, current: { ...s.current, minutes, seconds } });
  return [place(seen(newSeries("demo-1", "Westworld", "live-action"), 3), 35, 25), place(seen(newSeries("demo-2", "Frieren", "anime"), 11), 14, 5)];
};

/** The list on this device. What can't be read is set aside, never written over. */
function useSeries() {
  const load = () => {
    const text = disk.getItem(KEY);
    return text == null && DEMO ? SAMPLE() : readSeries(text);
  };
  const [list, setList] = useState(load);
  const [saved, setSaved] = useState(true);
  useEffect(() => {
    const other = (e: StorageEvent) => e.key === KEY && setList(load());
    window.addEventListener("storage", other);
    return () => window.removeEventListener("storage", other);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const save = (next: Series[]) => {
    try {
      if (list == null) disk.setItem(`${KEY}.unreadable`, disk.getItem(KEY) ?? "");
      disk.setItem(KEY, JSON.stringify(next));
      setSaved(true);
    } catch {
      setSaved(false);
    }
    setList(next);
  };
  return { list: list ?? [], broken: list == null, saved, save };
}

export default function SeriesView() {
  const { t } = usePrefs();
  const { list, broken, saved, save } = useSeries();
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<Category>("live-action");
  const [filter, setFilter] = useState<"all" | Category>("all");
  const [editing, setEditing] = useState<string | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const name: Record<Category, string> = { "live-action": t("Serie", "Series"), anime: "Anime" };
  const shown = list.filter((s) => filter === "all" || s.category === filter);
  const change = (next: Series) => save(list.map((s) => (s.id === next.id ? next : s)));
  const open = list.find((s) => s.id === editing);

  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    save([newSeries(crypto.randomUUID(), title.trim(), category), ...list]);
    setTitle("");
    if (filter !== category) setFilter("all");
  };

  return (
    <>
      <TopBar title="Series" sub={t("Por dónde vas en cada una, hasta el segundo.", "Where you are in each one, down to the second.")} />
      {(broken || !saved) && (
        <p role="alert" className="mb-5 rounded-card bg-peach px-5 py-3.5 text-sm text-peach-ink">
          {broken ? t("La lista guardada no se pudo leer. Si agregas algo empieza una nueva; la anterior se conserva aparte.", "The saved list couldn't be read. Adding something starts a new one; the old one is kept aside.") : t("Este dispositivo no dejó guardar. Los cambios se pierden al cerrar.", "This device refused to save. Changes are lost when you close.")}
        </p>
      )}
      <Card className="mb-5 !py-4">
        <form onSubmit={add} className="flex flex-wrap items-center gap-3">
          <input ref={box} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} aria-label={t("Título", "Title")} placeholder={t("Agregar una serie o un anime…", "Add a series or an anime…")} className="field min-w-0 flex-1 basis-56" />
          <Segmented<Category> label={t("Tipo", "Type")} value={category} onChange={setCategory} options={[{ value: "live-action", label: name["live-action"] }, { value: "anime", label: "Anime" }]} />
          <Button kind="primary" type="submit" icon={Plus} disabled={!title.trim()} className="max-sm:flex-1">{t("Agregar", "Add")}</Button>
        </form>
      </Card>
      {list.length > 0 && (
        <Segmented<"all" | Category> className="mb-5" label={t("Mostrar", "Show")} value={filter} onChange={setFilter} options={[{ value: "all", label: t(`Todo (${list.length})`, `All (${list.length})`) }, { value: "live-action", label: "Series" }, { value: "anime", label: "Anime" }]} />
      )}
      {shown.length ? (
        <ul className="cascade grid gap-5 lg:grid-cols-2">{shown.map((s) => <li key={s.id}><SeriesCard series={s} kind={name[s.category]} onChange={change} onEdit={() => setEditing(s.id)} /></li>)}</ul>
      ) : (
        <Card className="!p-0">
          <Empty icon={Clapperboard} title={list.length ? t("Nada de este tipo", "None of this type") : t("Aún no sigues ninguna", "You aren't following any yet")} action={<Button icon={Plus} onClick={() => box.current?.focus()}>{t("Agregar la primera", "Add the first one")}</Button>}>
            {t("Guarda la temporada, el episodio y el minuto donde te quedaste.", "Keep the season, the episode and the minute where you stopped.")}
          </Empty>
        </Card>
      )}
      {open && <EditSheet key={open.id} series={open} name={name} onChange={change} onRemove={() => (setEditing(null), save(list.filter((s) => s.id !== open.id)))} onClose={() => setEditing(null)} />}
    </>
  );
}

function SeriesCard({ series: s, kind, onChange, onEdit }: { series: Series; kind: string; onChange: (s: Series) => void; onEdit: () => void }) {
  const { t } = usePrefs();
  const now = s.current;
  const seen = s.finished.length;
  const set = (patch: Partial<Episode>) => onChange({ ...s, current: { ...now, ...patch } });
  const I = s.category === "anime" ? Tv2 : Film;
  return (
    <Card className="flex h-full flex-col gap-4">
      <div className="flex items-start gap-3.5">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-[14px] bg-blue text-blue-ink"><I className="h-5 w-5" strokeWidth={1.8} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg leading-tight [overflow-wrap:anywhere]">{s.title}</h2>
          <p className="mt-0.5 text-[13px] text-muted">{kind}{seen > 0 && `, ${t(`${seen} ${seen === 1 ? "episodio visto" : "episodios vistos"}`, `${seen} ${seen === 1 ? "episode" : "episodes"} seen`)}`}</p>
        </div>
        <IconButton icon={Pencil} label={t(`Editar ${s.title}`, `Edit ${s.title}`)} onClick={onEdit} />
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label={t("Temporada", "Season")}><NumberField lazy min={1} max={999} digits={0} value={now.season} onValue={(v) => v && set({ season: v })} className="!text-left" /></Field>
        <Field label={t("Episodio", "Episode")}><NumberField lazy min={1} max={9999} digits={0} value={now.episode} onValue={(v) => v && set({ episode: v })} className="!text-left" /></Field>
        <Field label={t("Minuto", "Minute")}><SavedInput value={positionOf(now)} valid={(v) => !!parsePosition(v)} onSave={(v) => set(parsePosition(v)!)} onFocus={(e) => e.currentTarget.select()} title="35, 35:25, 1:05:25" className="tabular-nums" /></Field>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button kind="primary" icon={Check} onClick={() => onChange(finishEpisode(s, new Date()))}>{t(`Terminé el episodio ${now.episode}`, `Finished episode ${now.episode}`)}</Button>
        {now.url && isLink(now.url) && <LinkButton href={now.url} target="_blank" icon={ExternalLink}>{t("Seguir viendo", "Keep watching")}</LinkButton>}
      </div>
      {seen > 0 && (
        <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-line pt-3.5">
          {s.finished.slice(0, 5).map((e, i) => <Pill key={i}>{t("T", "S")}{e.season} E{e.episode}</Pill>)}
          {seen > 5 && <span className="px-1 text-[13px] text-muted">{t(`y ${seen - 5} más`, `and ${seen - 5} more`)}</span>}
          <Button kind="ghost" size="sm" icon={Undo2} className="ml-auto" onClick={() => onChange(undoFinish(s))}>{t("Deshacer el último", "Undo the last")}</Button>
        </div>
      )}
    </Card>
  );
}

function EditSheet({ series: s, name, onChange, onRemove, onClose }: { series: Series; name: Record<Category, string>; onChange: (s: Series) => void; onRemove: () => void; onClose: () => void }) {
  const { t } = usePrefs();
  const [title, setTitle] = useState(s.title);
  const [category, setCategory] = useState(s.category);
  const [url, setUrl] = useState(s.current.url);
  const ready = !!title.trim() && isLink(url);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    onChange({ ...s, title: title.trim(), category, current: { ...s.current, url: url.trim() } });
    onClose();
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={s.title}
      footer={<><ConfirmButton className="mr-auto" icon={Trash2} ask={t("¿Borrarla?", "Delete it?")} onConfirm={onRemove}>{t("Borrar", "Delete")}</ConfirmButton><Button kind="ghost" onClick={onClose}>{t("Cancelar", "Cancel")}</Button><Button kind="primary" type="submit" form="edit-series" disabled={!ready}>{t("Guardar", "Save")}</Button></>}
    >
      <form id="edit-series" onSubmit={submit} className="space-y-4">
        <Field label={t("Título", "Title")}><input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} className="field" /></Field>
        <div>
          <p className="mb-1.5 text-[13px] font-semibold text-soft">{t("Tipo", "Type")}</p>
          <Segmented<Category> label={t("Tipo", "Type")} value={category} onChange={setCategory} options={[{ value: "live-action", label: name["live-action"] }, { value: "anime", label: "Anime" }]} />
        </div>
        <Field label={t("Enlace de este episodio", "Link to this episode")} hint={t("Opcional. Se quita al terminar el episodio.", "Optional. It is removed when you finish the episode.")}>
          <input type="url" value={url} aria-invalid={!isLink(url)} placeholder="https://…" onChange={(e) => setUrl(e.target.value)} className="field" />
        </Field>
        {!isLink(url) && <p role="alert" className="text-[13px] text-terracotta-ink">{t("El enlace debe empezar con https:// o http://.", "The link has to start with https:// or http://.")}</p>}
      </form>
    </Sheet>
  );
}
