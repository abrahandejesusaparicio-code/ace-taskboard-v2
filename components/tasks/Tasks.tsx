"use client";

import { useState } from "react";
import { FileUp, Plus } from "lucide-react";
import { TopBar } from "@/components/app/Shell";
import { useApp } from "@/components/app/state";
import { Button, Segmented } from "@/components/ui";
import { READS_PDF } from "@/lib/api";
import { useT } from "@/lib/prefs";
import { go } from "@/lib/route";
import Board from "./Board";
import PdfImport from "./PdfImport";
import Progress from "./Progress";
import Surveys from "./Surveys";

type Tab = "board" | "progress" | "surveys";

export default function Tasks({ tab }: { tab: string | null }) {
  const { t } = useT();
  const { tasks, pulse, create } = useApp();
  const [importing, setImporting] = useState(false);
  const on: Tab = tab === "progress" || tab === "surveys" ? tab : "board";
  const done = tasks.tasks.filter((x) => x.completed).length;
  const open = tasks.tasks.length - done;
  const surveys = pulse.data.surveys.length;
  return (
    <>
      <TopBar title={t("Tareas", "Tasks")} sub={t(`${open} ${open === 1 ? "pendiente" : "pendientes"}, ${done} ${done === 1 ? "hecha" : "hechas"}`, `${open} open, ${done} done`)} />
      <div className="mb-4 flex items-center justify-between gap-3 sm:mb-5">
        <Segmented<Tab>
          className="min-w-0 max-[380px]:[&>*]:px-2.5"
          label={t("Sección", "Section")}
          value={on}
          onChange={(v) => go("tasks", v === "board" ? null : v)}
          options={[
            { value: "board", label: t("Tablero", "Board") },
            { value: "progress", label: t("Avance", "Progress") },
            { value: "surveys", label: <>{t("Encuestas", "Surveys")}{surveys > 0 && <span className="font-medium"> {surveys}</span>}</> },
          ]}
        />
        {on === "board" && (
          <div className="flex shrink-0 gap-2">
            {READS_PDF && <Button kind="outline" icon={FileUp} onClick={() => setImporting(true)} aria-label={t("Importar PDF", "Import PDF")} className="max-sm:w-10 max-sm:!px-0"><span className="max-sm:hidden">{t("Importar PDF", "Import PDF")}</span></Button>}
            <Button kind="primary" icon={Plus} onClick={() => create()} aria-label={t("Nueva tarea", "New task")} className="max-sm:w-10 max-sm:!px-0"><span className="max-sm:hidden">{t("Nueva tarea", "New task")}</span></Button>
          </div>
        )}
      </div>
      {on === "board" ? <Board /> : on === "progress" ? <Progress /> : <Surveys />}
      <PdfImport open={importing} onClose={() => setImporting(false)} />
    </>
  );
}
