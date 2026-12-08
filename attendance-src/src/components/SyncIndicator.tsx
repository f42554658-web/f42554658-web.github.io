import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { subscribeSync, type SyncStatus } from "@/lib/sync";

export function SyncIndicator() {
  const { t } = useI18n();
  const [online, setOnline] = useState(true);
  const [status, setStatus] = useState<SyncStatus | null>(null);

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
    state === "error" ? "خطأ مزامنة" :
    state === "syncing" ? t("sync_syncing") :
    t("sync_online");

  const textColor =
    state === "offline" || state === "error" ? "text-red-500" :
    state === "syncing" ? "text-amber-500" :
    "text-green-500";

  return (
    <span
      title={label}
      aria-label={label}
      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card/80 px-2 py-1 text-[10px] font-medium text-muted-foreground backdrop-blur-sm"
    >
      <span className={`live-status-dot h-2 w-2 rounded-full ${color} ${textColor}`} />
      <span className="hidden sm:inline">{label}</span>
    </span>
  );
}
