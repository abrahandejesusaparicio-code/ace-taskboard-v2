"use client";

import { useState, type FormEvent } from "react";
import { BookOpen, CheckCircle2, CircleAlert, CloudOff, FlaskConical, FolderTree, KanbanSquare, Lock, MessageSquareHeart, PlugZap, RefreshCw } from "lucide-react";
import { foldersText } from "@/components/folders/words";
import { Button, cx, Field, Pill, Sheet, type Icon, type Tone } from "@/components/ui";
import { NO_SESSION } from "@/lib/account/guard.ts";
import { DEMO, setDemo } from "@/lib/pulse/demoFlag.ts";
import { MOODLE_ACCESS } from "@/lib/moodle/transport.ts";
import type { PartStatus } from "@/lib/pulse/storage.ts";
import { useT } from "@/lib/prefs";
import { inEnglish } from "@/lib/said.ts";
import { standing } from "@/lib/folders/useFolders";
import { ago } from "@/lib/when.ts";
import { useApp } from "./state";

const DAY = 86_400_000;

/** The website: its server may update the board, but grades are never read there. */
const WEBSITE = MOODLE_ACCESS === "none" && !DEMO;

/** The board is as fresh as the last one who filled it. Another's failure matters only if this device never could. */
function useTasksStatus(): PartStatus {
  const { pulse, board: { last } } = useApp();
  const own = pulse.data.sync.tasks;
  if (!last || last.at <= (own.at ?? 0) || (!last.ok && own.at)) return own;
  return { state: last.ok ? "ok" : "error", at: last.ok ? last.at : null, tried: last.at, message: last.ok ? null : last.summary, auth: false };
}

/** One sentence for the whole sync, for the button in the top bar. */
export function useSyncLabel(): { text: string; tone: Tone; icon: Icon; busy: boolean } {
  const { t, lang } = useT();
  const { pulse, board, now, offline } = useApp();
  const { grades } = pulse.data.sync;
  const tasks = useTasksStatus();
  const at = Math.max(grades.at ?? 0, tasks.at ?? 0);
  if (pulse.syncing || board.busy) return { text: pulse.progress ? t(`Leyendo ${pulse.progress.done} de ${pulse.progress.total}`, `Reading ${pulse.progress.done} of ${pulse.progress.total}`) : t("Actualizando", "Updating"), tone: "neutral", icon: RefreshCw, busy: true };
  if (DEMO) return { text: t("Datos de ejemplo", "Sample data"), tone: "lavender", icon: FlaskConical, busy: false };
  if (offline) return { text: t("Sin conexión", "Offline"), tone: "peach", icon: CloudOff, busy: false };
  if (pulse.session === "expired" || pulse.session === "off") return { text: t("Reconectar Moodle", "Reconnect Moodle"), tone: pulse.session === "expired" ? "terracotta" : "blue", icon: PlugZap, busy: false };
  if (pulse.session === "never") return { text: t("Conectar Moodle", "Connect Moodle"), tone: "blue", icon: PlugZap, busy: false };
  if (!at) return tasks.state === "error" ? { text: t("No se pudo sincronizar", "Couldn't sync"), tone: "peach", icon: CircleAlert, busy: false } : { text: t("Sincronizar", "Sync"), tone: "blue", icon: RefreshCw, busy: false };
  if (grades.state === "error" || tasks.state === "error") return { text: t(`Sin actualizar desde ${ago(at, lang, now)}`, `Last updated ${ago(at, lang, now)}`), tone: "peach", icon: CircleAlert, busy: false };
  return { text: ago(at, lang, now), tone: now - at > DAY ? "peach" : "neutral", icon: grades.state === "partial" ? CircleAlert : CheckCircle2, busy: false };
}

