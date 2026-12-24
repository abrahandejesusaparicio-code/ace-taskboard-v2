"use client";

import { useRef, useState } from "react";
import { FileUp, Loader2 } from "lucide-react";
import { Button, cx } from "@/components/ui";
import { useDrop, whole, type AnyFile } from "@/lib/dropped";
import { useT } from "@/lib/prefs";
import { inEnglish } from "@/lib/said.ts";

/** What the server takes (app/api/extract/route.ts). */
const MOST = 12 * 1024 * 1024;

/** Drop a PDF or pick one. Reading it is up to the caller. */
export function DropPdf({ title, note, busy, error, onFile }: { title: string; note: string; busy: boolean; error: string | null; onFile: (f: File) => void }) {
  const { t } = useT();
  const [wrong, setWrong] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const take = async (f?: AnyFile) => {
    if (!f) return;
    const isPdf = f.name.toLowerCase().endsWith(".pdf") || ("type" in f && f.type === "application/pdf");
    const no = !isPdf ? t("Ese archivo no es un PDF.", "That file isn't a PDF.") : f.size > MOST ? t("Ese PDF pesa más de 12 MB.", "That PDF is over 12 MB.") : null;
    setWrong(no);
    if (no) return;
    try {
      onFile(await whole(f));
    } catch (e) {
      const said = e instanceof Error ? e.message : String(e);
      setWrong(t(said, inEnglish(said)));
    }
  };
  const over = useDrop((files) => void take(files[0]), !busy);
  return (
    <div>
      <div className={cx("flex flex-col items-center gap-3 rounded-[18px] border-2 border-dashed px-5 py-7 text-center transition-colors", over ? "border-ink bg-sunken" : "border-line bg-canvas")}>
        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-sunken text-soft">{busy ? <Loader2 className="h-6 w-6 animate-spin" /> : <FileUp className="h-6 w-6" strokeWidth={1.8} />}</span>
        <div>
          <p className="font-semibold">{busy ? t("Leyendo el PDF…", "Reading the PDF…") : title}</p>
          <p className="mx-auto mt-1 max-w-sm text-[13px] leading-snug text-muted">{note}</p>
        </div>
        <Button kind="primary" disabled={busy} onClick={() => input.current?.click()}>{t("Elegir PDF", "Choose a PDF")}</Button>
        <input ref={input} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => (void take(e.target.files?.[0]), (e.target.value = ""))} />
      </div>
      {(error || wrong) && <p role="alert" className="mt-3 rounded-ctl bg-terracotta px-4 py-2.5 text-[13px] text-terracotta-ink">{wrong ?? error}</p>}
    </div>
  );
}
