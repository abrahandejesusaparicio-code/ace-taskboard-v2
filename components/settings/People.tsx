"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, DoorOpen, UserRoundCheck, UserRoundX } from "lucide-react";
import { Avatar } from "@/components/app/You";
import { Button, Card, ConfirmButton, Empty } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { sortPeople, type Person } from "@/lib/account/people.ts";
import { askPlace } from "@/lib/account/place";
import { usePrefs } from "@/lib/prefs";
import { supabase } from "@/lib/supabaseClient";
import { ago } from "@/lib/when.ts";

/** For the board's owner: who asks to come in. Only who they are; their boards are theirs. */
export default function People() {
  const { t, lang } = usePrefs();
  const toast = useToast();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [wrong, setWrong] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const read = useCallback(async () => {
    const { data, error } = await supabase.rpc("people");
    setWrong(!!error);
    if (!error) setPeople((data as Person[]) ?? []);
    void askPlace();
  }, []);
  useEffect(() => {
    void read();
    const seen = () => document.visibilityState === "visible" && void read();
    const timer = setInterval(seen, 30_000);
    document.addEventListener("visibilitychange", seen);
    return () => (clearInterval(timer), document.removeEventListener("visibilitychange", seen));
  }, [read]);

  const act = async (p: Person, what: "in" | "blocked" | "erase") => {
    setBusy(p.id);
    const { error } = await (what === "erase" ? supabase.rpc("erase_person", { who: p.id }) : supabase.rpc("decide", { who: p.id, said: what }));
    if (error) toast({ tone: "warn", text: `${t("No se pudo", "It didn't work")}: ${error.message}` });
    await read();
    setBusy(null);
  };
  const row = (p: Person) => (
    <li key={p.id} className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5 border-t border-line py-3.5 first:border-t-0">
      <Avatar name={p.name || p.email} size={42} />
      <div className="min-w-0 flex-1 basis-44">
        <p className="truncate text-[15px] font-semibold leading-snug">{p.name || p.email}</p>
        <p className="text-[13px] leading-snug text-muted [overflow-wrap:anywhere]">{p.name && <>{p.email} · </>}{ago(Date.parse(p.asked_at), lang)}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {p.status !== "in" && <Button size="sm" kind={p.status === "waiting" ? "primary" : "outline"} icon={Check} busy={busy === p.id} onClick={() => act(p, "in")}>{p.status === "waiting" ? t("Aprobar", "Approve") : t("Dejar entrar", "Let in")}</Button>}
        {p.status !== "blocked" && <Button size="sm" kind="outline" disabled={busy === p.id} onClick={() => act(p, "blocked")}>{t("Bloquear", "Block")}</Button>}
        {p.status === "blocked" && <ConfirmButton size="sm" kind="ghost" ask={t("¿Borrar todo lo suyo?", "Delete everything of theirs?")} onConfirm={() => act(p, "erase")}>{t("Borrar cuenta", "Delete account")}</ConfirmButton>}
      </div>
    </li>
  );
  if (!people) return <Card>{wrong ? <Empty icon={UserRoundX} title={t("No se pudo leer la lista", "The list couldn't be read")}><Button kind="outline" onClick={() => void read()}>{t("Probar otra vez", "Try again")}</Button></Empty> : <p className="text-sm text-muted">{t("Leyendo la lista…", "Reading the list…")}</p>}</Card>;
  const { waiting, inside, blocked } = sortPeople(people);
  const group = (icon: typeof Check, title: string, list: Person[]) => {
    const I = icon;
    return list.length > 0 && <Card><h2 className="mb-1 flex items-center gap-2.5 text-base"><I className="h-[18px] w-[18px] text-soft" strokeWidth={1.9} />{title} <span className="text-sm font-medium text-muted">{list.length}</span></h2><ul>{list.map(row)}</ul></Card>;
  };
  return (
    <>
      {!waiting.length && <Card><Empty icon={DoorOpen} title={t("Nadie está esperando", "Nobody is waiting")}>{t("Cuando alguien entre por primera vez, aparece aquí para que lo apruebes.", "When someone signs in for the first time, they show up here for you to approve.")}</Empty></Card>}
      {group(DoorOpen, t("Esperan tu aprobación", "Waiting for you"), waiting)}
      {group(UserRoundCheck, t("Dentro", "Inside"), inside)}
      {group(UserRoundX, t("Bloqueados", "Blocked"), blocked)}
      <p className="px-2 text-[13px] leading-snug text-muted">{t("Cada quien ve solo su tablero. Aquí ves quiénes son, no lo que tienen.", "Everyone only sees their own board. Here you see who they are, not what they have.")}</p>
    </>
  );
}
