"use client";

import { Component, useEffect, type ReactNode } from "react";
import { CloudAlert, RotateCcw } from "lucide-react";
import { Button, Card, Empty } from "@/components/ui";
import { useT } from "@/lib/prefs";

type Failure = "download" | "error" | null;

/** A screen that fails doesn't take the others with it. Moving to another one starts over. */
export class Boundary extends Component<{ children: ReactNode }, { failed: Failure }> {
  state = { failed: null as Failure };
  static getDerivedStateFromError(e: unknown): { failed: Failure } {
    return { failed: (e as Error | null)?.name === "ChunkLoadError" ? "download" : "error" };
  }
  retry = () => this.setState({ failed: null });
  render() {
    const { failed } = this.state;
    if (!failed) return this.props.children;
    return failed === "download" ? <Missing onRetry={this.retry} /> : <Broken onRetry={this.retry} />;
  }
}

/** Only on the website: the installed apps carry every screen inside. */
function Missing({ onRetry }: { onRetry: () => void }) {
  const { t } = useT();
  useEffect(() => {
    window.addEventListener("online", onRetry);
    return () => window.removeEventListener("online", onRetry);
  }, [onRetry]);
  return (
    <Failed title={t("Esta pantalla no se pudo descargar", "This screen couldn't be downloaded")} onRetry={onRetry}>
      {t("Se cortó la conexión o hay una versión nueva. Si al intentar de nuevo sigue igual, recarga la página.", "The connection dropped or there is a new version. If trying again doesn't help, reload the page.")}
    </Failed>
  );
}

function Broken({ onRetry }: { onRetry: () => void }) {
  const { t } = useT();
  return (
    <Failed title={t("Esta pantalla falló", "This screen failed")} onRetry={onRetry}>
      {t("Tus datos siguen guardados. Las demás pantallas funcionan.", "Your data is still saved. The other screens work.")}
    </Failed>
  );
}

function Failed({ title, onRetry, children }: { title: string; onRetry: () => void; children: ReactNode }) {
  const { t } = useT();
  return (
    <Card className="!p-0">
      <Empty icon={CloudAlert} title={title} action={<Button kind="primary" icon={RotateCcw} onClick={onRetry}>{t("Intentar de nuevo", "Try again")}</Button>}>
        {children}
      </Empty>
    </Card>
  );
}
