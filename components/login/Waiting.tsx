"use client";

import { useState } from "react";
import { DoorClosed, HardDrive, LogOut, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui";
import { signOut, useAccount } from "@/lib/account/account";
import { askPlace } from "@/lib/account/place";
import { useT } from "@/lib/prefs";
import s from "./Login.module.css";

/** They have an account, and the board's owner hasn't let them in, or has closed the door. It opens by itself. */
export default function Waiting({ blocked, onAlone }: { blocked: boolean; onAlone: () => void }) {
  const { t } = useT();
  const { email } = useAccount();
  const [busy, setBusy] = useState(false);
  const look = async () => {
    setBusy(true);
    await askPlace().catch(() => null);
    setTimeout(() => setBusy(false), 500);
  };
  return (
    <div className={s.form}>
      <div>
        <h1 className="text-[23px] leading-tight">{blocked ? t("Esta cuenta no puede entrar", "This account can't come in") : t("Ya casi estás dentro", "You're almost in")}</h1>
        <p className="mt-1.5 text-sm text-muted">{blocked ? t("Quien lleva Ace Taskboard cerró el acceso de esta cuenta. Si crees que es un error, escríbele.", "Whoever runs Ace Taskboard closed this account's access. If you think it's a mistake, write to them.") : t("Quien lleva Ace Taskboard aprueba cada cuenta nueva. Cuando apruebe la tuya, esta página se abre sola.", "Whoever runs Ace Taskboard approves each new account. When yours is approved, this page opens on its own.")}</p>
      </div>
      <div className={s.letter}><DoorClosed className="h-7 w-7" strokeWidth={1.6} /></div>
      {email && <p className={s.foot}>{t("Entraste como", "You signed in as")} <b className="font-semibold text-ink [overflow-wrap:anywhere]">{email}</b></p>}
      {!blocked && <Button kind="primary" icon={RefreshCw} busy={busy} onClick={look} className={s.go}>{t("Mirar ahora", "Check now")}</Button>}
      <div className={s.waits}>
        <button type="button" className="tap" onClick={onAlone}><HardDrive className="h-[18px] w-[18px]" strokeWidth={1.8} /><span><b>{blocked ? t("Usar sin cuenta", "Use without an account") : t("Usar sin cuenta mientras tanto", "Use without an account meanwhile")}</b>{t("Todo queda en este equipo", "Everything stays on this device")}</span></button>
        <button type="button" className="tap" onClick={() => void signOut()}><LogOut className="h-[18px] w-[18px]" strokeWidth={1.8} /><span><b>{t("Usar otra cuenta", "Use another account")}</b>{t("Cierra esta sesión", "Signs this one out")}</span></button>
      </div>
    </div>
  );
}
