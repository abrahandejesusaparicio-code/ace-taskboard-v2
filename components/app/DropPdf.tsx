"use client";

import { useRef, useState } from "react";
import { FileUp, Loader2 } from "lucide-react";
import { Button, cx } from "@/components/ui";
import { useT } from "@/lib/prefs";

/** Drop a PDF or pick one. Reading it is up to the caller. */
export function DropPdf({ title, note, busy, error, onFile }: { title: string; note: string; busy: boolean; error: string | null; onFile: (f: File) => void }) {
  const { t } = useT();
  const [over, setOver] = useState(false);
  const [wrong, setWrong] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const take = (f?: File | null) => {
    if (!f) return;
    const ok = f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf");
    setWrong(!ok);
    if (ok) onFile(f);
  };
  return (
    <div>
      <div
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => (e.preventDefault(), setOver(false), busy || take(e.dataTransfer.files?.[0]))}
        className={cx("flex flex-col items-center gap-3 rounded-[18px] border-2 border-dashed px-5 py-7 text-center transition-colors", over ? "border-ink bg-sunken" : "border-line bg-canvas")}
      >
        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-sunken text-soft">{busy ? <Loader2 className="h-6 w-6 animate-spin" /> : <FileUp className="h-6 w-6" strokeWidth={1.8} />}</span>
        <div>
          <p className="font-semibold">{busy ? t("Leyendo el PDF…", "Reading the PDF…") : title}</p>
          <p className="mx-auto mt-1 max-w-sm text-[13px] leading-snug text-muted">{note}</p>
        </div>
        <Button kind="primary" disabled={busy} onClick={() => input.current?.click()}>{t("Elegir PDF", "Choose a PDF")}</Button>
        <input ref={input} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => (take(e.target.files?.[0]), (e.target.value = ""))} />
      </div>
      {(error || wrong) && <p role="alert" className="mt-3 rounded-ctl bg-terracotta px-4 py-2.5 text-[13px] text-terracotta-ink">{wrong ? t("Ese archivo no es un PDF.", "That file isn't a PDF.") : error}</p>}
    </div>
  );
}
