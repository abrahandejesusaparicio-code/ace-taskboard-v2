"use client";

import { useRef, useState, type ReactNode } from "react";
import { BellRing, Database, Download, FlaskConical, GraduationCap, Link2, ListX, Palette, Ruler, Trash2, Upload } from "lucide-react";
import { TopBar } from "@/components/app/Shell";
import { SyncActions, SyncStatus } from "@/components/app/SyncPanel";
import { useApp } from "@/components/app/state";
import { Button, Card, ConfirmButton, cx, Field, NumberField, SavedInput, Segmented, Sheet, Toggle, type Icon } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { toISODate } from "@/lib/dateRange";
import { projectionText } from "@/lib/grades/describe.ts";
import { DEFAULT_POLICY } from "@/lib/grades/policy.ts";
import type { GradePolicy, ProjectionMode, Rounding } from "@/lib/grades/types.ts";
import { IS_ANDROID_APP } from "@/lib/native";
import { CAN_TURN_OFF } from "@/lib/notify";
import { usePrefs, type Theme } from "@/lib/prefs";
import { DEMO, setDemo } from "@/lib/pulse/demoFlag.ts";
import { BackupError } from "@/lib/pulse/storage.ts";
import { saveFile } from "@/lib/saveFile";

export default function Settings() {
  const { t } = usePrefs();
  return (
    <>
      <TopBar title={t("Ajustes", "Settings")} />
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div className="space-y-5"><Moodle /><Rules /><Board /></div>
        <div className="space-y-5"><Look /><Notices /><Profile /><Data /><Sample /></div>
      </div>
    </>
  );
}

function Section({ icon: I, title, note, children }: { icon: Icon; title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <div className="mb-2 flex items-start gap-3.5">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-ctl bg-sunken text-soft"><I className="h-5 w-5" strokeWidth={1.8} /></span>
        <div className={cx("min-w-0", !note && "self-center")}>
          <h2 className="text-base">{title}</h2>
          {note && <p className="text-[13px] leading-snug text-muted">{note}</p>}
        </div>
      </div>
      {children}
    </Card>
  );
}

