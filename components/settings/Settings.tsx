"use client";

import { useRef, useState, type ReactNode } from "react";
import { BellRing, CalendarDays, CircleAlert, CircleFadingArrowUp, CircleUser, Database, Download, FlaskConical, FolderOpen, FolderTree, GraduationCap, Link2, ListX, LogOut, Palette, Ruler, Trash2, Upload } from "lucide-react";
import { TopBar } from "@/components/app/Shell";
import { SyncActions, SyncStatus } from "@/components/app/SyncPanel";
import { useApp } from "@/components/app/state";
import { Converter, fileTrouble, foldersText, useShow } from "@/components/folders/words";
import { troubleText } from "@/components/assignment/words";
import { Button, Card, ConfirmButton, cx, Field, LinkButton, NumberField, SavedInput, Segmented, Sheet, Toggle, type Icon } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { ALONE, setAlone } from "@/lib/account/alone.ts";
import { askToSignIn, signOut, signOutOthers, useAccount } from "@/lib/account/account";
import { authText } from "@/lib/account/words.ts";
import { toISODate } from "@/lib/dateRange";
import { projectionText } from "@/lib/grades/describe.ts";
import { DEFAULT_POLICY } from "@/lib/grades/policy.ts";
import type { GradePolicy, ProjectionMode, Rounding } from "@/lib/grades/types.ts";
import { IS_ANDROID_APP, IS_APP } from "@/lib/native";
import { CAN_TURN_OFF } from "@/lib/notify";
import { usePrefs, type Theme } from "@/lib/prefs";
import { DEMO, setDemo } from "@/lib/pulse/demoFlag.ts";
import { BackupError } from "@/lib/pulse/storage.ts";
import { EVERY } from "@/lib/official/often.ts";
import { go, href } from "@/lib/route";
import { saveFile } from "@/lib/saveFile";
import { CLOUD_MISSING, DATA_MODE } from "@/lib/supabaseClient";
import { inEnglish } from "@/lib/said.ts";
import { ago } from "@/lib/when.ts";
import { look, showUpdate, useUpdate, VERSION } from "@/lib/update";

/** The board isn't shared with other devices. */
const HERE = DATA_MODE === "device" || DATA_MODE === "demo" || CLOUD_MISSING;

