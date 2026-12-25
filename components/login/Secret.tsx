"use client";

import { useId, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";
import { cx, IconButton } from "@/components/ui";
import { useT } from "@/lib/prefs";
import s from "./Login.module.css";

/** A password, which can be looked at. `aside` is seen next to its name, but the keyboard gets to the password first. */
export function Secret({ label, aside, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "id"> & { label: string; aside?: ReactNode }) {
  const { t } = useT();
  const id = useId();
  const [seen, setSeen] = useState(false);
  return (
    <div className="grid grid-cols-[1fr_auto] items-baseline gap-x-3">
      <label htmlFor={id} className={s.label}>{label}</label>
      <div className="relative col-span-2 row-start-2">
        <input {...rest} id={id} className={cx("field !pr-12", s.input)} type={seen ? "text" : "password"} name="password" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder=" " />
        <IconButton icon={seen ? EyeOff : Eye} label={seen ? t("Ocultar la contraseña", "Hide the password") : t("Ver la contraseña", "Show the password")} aria-pressed={seen} onClick={() => setSeen(!seen)} className="absolute right-1.5 top-1.5" />
      </div>
      {aside && <div className="col-start-2 row-start-1">{aside}</div>}
    </div>
  );
}
