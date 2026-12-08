import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { subscribeSync, syncAllNow, type SyncStatus } from "@/lib/sync";

/** Sync state. Never a bare dot: when sync is not green it says why in one
 *  plain line and the whole chip retries on a tap. */
export function SyncIndicator() {
  const { t } = useI18n();
  const [online, setOnline] = useState(true);
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (typeof navigator === "undefined") return;
    setOnline(navigator.onLine);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    const unsub = subscribeSync((s) => setStatus(s));
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      unsub();
    };
  }, []);

  const state = !online ? "offline" : status?.state ?? "online";
  const color =
    state === "offline" || state === "error" ? "bg-red-500" :
    state === "syncing" ? "bg-amber-500 animate-pulse" :
    "bg-green-500";
  const label =
    state === "offline" ? t("sync_offline") :
    state === "error" ? (status?.lastError || "خطأ مزامنة") :
    state === "syncing" ? t("sync_syncing") :
    t("sync_online");

  const retry = async () => {
    if (busy) return;
    setBusy(true);
    try { await syncAllNow(); } catch { /* the state reports the failure */ }
    setBusy(false);
  };

  return (
    <button
      type="button"
      onClick={retry}
      title={state === "online" ? label : `${label} — اضغط لإعادة المحاولة`}
      aria-label={state === "online" ? label : `${label} — اضغط لإعادة المحاولة`}
      className="inline-flex max-w-[46vw] items-center gap-1.5 rounded-full border border-border bg-card/80 px-2 py-1 text-[10px] font-medium text-muted-foreground backdrop-blur-sm active:scale-95"
    >
      <span className={`live-status-dot h-2 w-2 shrink-0 rounded-full ${color}`} />
      <span className="truncate">{label}</span>
      {state !== "online" && <RefreshCw className={`h-3 w-3 shrink-0 ${busy ? "animate-spin" : ""}`} />}
    </button>
  );
}
