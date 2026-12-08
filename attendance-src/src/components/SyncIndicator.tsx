import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { subscribeSync, syncNow, syncAllNow, pendingCount, type SyncStatus } from "@/lib/sync";

/** Sync state. The chip shows the time of the last successful sync so a
 *  working app never looks stuck; the dot pulses only while a cycle is
 *  actually in flight. When something fails it says why in one plain line,
 *  and the whole chip retries on a tap. */
export function SyncIndicator({ variant = "chip" }: { variant?: "chip" | "panel" } = {}) {
  const { t, lang } = useI18n();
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
  const syncing = state === "syncing";
  const color =
    state === "offline" || state === "error" ? "bg-red-500" :
    syncing ? "bg-amber-500 animate-pulse" :
    "bg-green-500";

  const time = status?.lastSyncAt
    ? new Date(status.lastSyncAt).toLocaleTimeString(lang === "ar" ? "ar-EG" : "en-GB", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  const label =
    state === "offline" ? t("sync_offline") :
    state === "error" ? (status?.lastError || t("sync_error")) :
    time ? `${t("sync_synced_at")} ${time}` :
    syncing ? t("sync_syncing") :
    t("sync_never");

  const retry = async () => {
    if (busy) return;
    setBusy(true);
    try { await syncNow(); } catch { /* the state reports the failure */ }
    setBusy(false);
  };

  const hint = state === "online" || syncing ? label : `${label} — ${t("sync_retry")}`;
  const pending = status ? pendingCount() : 0;

  if (variant === "panel") {
    return (
      <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{t("sync_section")}</h2>
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className={`h-2 w-2 rounded-full ${color}`} />
            {label}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          {t("sync_pending")}: {pending}
        </p>
        {state === "error" && status?.lastError && (
          <p className="rounded-lg bg-destructive/10 p-2 text-xs text-destructive">{status.lastError}</p>
        )}
        <button
          type="button"
          disabled={busy || syncing}
          onClick={async () => {
            if (busy) return;
            setBusy(true);
            try { await syncAllNow(); } catch { /* shown above */ }
            setBusy(false);
          }}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busy || syncing ? "animate-spin" : ""}`} />
          {t("sync_now")}
        </button>
      </section>
    );
  }

  return (
    <button
      type="button"
      onClick={retry}
      title={hint}
      aria-label={hint}
      className="inline-flex max-w-[46vw] items-center gap-1.5 rounded-full border border-border bg-card/80 px-2 py-1 text-[10px] font-medium text-muted-foreground backdrop-blur-sm active:scale-95"
    >
      <span className={`live-status-dot h-2 w-2 shrink-0 rounded-full ${color}`} />
      <span className="truncate">{label}</span>
      {(syncing || busy) && <RefreshCw className="h-3 w-3 shrink-0 animate-spin" />}
      {state !== "online" && !syncing && <RefreshCw className="h-3 w-3 shrink-0" />}
    </button>
  );
}
