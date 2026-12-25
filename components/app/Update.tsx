"use client";

import { useEffect, useState } from "react";
import { CircleFadingArrowUp, Download } from "lucide-react";
import { Button, cx, Sheet } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { disk } from "@/lib/disk.ts";
import { sizeText } from "@/lib/moodle/files.ts";
import { IS_ANDROID_APP, IS_APP } from "@/lib/native";
import { usePrefs } from "@/lib/prefs";
import { inEnglish } from "@/lib/said.ts";
import { allow, close, confirm, install, notNow, showUpdate, useUpdate, VERSION, watchVersions, type Newer } from "@/lib/update";

const newsOf = (newer: Newer, lang: string) => newer.news[lang] ?? newer.news.es ?? [];

/** Offered at the top of the home screen. When it turns up there later, what is below moves down slowly, so that nobody presses something else. */
export function UpdateNotice() {
  const { t, lang } = usePrefs();
  const { newer, later, held } = useUpdate();
  const [turnsUp] = useState(!newer);
  if (!newer || later) return null;
  return (
    <div className={cx("grid grid-rows-[1fr]", turnsUp && "animate-unfold")}>
      <div className="min-h-0 overflow-hidden">
        <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-card bg-sage px-5 py-3.5 text-sage-ink">
          <CircleFadingArrowUp className="h-5 w-5 shrink-0" />
          <p className="min-w-0 flex-1 basis-60 text-sm leading-snug"><b className="font-semibold">{t(`Hay una versión nueva, la ${newer.version}.`, `There is a new version, ${newer.version}.`)}</b> {newsOf(newer, lang)[0]}</p>
          <div className="flex gap-1.5">
            <Button size="sm" kind="ghost" className="!text-current hover:!bg-black/5" onClick={showUpdate}>{t("Qué trae", "What's new")}</Button>
            <Button size="sm" kind="primary" onClick={held ? showUpdate : install}>{t("Actualizar", "Update")}</Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** What it brings and how it is going. It covers the app because at the end the app starts again. */
export function Updates() {
  const { t, lang } = usePrefs();
  const { newer, step, came, wrong, open, held } = useUpdate();
  useEffect(watchVersions, []);
  if (!newer) return null;
  const coming = step === "getting" || step === "restarting";
  const part = newer.bytes ? Math.min(1, came / newer.bytes) : 0;
  return (
    <Sheet
      open={open}
      onClose={close}
      center
      title={`Ace Taskboard ${newer.version}`}
      subtitle={t(`Ahora tienes la ${VERSION}.`, `You have ${VERSION} now.`)}
      footer={
        step === "getting" ? <Button kind="ghost" onClick={close}>{t("Cancelar", "Cancel")}</Button>
        : step === "restarting" ? null
        : <>
            <Button kind="ghost" onClick={() => (close(), notNow())}>{t("Ahora no", "Not now")}</Button>
            {step === "allow" ? <Button kind="primary" onClick={allow}>{t("Abrir el permiso", "Open the permission")}</Button>
            : step === "confirm" ? <Button kind="primary" onClick={confirm}>{t("Instalar", "Install")}</Button>
            : <Button kind="primary" icon={Download} disabled={held} onClick={install}>{wrong ? t("Intentar otra vez", "Try again") : t("Actualizar", "Update")}</Button>}
          </>
      }
    >
      {coming ? (
        <div role="status">
          <p className="text-[15px] font-semibold">
            {step === "restarting" ? t("Lista. La app se abre otra vez…", "Done. The app is opening again…") : part < 1 ? t("Bajando la versión nueva…", "Downloading the new version…") : t("Dejándola lista…", "Getting it ready…")}
          </p>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-sunken"><div className="h-full rounded-full bg-earned transition-[width] duration-200" style={{ width: `${(step === "restarting" ? 1 : part) * 100}%` }} /></div>
          <p className="mt-2 text-[13px] tabular-nums text-muted">{t(`${sizeText(came)} de ${sizeText(newer.bytes)}`, `${sizeText(came)} of ${sizeText(newer.bytes)}`)}</p>
        </div>
      ) : step === "allow" ? (
        <p>{t("Ya está aquí. La primera vez, Android quiere tu permiso para que esta app instale sus versiones nuevas: actívalo en la pantalla que se abre y vuelve.", "It's here. The first time, Android wants your permission for this app to install its new versions: turn it on in the screen that opens and come back.")}</p>
      ) : step === "confirm" ? (
        <p>{t("Android te pide confirmar la instalación. Si cerraste ese aviso, puedes volver a abrirlo.", "Android asks you to confirm the installation. If you closed that prompt, you can open it again.")}</p>
      ) : (
        <>
          {wrong && <p role="alert" className="mb-4 rounded-ctl bg-terracotta px-3.5 py-2.5 text-sm text-terracotta-ink">{t(wrong, inEnglish(wrong))}</p>}
          <ul className="space-y-2.5">
            {newsOf(newer, lang).map((x) => <li key={x} className="flex gap-3 text-[15px] leading-snug"><span aria-hidden className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-earned" />{x}</li>)}
          </ul>
          <p className="mt-4 text-[13px] text-muted">
            {held ? t("Hay algo subiendo a Moodle. En cuanto termine, podrás actualizar.", "Something is going up to Moodle. You can update as soon as it ends.")
            : IS_ANDROID_APP ? t(`La descarga pesa ${sizeText(newer.bytes)}. Al final, Android te pide confirmar.`, `The download is ${sizeText(newer.bytes)}. At the end, Android asks you to confirm.`)
            : t(`La descarga pesa ${sizeText(newer.bytes)}. Al final, la app se abre otra vez sola.`, `The download is ${sizeText(newer.bytes)}. At the end, the app opens again by itself.`)}
          </p>
        </>
      )}
    </Sheet>
  );
}

const LAST = "pulse.v1.version";

/** The first time that a new version opens, it says so. */
export function JustUpdated() {
  const { t } = usePrefs();
  const toast = useToast();
  useEffect(() => {
    const was = disk.getItem(LAST);
    if (!IS_APP || !VERSION || was === VERSION) return;
    try {
      disk.setItem(LAST, VERSION);
    } catch {
      return; // no room: better quiet than saying it every time
    }
    if (was) toast(t(`Ace Taskboard se actualizó a la ${VERSION}.`, `Ace Taskboard was updated to ${VERSION}.`));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
