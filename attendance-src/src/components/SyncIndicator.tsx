import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import {
  subscribeSync, syncNow, syncAllNow, pendingCount, pendingItems,
  type PendingItem, type SyncStatus,
} from "@/lib/sync";

const STORE_LABEL: Record<string, { ar: string; en: string }> = {
  students: { ar: "مخدوم", en: "member" },
  servants: { ar: "خادم", en: "servant" },
  sessions: { ar: "جلسة", en: "session" },
  scans: { ar: "مسحة", en: "scan" },
  activities: { ar: "نشاط", en: "activity" },
  activityScans: { ar: "حضور نشاط", en: "activity scan" },
  visitLog: { ar: "افتقاد", en: "visit" },
  rewardsCycles: { ar: "مكافآت", en: "rewards" },
  sessionCloses: { ar: "إغلاق جلسة", en: "session close" },
};

function storeLabel(store: string, lang: "ar" | "en") {
  return STORE_LABEL[store]?.[lang] ?? store;
}

function age(ms: number, lang: "ar" | "en") {
  if (ms < 0) return lang === "ar" ? "غير معروف" : "unknown";
  const m = Math.floor(ms / 60000);
  if (m < 1) return lang === "ar" ? "الآن" : "just now";
  if (m < 60) return lang === "ar" ? `${m} د` : `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return lang === "ar" ? `${h} س` : `${h}h`;
  const d = Math.floor(h / 24);
  return lang === "ar" ? `${d} ي` : `${d}d`;
}

/** Sync state. The chip variant is gone from portal headers; the panel variant
 *  lives in the admin settings and names what is waiting, not just how much. */
export function SyncIndicator({ variant = "panel" }: { variant?: "chip" | "panel" } = {}) {
  const { t, lang } = useI18n();
  const [online, setOnline] = useState(true);
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<PendingItem[]>([]);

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

  const pending = status ? pendingCount() : 0;

  useEffect(() => {
    let alive = true;
    if (!pending) { setItems([]); return; }
    pendingItems(undefined, 5)
      .then((list) => { if (alive) setItems(list); })
      .catch(() => { if (alive) setItems([]); });
    return () => { alive = false; };
  }, [pending, status?.state, status?.lastSyncAt]);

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

  if (variant === "chip") {
    const hint = state === "online" || syncing ? label : `${label} — ${t("sync_retry")}`;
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
      </button>
    );
  }

  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{t("sync_section")}</h2>
        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className={`h-2 w-2 rounded-full ${color}`} />
          {label}
        </span>
      </div>

      {pending > 0 ? (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">{t("sync_pending")}: {pending}</p>
          <ul className="space-y-1 text-xs">
            {items.map((i) => (
              <li key={`${i.store}|${i.id}`} className="flex items-center justify-between gap-2">
                <span className="truncate">
                  {storeLabel(i.store, lang)}: {i.label}
                </span>
                <span className="shrink-0 text-muted-foreground">
                  {i.otherPortal ? `${t("sync_other_portal")} · ` : ""}{age(i.ageMs, lang)}
                </span>
              </li>
            ))}
          </ul>
          {items.some((i) => i.otherPortal) && (
            <p className="text-[10px] text-muted-foreground">{t("sync_need_password")}</p>
          )}
          {pending > items.length && (
            <p className="text-[10px] text-muted-foreground">
              {lang === "ar" ? `و${pending - items.length} غيرها` : `and ${pending - items.length} more`}
            </p>
          )}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          {t("sync_pending")}: 0 — {t("sync_nothing_waiting")}
        </p>
      )}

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