/** `paused`: this app is disconnected, so nothing newer will come. */
function PartRow({ icon: I, name, status, partialText, okText, paused }: { icon: Icon; name: string; status: PartStatus; partialText: string; okText?: string | null; paused?: boolean }) {
  const { t, lang } = useT();
  const { now } = useApp();
  const when = status.at ? ago(status.at, lang, now) : null;
  const look: Record<PartStatus["state"], { tone: Tone; label: string }> = {
    never: { tone: "neutral", label: t("Sin leer", "Not read yet") },
    ok: paused ? { tone: "neutral", label: t("En pausa", "Paused") } : now - (status.at ?? 0) > DAY ? { tone: "peach", label: t("Desactualizado", "Out of date") } : { tone: "sage", label: t("Al día", "Up to date") },
    partial: { tone: "peach", label: t("En parte", "Partly") },
    error: { tone: "terracotta", label: status.auth ? t("Sesión vencida", "Session expired") : t("Falló", "Failed") },
  };
  return (
    <li className="flex gap-3 py-3.5">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-ctl bg-sunken text-soft"><I className="h-5 w-5" strokeWidth={1.8} /></span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{name}</p>
        <p className="text-[13px] text-muted">{when ? `${t("Última lectura", "Last read")}: ${when}` : t("Todavía no se ha leído.", "Not read yet.")}</p>
        {status.state === "partial" && <p className="mt-1 text-[13px] text-peach-ink">{status.message ? `${partialText}: ${status.message}` : t("Faltaron algunas fechas o entregas; se muestran las anteriores.", "Some dates or submissions were missing; the previous ones are shown.")}</p>}
        {status.state === "error" && <p className="mt-1 text-[13px] text-terracotta-ink">{status.auth ? t("Moodle pide iniciar sesión otra vez. Tus datos siguen aquí.", "Moodle wants you to sign in again. Your data is still here.") : `${status.message === NO_SESSION ? t("Tu sesión en el tablero terminó: entra otra vez.", "Your board session ended: sign in again.") : (status.message ?? "")} ${t("Se conserva lo anterior.", "The previous data is kept.")}`}</p>}
        {status.state === "ok" && (status.message ?? okText)?.split("\n").map((line) => <p key={line} className="mt-1 text-[13px] text-soft">{line}</p>)}
      </div>
      <Pill tone={look[status.state].tone} className="self-start">{look[status.state].label}</Pill>
    </li>
  );
}

/** What Moodle publishes, on its way to the computer's folders. Only for who has them. */
function FoldersRow() {
  const { t } = useT();
  const { folders } = useApp();
  const { look, step, error, options } = folders;
  if (!look?.root) return null;
  const s = standing(folders);
  const [tone, label]: [Tone, string] = !look.ready || error ? ["peach", t("Esperando", "Waiting")] : options.paused ? ["neutral", t("En pausa", "Paused")] : step ? ["blue", t("Preparando", "Preparing")] : s.wrong || s.fetch || s.convert ? ["peach", t("En parte", "Partly")] : ["sage", t("Al día", "Up to date")];
  return (
    <li className="flex gap-3 py-3.5">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-ctl bg-sunken text-soft"><FolderTree className="h-5 w-5" strokeWidth={1.8} /></span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{t("Carpetas de tareas", "Assignment folders")}</p>
        <p className="text-[13px] text-muted [overflow-wrap:anywhere]">{foldersText(folders, t)}</p>
      </div>
      <Pill tone={tone} className="self-start">{label}</Pill>
    </li>
  );
}

export function SyncPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useT();
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t("Conexión con Moodle", "Moodle connection")}
      subtitle={DEMO ? t("Estás viendo un cuatrimestre inventado.", "You are looking at a made-up term.") : t("Una sola lectura para tareas, notas y encuestas.", "One read for tasks, grades and surveys.")}
      footer={<SyncActions />}
    >
      <SyncStatus />
    </Sheet>
  );
}

export function SyncActions() {
  const { t } = useT();
  const { pulse, board } = useApp();
  if (WEBSITE) return <Button kind="primary" icon={RefreshCw} busy={board.busy} onClick={board.request}>{t("Actualizar el tablero", "Update the board")}</Button>;
  const canSync = DEMO || (MOODLE_ACCESS !== "none" && pulse.connected !== false);
  return (
    <>
      {DEMO && <Button kind="ghost" onClick={() => setDemo(false)}>{t("Salir del ejemplo", "Leave the sample")}</Button>}
      {canSync && !DEMO && <Button kind="ghost" disabled={pulse.syncing} onClick={() => pulse.sync({ full: true })} title={t("Vuelve a leer también los cuatrimestres terminados", "Reads finished terms again too")}>{t("Releer todo", "Re-read all")}</Button>}
      {canSync && <Button kind="primary" icon={RefreshCw} busy={pulse.syncing} onClick={() => pulse.sync()}>{pulse.progress ? `${pulse.progress.done}/${pulse.progress.total}` : t("Sincronizar ahora", "Sync now")}</Button>}
    </>
  );
}