export default function Settings() {
  const { t } = usePrefs();
  return (
    <>
      <TopBar title={t("Ajustes", "Settings")} />
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div className="space-y-5"><Account /><Moodle /><Timetable /><Folders /><Rules /><Board /></div>
        <div className="space-y-5"><Look /><Notices /><Profile /><Data /><Sample /><About /></div>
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

/** Whose board this is, and the way out of it. */
function Account() {
  const { t } = usePrefs();
  const { pulse, handin, official } = useApp();
  const { state, email } = useAccount();
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [everything, setEverything] = useState(false);
  const [busy, setBusy] = useState(false);
  if (ALONE && !DEMO) {
    return (
      <Section icon={CircleUser} title={t("Cuenta", "Account")}>
        <Row label={t("Sin cuenta", "No account")} hint={t("Tu tablero está solo en este equipo. Si entras con una cuenta verás el de ella; este se queda guardado aquí.", "Your board is only on this device. Signing in shows that account's board; this one stays saved here.")}>
          <Button kind="outline" onClick={() => setAlone(false)}>{t("Entrar con una cuenta", "Sign in")}</Button>
        </Row>
      </Section>
    );
  }
  if (state !== "in" && state !== "ended") return null;
  const leave = async () => {
    setBusy(true);
    if (everything) (pulse.forget(), handin.forget(), await pulse.logout(), await official.leave());
    await signOut();
    go("home"); // where whoever comes in next will want to start
  };
  const others = () => signOutOthers().then(
    () => toast(t("Listo. En menos de una hora los demás equipos pedirán la contraseña.", "Done. Within an hour the other devices will ask for the password.")),
    (e) => toast({ tone: "warn", text: authText(e, t) }),
  );
  return (
    <Section icon={CircleUser} title={t("Cuenta", "Account")}>
      <Row label={<span className="[overflow-wrap:anywhere]">{email ?? t("Tu cuenta", "Your account")}</span>} hint={state === "ended" ? t("La sesión terminó: ves la última copia del tablero.", "The session ended: this is the last copy of the board.") : t("Tu tablero es el mismo donde entres con esta cuenta.", "Your board is the same wherever you sign in with this account.")}>
        <div className="flex flex-wrap gap-2">
          {state === "ended" && <Button kind="primary" onClick={() => askToSignIn()}>{t("Entrar", "Sign in")}</Button>}
          <Button kind="outline" icon={LogOut} onClick={() => setAsking(true)}>{t("Cerrar sesión", "Sign out")}</Button>
        </div>
      </Row>
      {state === "in" && (
        <Row label={t("Tus otros equipos", "Your other devices")} hint={t("Si perdiste uno, ciérrale la sesión desde aquí.", "If you lost one, sign it out from here.")}>
          <ConfirmButton kind="outline" ask={t("¿Cerrar en los demás?", "Sign out the others?")} onConfirm={others}>{t("Cerrar en los demás", "Sign out the others")}</ConfirmButton>
        </Row>
      )}
      <Sheet
        open={asking}
        onClose={() => setAsking(false)}
        center
        title={t("¿Cerrar sesión en este equipo?", "Sign out on this device?")}
        footer={<><Button kind="ghost" onClick={() => setAsking(false)}>{t("Cancelar", "Cancel")}</Button><Button kind="primary" icon={LogOut} busy={busy} onClick={leave}>{t("Cerrar sesión", "Sign out")}</Button></>}
      >
        <p>{t("El tablero deja de verse aquí y sigue en tu cuenta.", "The board is no longer shown here and stays in your account.")}</p>
        <div className="mt-4 flex items-center justify-between gap-6 rounded-ctl bg-sunken px-4 py-3">
          <p className="text-[13.5px] leading-snug"><b className="font-semibold">{t("Borrar también mis notas", "Delete my grades too")}</b><span className="block text-muted">{official.source ? t("Y desconectar Moodle y el portal. Hazlo si este equipo no es tuyo.", "And disconnect Moodle and the portal. Do it if this device isn't yours.") : t("Y desconectar Moodle. Hazlo si este equipo no es tuyo.", "And disconnect Moodle. Do it if this device isn't yours.")}</span></p>
          <Toggle on={everything} onChange={setEverything} label={t("Borrar también mis notas", "Delete my grades too")} />
        </div>
      </Sheet>
    </Section>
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

/** The timetable the university publishes, when this app can read it (lib/official). */
function Timetable() {
  const { t, lang } = usePrefs();
  const { official, now, schedule } = useApp();
  const { source, state, looks } = official;
  if (!source || !state) return null;
  const often = (m: number) => (m === 0 ? t("Solo cuando yo lo pida", "Only when I ask") : m < 60 ? t(`Cada ${m} minutos`, `Every ${m} minutes`) : m === 1440 ? t("Una vez al día", "Once a day") : t(`Cada ${m / 60} horas`, `Every ${m / 60} hours`));
  const { trouble } = looks;
  return (
    <Section icon={CalendarDays} title={source.name(t)} note={t("Lee tu horario oficial y te avisa si cambia. Solo lee: no toca tu matrícula ni tus pagos.", "Reads your official timetable and tells you if it changes. It only reads: it doesn't touch your enrollment or your payments.")}>
      {!state.on ? (
        <div className="mt-3 rounded-[18px] border border-line bg-canvas p-4">
          {state.ended && <p className="mb-3.5 flex items-start gap-2 text-[13px] leading-snug text-terracotta-ink"><CircleAlert className="mt-px h-4 w-4 shrink-0" />{trouble?.kind === "ended" && trouble.message ? t(trouble.message, inEnglish(trouble.message)) : t("El portal cerró tu sesión. Entra otra vez para seguir vigilando tu horario.", "The portal ended your session. Sign in again to keep watching your timetable.")}</p>}
          <source.Form onDone={official.connected} />
        </div>
      ) : (
        <>
          <Row
            label={trouble && trouble.kind !== "empty" ? t("La última revisión falló", "The last look failed") : t("Conectado", "Connected")}
            hint={
              <>
                {trouble && trouble.kind !== "empty" ? `${t(trouble.message, inEnglish(trouble.message))} ` : trouble ? `${t("Ahora mismo no muestra clases.", "It shows no classes right now.")} ` : ""}
                {looks.at ? `${t("Leído", "Read")} ${ago(looks.at, lang, now)}. ` : ""}
                {state.keeps ? t("Vuelve a entrar solo cuando el portal cierra la sesión.", "It signs in again by itself when the portal ends the session.") : t("Cuando el portal cierre la sesión habrá que entrar otra vez.", "When the portal ends the session you'll have to sign in again.")}
              </>
            }
          >
            <Button kind="primary" busy={official.looking} onClick={official.look}>{t("Revisar ahora", "Look now")}</Button>
          </Row>
          <Row label={t("Cada cuánto revisar", "How often to look")} hint={IS_ANDROID_APP ? t("También con la app cerrada.", "Also with the app closed.") : t("Mientras la app está abierta.", "While the app is open.")}>
            <select aria-label={t("Cada cuánto revisar", "How often to look")} value={looks.every} onChange={(e) => official.setEvery(Number(e.target.value))} className="field !w-auto cursor-pointer !py-2 text-sm">
              {EVERY.map((m) => <option key={m} value={m}>{often(m)}</option>)}
            </select>
          </Row>
          <Row label={t("Avisar si cambia", "Tell me if it changes")} hint={t("Salón, día, hora, clases nuevas o quitadas.", "Room, day, time, classes added or removed.")}>
            <Toggle on={looks.tell} onChange={official.setTell} label={t("Avisar si cambia", "Tell me if it changes")} />
          </Row>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
            {schedule.record ? <LinkButton size="sm" kind="ghost" href={href("calendar", "classes")}>{t("Ver mi horario", "See my timetable")}</LinkButton> : <span />}
            <ConfirmButton size="sm" kind="ghost" ask={t("¿Desconectar?", "Disconnect?")} onConfirm={() => void official.leave()}>{t("Desconectar el portal", "Disconnect the portal")}</ConfirmButton>
          </div>
        </>
      )}
    </Section>
  );
}

/** The folder of each assignment, on the computer. */
function Folders() {
  const { t } = usePrefs();
  const { folders, current, pulse, view } = useApp();
  const show = useShow();
  const { on, look, options, wrong } = folders;
  if (!on || !look) return null;
  const mine = current.filter((c) => !c.gone);
  const some = mine.filter((c) => !options.off.includes(c.id)).length;
  // The ones that wait for the student, with the way to them.
  const title = (cmid: number) => pulse.data.assignments[cmid]?.title;
  const waiting = look.folders.flatMap((f) => {
    const why = wrong[f.cmid] ? troubleText(wrong[f.cmid], t) : f.choices.length ? t("Hay que decir cuál es su carpeta.", "You have to say which folder is its own.") : !f.here ? t("Su carpeta ya no está.", "Its folder isn't there any more.") : f.files.map((x) => (x.next == null && !x.gone ? fileTrouble(x, t) : null)).find(Boolean);
    return why && title(f.cmid) ? [{ cmid: f.cmid, why }] : [];
  });
  return (
    <Section icon={FolderTree} title={t("Carpetas de tareas", "Assignment folders")} note={t("Cada tarea de Moodle con su carpeta en esta computadora: instrucciones, archivos y sus PDF.", "Each Moodle assignment with its folder on this computer: instructions, files and their PDFs.")}>
      {!look.root ? (
        <Row label={t("Este cuatrimestre no tiene carpeta", "This term has no folder")} hint={mine.length ? t("Eliges dónde una sola vez. El resto se hace solo.", "You choose where, once. The rest is done for you.") : t("Podrás elegirla cuando haya materias.", "You can choose it once there are courses.")}>
          <Button kind="primary" disabled={!mine.length} onClick={() => folders.choose()}>{t("Elegir carpeta", "Choose a folder")}</Button>
        </Row>
      ) : (
        <>
          <Row label={<span className="[overflow-wrap:anywhere]">{look.root}</span>} hint={<span aria-live="polite">{foldersText(folders, t)}</span>}>
            {look.ready ? <Button kind="outline" icon={FolderOpen} onClick={() => show(null)}>{t("Abrir", "Open")}</Button> : <Button kind="outline" onClick={() => folders.choose()}>{t("Elegir otra", "Choose another")}</Button>}
          </Row>
          {waiting.length > 0 && (
            <ul className="mb-3.5 space-y-1 rounded-ctl bg-peach px-3.5 py-2.5 text-[13px] leading-snug text-peach-ink">
              {waiting.slice(0, 5).map(({ cmid, why }) => <li key={cmid}><button type="button" onClick={() => view(cmid)} className="text-left underline-offset-4 hover:underline"><b className="font-semibold">{title(cmid)}.</b> {why}</button></li>)}
              {waiting.length > 5 && <li>{t(`y ${waiting.length - 5} más`, `and ${waiting.length - 5} more`)}</li>}
            </ul>
          )}
          <Row label={t("Qué se prepara", "What is prepared")} hint={`${t(`${some} de ${mine.length} materias`, `${some} of ${mine.length} subjects`)}, ${options.all ? t("todas sus tareas", "all their assignments") : t("solo las tareas que faltan", "only the assignments left")}`}>
            <Button kind="outline" disabled={!look.ready} onClick={folders.review}>{t("Cambiar", "Change")}</Button>
          </Row>
          <Row label={t("Preparación automática", "Automatic preparation")} hint={options.paused ? t("Está en pausa: lo que hay se queda como está.", "It's paused: what is there stays as it is.") : t("Lo que Moodle publique llega a su carpeta sin hacer nada.", "What Moodle publishes reaches its folder without you doing anything.")}>
            <Toggle on={!options.paused} onChange={(v) => void folders.change({ paused: !v })} label={t("Preparación automática", "Automatic preparation")} />
          </Row>
          {look.ready && !look.converter && <div className="pt-2"><Converter version={null} install={look.install} /></div>}
        </>
      )}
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

/** Which version this is, and whether there is a later one. */
function About() {
  const { t } = usePrefs();
  const { newer, step } = useUpdate();
  const toast = useToast();
  const ask = () => look(true).then(
    (some) => (some ? showUpdate() : toast(t(`Ya tienes la última versión, la ${VERSION}.`, `You already have the last version, ${VERSION}.`))),
    (e: Error) => toast({ tone: "warn", text: t(e.message, inEnglish(e.message)) }),
  );
  return (
    <Section icon={CircleFadingArrowUp} title={t("Esta app", "This app")}>
      <Row label={`Ace Taskboard ${VERSION}`} hint={!IS_APP ? t("La página siempre abre la última versión.", "The website always opens the last version.") : newer ? t(`Ya salió la ${newer.version}.`, `${newer.version} is out.`) : t("Busca versiones nuevas cada vez que se abre.", "It looks for new versions every time it opens.")}>
        {IS_APP && (newer ? <Button kind="primary" onClick={showUpdate}>{t("Ver la versión nueva", "See the new version")}</Button> : <Button kind="outline" busy={step === "looking"} onClick={ask}>{t("Buscar ahora", "Look now")}</Button>)}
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
    <Section icon={BellRing} title={t("Avisos", "Notifications")} note={t("Notas nuevas, tareas que llegan solas o que cambian, lo que vence pronto y tus clases (2 h, 1 h 30, 10 y 5 minutos antes).", "New grades, tasks that arrive on their own or change, what is due soon and your classes (2 h, 1 h 30, 10 and 5 minutes before).")}>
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

/** What an enrollment PDF once said about the student. The app doesn't read those any more, but what it knew stays. */
function Profile() {
  const { t } = usePrefs();
  const { schedule } = useApp();
  const { profile } = schedule;
  if (!profile || !FIELDS.some(([field]) => profile[field])) return null;
  return (
    <Section icon={GraduationCap} title={t("Perfil de estudiante", "Student profile")} note={HERE ? t("Se guarda con el horario, en este equipo.", "It's saved with the schedule, on this device.") : t("Se guarda con el horario, en tu cuenta.", "It's saved with the schedule, in your account.")}>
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
    <Section icon={ListX} title={t("Limpiar el tablero", "Clear the board")} note={HERE ? undefined : t("Se borran aquí y en tus otros dispositivos.", "They are deleted here and on your other devices.")}>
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
        <p>{HERE ? t("El tablero queda vacío, y no se puede deshacer.", "The board is emptied, and it can't be undone.") : t("El tablero queda vacío en todos tus dispositivos, y no se puede deshacer.", "The board is emptied on all your devices, and it can't be undone.")} {again}</p>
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
      <Row label={t("Respaldo", "Backup")} hint={HERE ? t("Un archivo con tu tablero, notas, planes, simulaciones y series. Sirve para pasarlos a otro dispositivo.", "A file with your board, grades, plans, what-ifs and series. Use it to move them to another device.") : t("Un archivo con tus notas, planes, simulaciones y series. Sirve para pasarlas a otro dispositivo.", "A file with your grades, plans, what-ifs and series. Use it to move them to another device.")}>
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
