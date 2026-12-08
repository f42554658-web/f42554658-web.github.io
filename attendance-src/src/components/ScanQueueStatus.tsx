import { useEffect, useState } from "react";
import { CloudOff, RefreshCw, Check, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import {
  flushScanQueue,
  startScanQueueRetry,
  subscribeScanQueue,
  type QueuedScan,
} from "@/lib/scan-queue";

export function ScanQueueStatus() {
  const [items, setItems] = useState<QueuedScan[]>([]);
  const [retrying, setRetrying] = useState(false);
  const [online, setOnline] = useState(
    typeof navigator === "undefined" ? true : navigator.onLine,
  );

  useEffect(() => {
    startScanQueueRetry();
    const unsub = subscribeScanQueue(setItems);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      unsub();
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  async function retry() {
    setRetrying(true);
    const res = await flushScanQueue();
    setRetrying(false);
    if (res.processed > 0) {
      toast.success(`تم حفظ ${res.processed} مسح من قائمة الانتظار`);
      window.dispatchEvent(new Event("scan-queue-flushed"));
    }
    if (res.remaining > 0) {
      toast.error(`تعذّر حفظ ${res.remaining} مسح — سيُعاد المحاولة تلقائيًا`);
    }
    if (res.processed === 0 && res.remaining === 0) {
      toast.success("لا يوجد مسح معلّق");
    }
  }

  const pending = items.length;
  const lastError = items.find((i) => i.lastError)?.lastError ?? null;

  return (
    <div
      className={`rounded-2xl border px-4 py-3 text-sm ${
        pending > 0
          ? "border-amber-500/30 bg-amber-500/10"
          : online
            ? "border-border bg-card"
            : "border-border bg-muted/40"
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          {pending > 0 ? (
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          ) : online ? (
            <Check className="h-4 w-4 shrink-0 text-green-600 dark:text-green-400" />
          ) : (
            <CloudOff className="h-4 w-4 shrink-0 text-muted-foreground" />
          )}
          <div className="min-w-0">
            <p className="truncate font-medium">
              {pending > 0
                ? `${pending} مسح في قائمة الانتظار`
                : online
                  ? "كل عمليات المسح محفوظة"
                  : "وضع عدم الاتصال — المسح يُحفظ على الجهاز"}
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {lastError
                ? `آخر خطأ: ${lastError}`
                : "يعمل بدون إنترنت، وتُعاد المحاولة تلقائيًا كل ١٥ ثانية"}
            </p>
          </div>
        </div>
        <button
          onClick={retry}
          disabled={retrying}
          className="flex shrink-0 items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-accent disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${retrying ? "animate-spin" : ""}`} />
          إعادة المحاولة
        </button>
      </div>
    </div>
  );
}