function Row({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 border-t border-line py-3.5 first:border-t-0 last:pb-0">
      <div className="min-w-0 flex-1 basis-48">
        <p className="text-[15px] font-semibold leading-snug">{label}</p>
        {hint && <p className="mt-0.5 text-[13px] leading-snug text-muted">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

function Moodle() {
  const { t } = usePrefs();
  return (
    <Section icon={Link2} title={t("Conexión con Moodle", "Moodle connection")} note={DEMO ? t("Estás viendo un cuatrimestre inventado.", "You are looking at a made-up term.") : t("Una sola lectura para tareas, notas y encuestas.", "One read for tasks, grades and surveys.")}>
      <SyncStatus />
      <div className="mt-3 flex flex-wrap justify-end gap-2 empty:hidden"><SyncActions /></div>
    </Section>
  );
}

/** What counts as passing. A single course can have its own rules in its plan. */
function Rules() {
  const { t, lang } = usePrefs();
  const { pulse } = useApp();
  const { policy } = pulse.data;
  const set = (patch: Partial<GradePolicy>) => pulse.setPolicy(patch);
  const changed = (Object.keys(DEFAULT_POLICY) as (keyof GradePolicy)[]).some((k) => policy[k] !== DEFAULT_POLICY[k]);
  return (
    <Section icon={Ruler} title={t("Reglas de nota", "Grading rules")} note={t("Valen para todas las materias. Una materia puede tener su propia meta en su plan.", "They apply to every course. A course can have its own target in its plan.")}>
      <Row label={t("Para aprobar", "To pass")} hint={t("Nota final mínima, de 0 a 100.", "Lowest final grade, from 0 to 100.")}>
        <NumberField lazy min={1} aria-label={t("Nota para aprobar", "Passing grade")} value={policy.passing} onValue={(v) => v != null && set({ passing: v, retakeFrom: Math.min(policy.retakeFrom, v) })} className="!w-24" />
      </Row>
      <Row label="Reválida" hint={t("Si el curso la ofrece, se puede rescatar una nota desde aquí hasta justo antes de aprobar.", "If the course offers it, a grade from here up to just below passing can be rescued.")}>
        <div className="flex items-center gap-3">
          {policy.retakeOffered && <NumberField lazy max={policy.passing} aria-label={t("Reválida desde", "Reválida from")} value={policy.retakeFrom} onValue={(v) => v != null && set({ retakeFrom: v })} className="!w-24" />}
          <Toggle on={policy.retakeOffered} onChange={(on) => set({ retakeOffered: on })} label={t("Hay reválida", "There is a reválida")} />
        </div>
      </Row>
      <Row label={t("Redondeo", "Rounding")} hint={t("Moodle no lo dice. Déjalo sin redondeo hasta confirmarlo con tu facultad.", "Moodle doesn't say. Leave it unrounded until your faculty confirms it.")}>
        <Segmented<Rounding> label={t("Redondeo", "Rounding")} value={policy.rounding} onChange={(rounding) => set({ rounding })} options={[{ value: "none", label: t("Ninguno", "None") }, { value: "half", label: t("A 0.5", "To 0.5") }, { value: "integer", label: t("Al entero", "To whole") }]} />
      </Row>
      <Row label={t("Crítica desde", "Critical from")} hint={t("Una materia es crítica si en lo que falta necesitas más que esto.", "A course is critical when what's left needs more than this.")}>
        <NumberField lazy min={1} aria-label={t("Crítica desde", "Critical from")} value={policy.criticalAt} onValue={(v) => v != null && set({ criticalAt: v })} className="!w-24" />
      </Row>
      <Row label={t("Cómo se estima el final", "How the final is estimated")} hint={`${projectionText(policy, lang).replace(/^./, (c) => c.toUpperCase())}.`}>
        <Segmented<ProjectionMode> label={t("Cómo se estima el final", "How the final is estimated")} value={policy.projection} onChange={(projection) => set({ projection })} options={[{ value: "category", label: t("Por categoría", "By category") }, { value: "overall", label: t("Por curso", "By course") }, { value: "recent", label: t("Últimas 3", "Last 3") }]} />
      </Row>
      {changed && <Button kind="ghost" size="sm" className="mt-3" onClick={() => set(DEFAULT_POLICY)}>{t("Volver a los valores de ULatina", "Back to ULatina's values")}</Button>}
    </Section>
  );
}

function Look() {
  const { t, lang, theme, setTheme, set, name } = usePrefs();
  return (
    <Section icon={Palette} title={t("Apariencia", "Appearance")}>
      <Row label={t("Tema", "Theme")}>
        <Segmented<Theme> label={t("Tema", "Theme")} value={theme} onChange={setTheme} options={[{ value: "light", label: t("Claro", "Light") }, { value: "dark", label: t("Oscuro", "Dark") }, { value: "system", label: t("Del sistema", "System") }]} />
      </Row>
      <Row label={t("Idioma", "Language")}>
        <Segmented<"es" | "en"> label={t("Idioma", "Language")} value={lang} onChange={(v) => set({ lang: v })} options={[{ value: "es", label: "Español" }, { value: "en", label: "English" }]} />
      </Row>
      <Row label={t("Tu nombre", "Your name")} hint={t("Para el saludo del inicio. Se queda en este dispositivo.", "For the greeting on the home screen. It stays on this device.")}>
        <SavedInput value={name ?? ""} onSave={(v) => set({ name: v })} aria-label={t("Tu nombre", "Your name")} maxLength={40} className="!w-44" />
      </Row>
    </Section>
  );
}

function Notices() {
  const { t } = usePrefs();
  const { reminders } = useApp();
  const { permission } = reminders;
  if (IS_ANDROID_APP) {
    return (
      <Section icon={BellRing} title={t("Avisos", "Notifications")}>
        <Row label={t("Aunque la app esté cerrada", "Even with the app closed")} hint={t("Este teléfono revisa Moodle solo: entregas nuevas, las que vencen en 24 y en 2 horas, las vencidas y las notas nuevas. Se activan o se callan en los ajustes de Android.", "This phone checks Moodle on its own: new assignments, those due in 24 and in 2 hours, overdue ones and new grades. Turn them on or off in Android's settings.")}>{null}</Row>
      </Section>
    );
  }
  return (
    <Section icon={BellRing} title={t("Avisos", "Notifications")} note={t("Notas nuevas, tareas que llegan solas, lo que vence pronto y tus clases (2 h, 1 h 30, 10 y 5 minutos antes).", "New grades, tasks that arrive on their own, what is due soon and your classes (2 h, 1 h 30, 10 and 5 minutes before).")}>
      <Row
        label={permission === "granted" ? t("Activados", "On") : permission === "denied" ? t("Bloqueados", "Blocked") : permission === "unsupported" ? t("No disponibles", "Not available") : t("Desactivados", "Off")}
        hint={permission === "denied" ? t("Este dispositivo los tiene bloqueados. Actívalos en sus ajustes y vuelve.", "This device blocks them. Allow them in its settings and come back.") : permission === "unsupported" ? t("Este dispositivo no muestra avisos.", "This device doesn't show notifications.") : t("Salen mientras la app está abierta.", "They appear while the app is open.")}
      >
        {permission === "default" && <Button kind="primary" onClick={reminders.requestPermission}>{t("Activar", "Turn on")}</Button>}
        {permission === "granted" && CAN_TURN_OFF && <Button onClick={reminders.silence}>{t("Desactivar", "Turn off")}</Button>}
      </Row>
    </Section>
  );
}

const FIELDS = [
  ["student_name", "Nombre", "Name"],
  ["student_id", "Cédula o carné", "Student ID"],
  ["degree", "Carrera", "Degree"],
  ["university", "Universidad", "University"],
] as const;

/** What the enrollment PDF says about the student. */
function Profile() {
  const { t } = usePrefs();
  const { schedule } = useApp();
  const { profile } = schedule;
  if (!profile) return null;
  return (
    <Section icon={GraduationCap} title={t("Perfil de estudiante", "Student profile")} note={t("Sale del PDF de tu matrícula.", "It comes from your enrollment PDF.")}>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {FIELDS.map(([field, es, en]) => <Field key={field} label={t(es, en)}><SavedInput value={profile[field] ?? ""} onSave={(v) => schedule.setProfileField(field, v)} /></Field>)}
      </div>
    </Section>
  );
}

function Board() {
  const { t } = usePrefs();
  const { tasks } = useApp();
  const [asking, setAsking] = useState(false);
  const done = tasks.tasks.filter((x) => x.completed).length;
  const all = tasks.tasks.length;
  const count = (n: number) => t(`${n} ${n === 1 ? "tarea" : "tareas"}`, `${n} ${n === 1 ? "task" : "tasks"}`);
  const again = t("Las que sigan pendientes en Moodle vuelven en la próxima sincronización.", "The ones still pending in Moodle come back with the next sync.");
  return (
    <Section icon={ListX} title={t("Limpiar el tablero", "Clear the board")} note={t("Se borran aquí y en tus otros dispositivos.", "They are deleted here and on your other devices.")}>
      <Row label={t("Completadas", "Completed")} hint={done ? count(done) : t("No hay ninguna.", "There are none.")}>
        <ConfirmButton kind="outline" disabled={!done} ask={t(`¿Borrar ${count(done)}?`, `Delete ${count(done)}?`)} onConfirm={() => tasks.clearCompleted()}>{t("Borrar completadas", "Delete completed")}</ConfirmButton>
      </Row>
      <Row label={t("Todas", "All")} hint={all ? count(all) : t("El tablero está vacío.", "The board is empty.")}>
        <Button kind="outline" disabled={!all} onClick={() => setAsking(true)}>{t("Borrar todas…", "Delete all…")}</Button>
      </Row>
      <Sheet
        open={asking}
        onClose={() => setAsking(false)}
        center
        title={t(`¿Borrar ${count(all)}?`, `Delete ${count(all)}?`)}
        footer={<><Button kind="ghost" onClick={() => setAsking(false)}>{t("Cancelar", "Cancel")}</Button><Button kind="danger" icon={Trash2} onClick={() => (tasks.clearAll(), setAsking(false))}>{t("Borrar todas", "Delete all")}</Button></>}
      >
        <p>{t("El tablero queda vacío en todos tus dispositivos, y no se puede deshacer.", "The board is emptied on all your devices, and it can't be undone.")} {again}</p>
      </Sheet>
    </Section>
  );
}

function Data() {
  const { t } = usePrefs();
  const { pulse, handin } = useApp();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  if (DEMO) return null;
  const save = async () => {
    try {
      const { saved, path } = await saveFile(`ace-taskboard-${toISODate(new Date())}.json`, pulse.backup());
      if (saved) toast(path ? t(`Respaldo guardado en ${path}`, `Backup saved in ${path}`) : t("Respaldo guardado", "Backup saved"));
    } catch (e) {
      toast({ tone: "warn", text: `${t("No se pudo guardar el respaldo", "The backup couldn't be saved")}: ${String((e as Error).message ?? e)}` });
    }
  };
  const restore = async (file?: File | null) => {
    if (!file) return;
    try {
      pulse.restore(await file.text());
      toast(t("Respaldo cargado. Lo más nuevo de cada lado se conservó.", "Backup loaded. The newest of each side was kept."));
    } catch (e) {
      const why = e instanceof BackupError ? e.reason : "unreadable";
      toast({ tone: "warn", text: why === "newer" ? t("Ese respaldo es de una versión más nueva de la app.", "That backup is from a newer version of the app.") : why === "foreign" ? t("Ese archivo no es un respaldo de Ace Taskboard.", "That file isn't an Ace Taskboard backup.") : t("No se pudo leer ese archivo.", "That file couldn't be read.") });
    }
  };
  const empty = !Object.keys(pulse.data.books).length && !Object.keys(pulse.data.overrides).length;
  return (
    <Section icon={Database} title={t("Tus notas en este dispositivo", "Your grades on this device")} note={t("Notas, planes y simulaciones no salen de aquí: ni a la nube del tablero ni a la página web.", "Grades, plans and what-ifs never leave it: not to the board's cloud, not to the website.")}>
      <Row label={t("Respaldo", "Backup")} hint={t("Un archivo con tus notas, planes, simulaciones y series. Sirve para pasarlas a otro dispositivo.", "A file with your grades, plans, what-ifs and series. Use it to move them to another device.")}>
        <div className="flex flex-wrap gap-2">
          <Button kind="outline" icon={Download} onClick={save}>{t("Guardar", "Save")}</Button>
          <Button kind="outline" icon={Upload} onClick={() => input.current?.click()}>{t("Cargar", "Load")}</Button>
          <input ref={input} type="file" accept="application/json,.json" aria-label={t("Archivo de respaldo", "Backup file")} className="hidden" onChange={(e) => (restore(e.target.files?.[0]), (e.target.value = ""))} />
        </div>
      </Row>
      <Row label={t("Borrar de este dispositivo", "Delete from this device")} hint={t("Notas, planes, simulaciones y archivos sin enviar. En Moodle no cambia nada.", "Grades, plans, what-ifs and files not sent. Nothing changes in Moodle.")}>
        <ConfirmButton kind="outline" icon={Trash2} disabled={empty} ask={t("¿Borrarlo todo?", "Delete everything?")} onConfirm={() => (pulse.forget(), handin.forget())}>{t("Borrar", "Delete")}</ConfirmButton>
      </Row>
    </Section>
  );
}

function Sample() {
  const { t } = usePrefs();
  return (
    <Section icon={FlaskConical} title={t("Datos de ejemplo", "Sample data")} note={t("Un cuatrimestre inventado para probar todo sin tocar lo tuyo.", "A made-up term to try everything without touching your own data.")}>
      <div className="mt-3 flex justify-end"><Button onClick={() => setDemo(!DEMO)}>{DEMO ? t("Salir del ejemplo", "Leave the sample") : t("Ver el ejemplo", "Open the sample")}</Button></div>
    </Section>
  );
}
