"use client";

import { useState } from "react";
import { MessageSquareHeart, Send } from "lucide-react";
import { useApp } from "@/components/app/state";
import { Button, Card, cx, Dot, Empty } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { usePrefs } from "@/lib/prefs";
import { RATINGS, type Survey } from "@/lib/surveys/feedback.ts";

/**
 * Moodle's "Envíanos tu opinión" surveys. Answers go to the university and can't be taken
 * back, so nothing is ever chosen or sent on its own.
 */
export default function Surveys() {
  const { t } = usePrefs();
  const { pulse } = useApp();
  const { surveys, sync } = pulse.data;
  const toast = useToast();
  const [all, setAll] = useState<number | null>(null);
  const [sending, setSending] = useState<number | null>(null);

  if (!surveys.length) {
    return (
      <Card className="!p-0">
        <Empty icon={MessageSquareHeart} title={pulse.access === "none" ? t("Las encuestas se responden en la app", "Surveys are answered in the app") : sync.surveys.at ? t("Ninguna encuesta pendiente", "No pending surveys") : t("Aún no se han buscado encuestas", "Surveys haven't been checked yet")}>
          {pulse.access === "none" ? t("La página web no se conecta a tu Moodle.", "The website doesn't connect to your Moodle.") : t("Cada sincronización busca las encuestas “Envíanos tu opinión” de tus cursos.", "Every sync looks for the “Envíanos tu opinión” surveys in your courses.")}
        </Empty>
      </Card>
    );
  }
  const sendAll = async () => {
    const list = [...surveys];
    let sent = 0;
    try {
      for (const s of list) {
        setSending(sent + 1);
        await pulse.answerSurvey(s, all!);
        sent++;
      }
      toast(t(`${sent} encuestas enviadas`, `${sent} surveys sent`));
    } catch (e) {
      toast({ tone: "warn", text: `${t(`Se enviaron ${sent} de ${list.length}`, `${sent} of ${list.length} were sent`)}: ${(e as Error).message}` });
    } finally {
      setSending(null);
      setAll(null);
    }
  };
  return (
    <div className="max-w-3xl space-y-4">
      <p className="px-1 text-sm text-muted">{t("Tu respuesta se usa en todas las preguntas de la encuesta. Se envía a la universidad y no se puede cambiar después.", "Your answer is used for every question in the survey. It is sent to the university and can't be changed later.")}</p>
      {surveys.length > 1 && (
        <Card className="!bg-lavender/60">
          <h2 className="text-base">{t(`Responder las ${surveys.length} igual`, `Answer all ${surveys.length} the same way`)}</h2>
          <Choices name="all" value={all} onChange={setAll} disabled={sending != null} />
          <Button kind="primary" icon={Send} className="mt-4" busy={sending != null} disabled={all == null} onClick={sendAll}>{sending != null ? t(`Enviando ${sending} de ${surveys.length}`, `Sending ${sending} of ${surveys.length}`) : t(`Enviar las ${surveys.length}`, `Send all ${surveys.length}`)}</Button>
        </Card>
      )}
      {surveys.map((s) => <One key={s.id} survey={s} locked={sending != null} />)}
    </div>
  );
}

function One({ survey: s, locked }: { survey: Survey; locked: boolean }) {
  const { t } = usePrefs();
  const { pulse, course } = useApp();
  const toast = useToast();
  const [value, setValue] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const c = course(s.courseId);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await pulse.answerSurvey(s, value!);
      toast(t(`Encuesta de ${c?.name ?? s.courseName} enviada`, `Survey for ${c?.name ?? s.courseName} sent`));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Card>
      <p className="flex items-center gap-2 text-[13px] text-muted"><Dot color={c?.color ?? "rgb(var(--muted))"} />{c?.name ?? s.courseName}</p>
      <h2 className="mt-1 text-base">{s.name}</h2>
      <Choices name={String(s.id)} value={value} onChange={setValue} disabled={busy || locked} />
      {error && <p role="alert" className="mt-3 rounded-ctl bg-terracotta px-4 py-2.5 text-[13px] text-terracotta-ink">{t("No se envió", "It wasn't sent")}: {error}</p>}
      <Button kind="primary" icon={Send} className="mt-4" busy={busy} disabled={value == null || locked} onClick={send}>{t("Enviar", "Send")}</Button>
    </Card>
  );
}

function Choices({ name, value, onChange, disabled }: { name: string; value: number | null; onChange: (v: number) => void; disabled: boolean }) {
  const { t, lang } = usePrefs();
  return (
    <fieldset disabled={disabled} className="mt-3 flex flex-wrap gap-2">
      <legend className="sr-only">{t("Tu opinión", "Your opinion")}</legend>
      {RATINGS.map((r) => (
        <label key={r.value} className={cx("cursor-pointer rounded-full border px-4 py-2 text-[13.5px] font-semibold transition has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2", value === r.value ? "border-ink bg-ink text-canvas" : "border-line bg-surface text-soft hover:border-muted/60")}>
          <input type="radio" name={`survey-${name}`} value={r.value} checked={value === r.value} onChange={() => onChange(r.value)} className="sr-only" />
          {r[lang]}
        </label>
      ))}
    </fieldset>
  );
}
