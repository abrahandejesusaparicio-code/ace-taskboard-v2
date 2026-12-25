"use client";

import { useId, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";
import { cx, IconButton } from "@/components/ui";
import { useT } from "@/lib/prefs";
import s from "./Login.module.css";

/** A password, which can be looked at. `aside` goes next to its name. */
export function Secret({ label, aside, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "id"> & { label: string; aside?: ReactNode }) {
  const { t } = useT();
  const id = useId();
  const [seen, setSeen] = useState(false);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className={s.label}>{label}</label>
        {aside}
      </div>
      <div className="relative">
        <input {...rest} id={id} className={cx("field !pr-12", s.input)} type={seen ? "text" : "password"} name="password" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder=" " />
        <IconButton icon={seen ? EyeOff : Eye} label={seen ? t("Ocultar la contraseña", "Hide the password") : t("Ver la contraseña", "Show the password")} aria-pressed={seen} onClick={() => setSeen(!seen)} className="absolute right-1.5 top-1.5" />
      </div>
    </div>
  );
}
