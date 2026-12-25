"use client";

import { DoorClosed, HardDrive, LogOut } from "lucide-react";
import { signOut, useAccount } from "@/lib/account/account";
import { useT } from "@/lib/prefs";
import s from "./Login.module.css";

/** They have an account, and the board's owner closed the door to it. */
export default function Blocked({ onAlone }: { onAlone: () => void }) {
  const { t } = useT();
  const { email } = useAccount();
  return (
    <div className={s.form}>
      <div>
        <h1 className="text-[23px] leading-tight">{t("Esta cuenta no puede entrar", "This account can't come in")}</h1>
        <p className="mt-1.5 text-sm text-muted">{t("Quien lleva Ace Taskboard cerró el acceso de esta cuenta. Si crees que es un error, escríbele.", "Whoever runs Ace Taskboard closed this account's access. If you think it's a mistake, write to them.")}</p>
      </div>
      <div className={s.letter}><DoorClosed className="h-7 w-7" strokeWidth={1.6} /></div>
      {email && <p className={s.foot}>{t("Entraste como", "You signed in as")} <b className="font-semibold text-ink [overflow-wrap:anywhere]">{email}</b></p>}
      <div className={s.others}>
        <button type="button" className="tap" onClick={onAlone}><HardDrive className="h-[18px] w-[18px]" strokeWidth={1.8} /><span><b>{t("Usar sin cuenta", "Use without an account")}</b>{t("Todo queda en este equipo", "Everything stays on this device")}</span></button>
        <button type="button" className="tap" onClick={() => void signOut()}><LogOut className="h-[18px] w-[18px]" strokeWidth={1.8} /><span><b>{t("Usar otra cuenta", "Use another account")}</b>{t("Cierra esta sesión", "Signs this one out")}</span></button>
      </div>
    </div>
  );
}
