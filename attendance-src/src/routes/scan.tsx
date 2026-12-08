import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, AlertCircle, StopCircle, Play, Trash2 } from "lucide-react";
import { QrScanner } from "@/components/QrScanner";
import { ManualAttendance } from "@/components/ManualAttendance";
import { parseQrPayload } from "@/lib/qr";
import {
  addScan,
  createSession,
  endSession,
  listScansForSession,
  listSessions,
  removeScan,
  type Scan,
  type Session,
} from "@/lib/db";
import { listStudents, listAllScans } from "@/lib/db";
import { backupSessionExcel } from "@/lib/excel";
import { ScanQueueStatus } from "@/components/ScanQueueStatus";
import { commitScan, enqueueScan } from "@/lib/scan-queue";
import { toast } from "sonner";
import { awardAttendance } from "@/lib/youth";
import { starShower } from "@/components/fx";
const isYouthPortal = () => { try { return sessionStorage.getItem("active_portal") === "youth"; } catch { return false; } };
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/scan")({
  head: () => ({
    meta: [
      { title: "Scan — QR Attendance" },
      { name: "description", content: "Scan QR codes to mark attendance." },
    ],
  }),
  component: ScanPage,
});

function ScanPage() {
  const { t } = useI18n();
  const [session, setSession] = useState<Session | null>(null);
  const [scans, setScans] = useState<Scan[]>([]);
  const [starting, setStarting] = useState(false);
  const [form, setForm] = useState({ name: "", stage: "", exceptional: false, date: "" });
  const [lastFeedback, setLastFeedback] = useState<{
    text: string;
    kind: "ok" | "dup" | "err";
  } | null>(null);
  const lockRef = useRef<string | null>(null);
  const lockTimerRef = useRef<number | null>(null);

  useEffect(() => {
    (async () => {
      const all = await listSessions();
      const active = all.find((s) => s.endedAt === null);
      if (active) {
        setSession(active);
        setScans(await listScansForSession(active.id));
      }
    })();
  }, []);

  // A session closed on another device closes here too, and stops taking scans.
  useEffect(() => {
    if (!session) return;
    const check = async () => {
      const all = await listSessions();
      const mine = all.find((s) => s.id === session.id);
      if (!mine || mine.endedAt) {
        setSession(null);
        setScans([]);
        toast.success("تم إغلاق الجلسة على جهاز آخر");
      }
    };
    window.addEventListener("sync-applied", check);
    window.addEventListener("focus", check);
    return () => {
      window.removeEventListener("sync-applied", check);
      window.removeEventListener("focus", check);
    };
  }, [session]);

  // Refresh the list when queued scans finally land.
  useEffect(() => {
    const onFlushed = async () => {
      if (session) setScans(await listScansForSession(session.id));
    };
    window.addEventListener("scan-queue-flushed", onFlushed);
    return () => window.removeEventListener("scan-queue-flushed", onFlushed);
  }, [session]);

  async function handleStart(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error(t("session_name_req"));
      return;
    }
    setStarting(true);
    // Optional back-dated session: keep the current time-of-day on the chosen day.
    let date: Date | undefined;
    if (form.date) {
      const [y, m, d] = form.date.split("-").map(Number);
      if (y && m && d) {
        const nowD = new Date();
        date = new Date(y, m - 1, d, nowD.getHours(), nowD.getMinutes(), nowD.getSeconds());
      }
    }
    const s = await createSession(form.name.trim(), form.stage.trim(), {
      exceptional: form.exceptional,
      ...(date ? { date } : {}),
    });
    setSession(s);
    setScans([]);
    setForm({ name: "", stage: "", exceptional: false, date: "" });
    setStarting(false);
  }

  async function handleEnd() {
    if (!session) return;
    if (!confirm(t("end_confirm"))) return;
    await endSession(session.id);
    // Auto-backup the finished session report (queued if offline).
    try {
      const ended = { ...session, endedAt: Date.now() };
      backupSessionExcel(ended, scans, await listStudents(), await listSessions(), await listAllScans());
      toast.success("تم إعداد تقرير الجلسة ورفعه تلقائيًا");
    } catch { /* ignore */ }
    toast.success(t("session_ended"));
    setSession(null);
    setScans([]);
  }

  async function onDecode(text: string) {
    if (!session) return;
    if (lockRef.current === text) return;
    lockRef.current = text;
    if (lockTimerRef.current) window.clearTimeout(lockTimerRef.current);
    lockTimerRef.current = window.setTimeout(() => {
      lockRef.current = null;
    }, 2000);

    const parsed = parseQrPayload(text);
    if (!parsed) {
      setLastFeedback({ text: `${t("invalid_qr")}: ${text.slice(0, 40)}`, kind: "err" });
      navigator.vibrate?.(200);
      return;
    }

    const kind = session.kind ?? "students";
    try {
      const result = await commitScan(session.id, text, kind);
      if (result.duplicate) {
        setLastFeedback({
          text: `${parsed.name} — ${t("already_scanned")}`,
          kind: "dup",
        });
        navigator.vibrate?.([50, 50, 50]);
      } else {
        setLastFeedback({
          text: `${parsed.name} · ${parsed.stage || "—"}`,
          kind: "ok",
        });
        navigator.vibrate?.(60);
        starShower(24);
        if (kind === "students" && parsed.id && (isYouthPortal() || /شباب/.test(parsed.stage || ""))) {
          void awardAttendance({ id: String(parsed.id), name: parsed.name }).then((ok) =>
            toast.success(ok ? `+10 نقاط حضور لـ ${parsed.name} ⭐` : `+10 نقاط لـ ${parsed.name} (ستُزامن عند عودة الإنترنت)`),
          );
        }
        setScans(await listScansForSession(session.id));
      }
    } catch (e: any) {
      // Never lose a scan: park it and retry automatically.
      enqueueScan(session.id, text, kind, e?.message ?? String(e));
      setLastFeedback({
        text: `${parsed.name} — في قائمة الانتظار، ستُحفظ تلقائيًا`,
        kind: "dup",
      });
      navigator.vibrate?.([50, 50, 50]);
    }
  }

  async function handleRemove(personId: string) {
    if (!session) return;
    await removeScan(session.id, personId);
    setScans(await listScansForSession(session.id));
    setLastFeedback({ text: "تم حذفه من الجلسة (ورجّع كوبون الحضور تلقائيًا)", kind: "dup" });
  }

  async function handleManualConfirm(person: { id: string; name: string; stage: string }) {
    if (!session) return;
    const kind = session.kind ?? "students";
    const result = await addScan(session.id, person, kind, true);
    if (result.duplicate) {
      setLastFeedback({ text: `${person.name} — ${t("already_scanned")}`, kind: "dup" });
    } else {
      setLastFeedback({ text: `${person.name} · ${person.stage || "—"}`, kind: "ok" });
      navigator.vibrate?.(60);
      setScans(await listScansForSession(session.id));
    }
  }

  const stageCounts = useMemo(() => {
    const m = new Map<string, number>();
    scans.forEach((s) => m.set(s.stage || "—", (m.get(s.stage || "—") ?? 0) + 1));
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [scans]);

  if (!session) {
    return (
      <div className="mx-auto max-w-xl space-y-5 px-4 pb-24 pt-16">
        <header>
          <h1 className="text-2xl font-bold">{t("start_a_session")}</h1>
          <p className="text-sm text-muted-foreground">{t("name_then_scan")}</p>
        </header>
        <form
          onSubmit={handleStart}
          className="space-y-3 rounded-2xl border border-border bg-card p-4"
        >
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
              {t("session_name")}
            </label>
            <input
              placeholder={t("session_name_ph")}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
              {t("stage_opt")}
            </label>
            <input
              placeholder={t("stage_ph")}
              value={form.stage}
              onChange={(e) => setForm({ ...form, stage: e.target.value })}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
              تاريخ الجلسة (اختياري — لجلسة بتاريخ سابق)
            </label>
            <input
              type="date"
              value={form.date}
              max={new Date().toISOString().slice(0, 10)}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            />
            <p className="text-[11px] text-muted-foreground">
              اتركه فارغًا لاستخدام تاريخ اليوم.
            </p>
          </div>
          <label className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm">
            <input
              type="checkbox"
              checked={form.exceptional}
              onChange={(e) => setForm({ ...form, exceptional: e.target.checked })}
              className="h-4 w-4"
            />
            <span>{t("exceptional_session")}</span>
          </label>
          <button
            type="submit"
            disabled={starting}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            <Play className="h-4 w-4" /> {t("start")}
          </button>
        </form>
        <Link
          to="/sessions"
          className="block rounded-2xl border border-border bg-card p-4 text-center text-sm text-muted-foreground hover:bg-accent"
        >
          {t("view_past")}
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-4 px-4 pb-24 pt-16">
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">
            {t("scanning")}
          </p>
          <h1 className="text-xl font-bold">{session.name}</h1>
          <p className="text-sm text-muted-foreground">
            {session.stage || t("all_stages")} · {t("scanned_count")} {scans.length}
          </p>
        </div>
        <button
          onClick={handleEnd}
          className="flex items-center gap-1 rounded-lg border border-destructive/30 px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/10"
        >
          <StopCircle className="h-3.5 w-3.5" /> {t("end")}
        </button>
      </header>

      <QrScanner onDecode={onDecode} />

      <ScanQueueStatus />

      {lastFeedback && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm ${
            lastFeedback.kind === "ok"
              ? "border-green-500/30 bg-green-500/10 text-green-700 dark:text-green-300"
              : lastFeedback.kind === "dup"
                ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                : "border-destructive/30 bg-destructive/10 text-destructive"
          }`}
        >
          {lastFeedback.kind === "ok" ? (
            <CheckCircle2 className="h-4 w-4" />
          ) : (
            <AlertCircle className="h-4 w-4" />
          )}
          {lastFeedback.text}
        </div>
      )}

      <ManualAttendance
        kind={session.kind ?? "students"}
        excludeIds={new Set(scans.map((s) => s.studentId))}
        onConfirm={handleManualConfirm}
      />



      {stageCounts.length > 0 && (
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("by_stage")}
          </p>
          <ul className="mt-2 space-y-1 text-sm">
            {stageCounts.map(([stage, n]) => (
              <li key={stage} className="flex justify-between">
                <span>{stage}</span>
                <span className="font-semibold tabular-nums">{n}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded-2xl border border-border bg-card">
        <p className="border-b border-border px-4 py-3 text-sm font-semibold">
          {t("recent_scans")}
        </p>
        <ul className="max-h-72 divide-y divide-border overflow-y-auto">
          {scans.length === 0 && (
            <li className="px-4 py-6 text-center text-sm text-muted-foreground">
              {t("no_scans")}
            </li>
          )}
          {scans
            .slice()
            .reverse()
            .map((s) => (
              <li key={s.id} className="flex items-center justify-between px-4 py-2.5">
                <div>
                  <p className="text-sm font-medium">{s.studentName}</p>
                  <p className="text-xs text-muted-foreground">
                    {s.studentId} · {s.stage || "—"}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <p className="text-xs tabular-nums text-muted-foreground">
                    {new Date(s.scannedAt).toLocaleTimeString()}
                  </p>
                  <button
                    onClick={() => handleRemove(s.studentId)}
                    aria-label={`حذف ${s.studentName} من الجلسة`}
                    title="حذف من الجلسة (اتسجل بالغلط؟)"
                    className="rounded-lg p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            ))}
        </ul>
      </div>
    </div>
  );
}