/** What was read, when, and what went wrong. */
export function SyncStatus() {
  const { t } = useT();
  const { pulse, board } = useApp();
  const { sync } = pulse.data;
  const tasks = useTasksStatus();
  const off = pulse.session === "never" || pulse.session === "off";
  return (
    <>
      {!pulse.saved && <p className="mb-4 rounded-ctl bg-terracotta px-4 py-3 text-[13px] text-terracotta-ink">{t("Este dispositivo no dejó guardar. Lo que cambies se pierde al cerrar.", "This device refused to save. Changes are lost when you close.")}</p>}
      {WEBSITE && <p className="mb-2 rounded-ctl bg-blue px-4 py-3 text-[13px] text-blue-ink">{t("En la página web solo está el tablero. Tus notas son privadas y solo se leen desde la app.", "The website only has the board. Your grades are private and only the app reads them.")}</p>}
      {board.problem && <p role="alert" className="mb-2 rounded-ctl bg-peach px-4 py-3 text-[13px] text-peach-ink">{board.problem === "off" ? t("Esta página no tiene acceso a Moodle. La app y el organizador de tu PC actualizan el tablero solos.", "This page has no access to Moodle. The app and the organizer on your computer update the board on their own.") : `${t("No se pudo actualizar", "Couldn't update")}: ${board.problem}`}</p>}
      {(off || pulse.session === "expired") && <Connect />}
      <ul className="divide-y divide-line">
        <PartRow icon={KanbanSquare} name={t("Tareas del tablero", "Board tasks")} status={tasks} partialText="" paused={off && tasks === sync.tasks} />
        {!WEBSITE && (
          <>
            <PartRow icon={BookOpen} name={t("Notas y materias", "Grades and courses")} status={sync.grades} paused={off} partialText={t("No se pudieron leer", "Couldn't read")} okText={pulse.data.gone.length ? t(`${pulse.data.gone.length} cursos ya no aparecen en Moodle; se conserva su última copia.`, `${pulse.data.gone.length} courses are no longer listed in Moodle; their last copy is kept.`) : null} />
            <PartRow icon={MessageSquareHeart} name={t("Encuestas pendientes", "Pending surveys")} status={sync.surveys} paused={off} partialText="" />
            <FoldersRow />
          </>
        )}
      </ul>
      {MOODLE_ACCESS === "app" && pulse.connected && !DEMO && <Button kind="ghost" size="sm" className="mt-3" onClick={pulse.logout}>{t("Desconectar esta app de Moodle", "Disconnect this app from Moodle")}</Button>}
    </>
  );
}

function Connect() {
  const { t } = useT();
  const { pulse } = useApp();
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (MOODLE_ACCESS === "dev") {
    return <p className="mb-4 rounded-ctl bg-blue px-4 py-3 text-[13px] text-blue-ink">{t("En desarrollo se usa la sesión que guarda Burden Over. Ábrelo, inicia sesión y vuelve.", "In development the session saved by Burden Over is used. Open it, sign in and come back.")}</p>;
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await pulse.login(user, password);
    } catch (err) {
      const said = (err as Error).message;
      setError(t(said, inEnglish(said)));
    } finally {
      setPassword("");
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="mb-5 space-y-3 rounded-[18px] border border-line bg-canvas p-4">
      <Field label={t("Usuario de Moodle", "Moodle username")}><input className="field" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={user} onChange={(e) => setUser(e.target.value)} /></Field>
      <Field label={t("Contraseña", "Password")}><input className="field" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
      {error && <p role="alert" className="text-[13px] text-terracotta-ink">{error}</p>}
      <div className="flex items-center justify-between gap-3">
        <p className={cx("flex items-start gap-2 text-[12.5px] leading-snug text-muted")}><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t("La contraseña va directo a Moodle y no se guarda.", "The password goes straight to Moodle and isn't saved.")}</p>
        <Button kind="primary" type="submit" busy={busy}>{t("Conectar", "Connect")}</Button>
      </div>
    </form>
  );
}
