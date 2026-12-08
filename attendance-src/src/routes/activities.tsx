import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  Play, StopCircle, Trash2, FileSpreadsheet, FileText, Plus, CheckCircle2, AlertCircle,
} from "lucide-react";
import {
  createActivity, endActivity, deleteActivity, listActivities,
  addActivityScan, listActivityScans,
  listStudents, listServants,
  type Activity, type ActivityScan, type Student, type Servant,
} from "@/lib/db";
import { QrScanner } from "@/components/QrScanner";
import { parseQrPayload } from "@/lib/qr";
import { downloadActivityExcel } from "@/lib/excel";
import { generatePdf } from "@/lib/pdf-export";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/activities")({
  head: () => ({ meta: [{ title: "النشاطات — إدارة الخدمة" }] }),
  component: ActivitiesPage,
});

function ActivitiesPage() {
  const { t } = useI18n();
  const [activities, setActivities] = useState<Activity[]>([]);
  const [active, setActive] = useState<Activity | null>(null);
  const [scans, setScans] = useState<ActivityScan[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [servants, setServants] = useState<Servant[]>([]);
  const [newName, setNewName] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; kind: "ok" | "dup" | "err" } | null>(null);
  const lockRef = useRef<string | null>(null);
  const lockTimerRef = useRef<number | null>(null);

  async function refresh() {
    setActivities(await listActivities());
    setStudents(await listStudents());
    setServants(await listServants());
  }
  useEffect(() => { refresh(); }, []);

  useEffect(() => {
    (async () => {
      const live = activities.find((a) => a.endedAt === null);
      setActive(live ?? null);
      if (live) setScans(await listActivityScans(live.id));
      else setScans([]);
    })();
  }, [activities]);

  async function handleCreate() {
    if (!newName.trim()) { toast.error(t("session_name_req")); return; }
    await createActivity(newName.trim());
    setNewName("");
    setShowNew(false);
    await refresh();
  }
  async function handleEnd() {
    if (!active) return;
    if (!confirm(t("end_confirm"))) return;
    await endActivity(active.id);
    await refresh();
    toast.success(t("session_ended"));
  }
  async function handleDelete(id: string) {
    if (!confirm(t("delete_activity_confirm"))) return;
    await deleteActivity(id);
    await refresh();
  }
  async function onDecode(text: string) {
    if (!active) return;
    if (lockRef.current === text) return;
    lockRef.current = text;
    if (lockTimerRef.current) window.clearTimeout(lockTimerRef.current);
    lockTimerRef.current = window.setTimeout(() => { lockRef.current = null; }, 2000);
    const parsed = parseQrPayload(text);
    if (!parsed) {
      setFeedback({ text: t("invalid_qr"), kind: "err" });
      navigator.vibrate?.(200);
      return;
    }
    // Resolve kind based on roster
    const isServant = servants.some((s) => s.id === parsed.id);
    const result = await addActivityScan(active.id, { ...parsed, kind: isServant ? "servants" : "students" });
    if (result.duplicate) {
      setFeedback({ text: `${parsed.name} — ${t("already_scanned")}`, kind: "dup" });
      navigator.vibrate?.([50, 50, 50]);
    } else {
      setFeedback({ text: `${parsed.name}`, kind: "ok" });
      navigator.vibrate?.(60);
      setScans(await listActivityScans(active.id));
    }
  }

  async function exportExcel(a: Activity) {
    const sc = await listActivityScans(a.id);
    downloadActivityExcel(a, sc, students, servants);
    toast.success(t("excel_downloaded"));
  }
  async function exportPdf(a: Activity) {
    const sc = await listActivityScans(a.id);
    generatePdf(
      `نشاط — ${a.name}`,
      `${new Date(a.date).toLocaleDateString()} — حضور ${sc.length}`,
      [{
        title: "الحضور",
        headers: ["#", "الاسم", "الرقم", "النوع", "المرحلة", "وقت المسح"],
        rows: sc.map((s, i) => [
          i + 1, s.personName, s.personId,
          s.kind === "servants" ? "خادم" : "مخدوم",
          s.stage, new Date(s.scannedAt).toLocaleTimeString(),
        ]),
      }],
      `activity-${new Date(a.date).toISOString().slice(0, 10)}.pdf`,
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-5 px-4 pb-24 pt-16">
      <header>
        <h1 className="text-2xl font-bold">{t("activities")}</h1>
        <p className="text-sm text-muted-foreground">
          نشاطات استثنائية بـ QR، منفصلة عن جلسات الجمعة.
        </p>
      </header>

      {active ? (
        <section className="space-y-3 rounded-2xl border border-primary/30 bg-primary/5 p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-primary">{t("active_session")}</p>
              <p className="text-lg font-bold">{active.name}</p>
              <p className="text-xs text-muted-foreground">حضور: {scans.length}</p>
            </div>
            <button onClick={handleEnd} className="flex items-center gap-1 rounded-lg border border-destructive/30 px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/10">
              <StopCircle className="h-3.5 w-3.5" /> {t("end")}
            </button>
          </div>
          <QrScanner onDecode={onDecode} />
          {feedback && (
            <div className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm ${
              feedback.kind === "ok"
                ? "border-green-500/30 bg-green-500/10 text-green-700 dark:text-green-300"
                : feedback.kind === "dup"
                  ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                  : "border-destructive/30 bg-destructive/10 text-destructive"
            }`}>
              {feedback.kind === "ok" ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
              {feedback.text}
            </div>
          )}
          <ul className="max-h-60 divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {scans.slice().reverse().map((s) => (
              <li key={s.id} className="flex items-center justify-between px-3 py-2 text-sm">
                <div>
                  <p className="font-medium">{s.personName}</p>
                  <p className="text-xs text-muted-foreground">{s.personId} · {s.kind === "servants" ? "خادم" : "مخدوم"}</p>
                </div>
                <p className="text-xs tabular-nums text-muted-foreground">{new Date(s.scannedAt).toLocaleTimeString()}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <section className="rounded-2xl border border-border bg-card p-4">
          {!showNew ? (
            <button onClick={() => setShowNew(true)} className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90">
              <Plus className="h-4 w-4" /> {t("new_activity")}
            </button>
          ) : (
            <div className="space-y-2">
              <input
                value={newName} onChange={(e) => setNewName(e.target.value)}
                placeholder={t("activity_name_ph")}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
              <div className="flex gap-2">
                <button onClick={() => { setShowNew(false); setNewName(""); }} className="flex-1 rounded-lg border border-border px-3 py-2 text-sm">{t("cancel")}</button>
                <button onClick={handleCreate} className="flex-1 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground"><Play className="me-1 inline h-4 w-4" />{t("start")}</button>
              </div>
            </div>
          )}
        </section>
      )}

      <section className="rounded-2xl border border-border bg-card">
        <div className="border-b border-border p-3">
          <h2 className="text-sm font-semibold">أرشيف النشاطات</h2>
        </div>
        <ul className="divide-y divide-border">
          {activities.length === 0 && (
            <li className="p-6 text-center text-sm text-muted-foreground">{t("no_activities")}</li>
          )}
          {activities.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-2 p-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{a.name}</p>
                <p className="text-xs text-muted-foreground">{new Date(a.date).toLocaleDateString()}{a.endedAt ? " · انتهى" : " · جارٍ"}</p>
              </div>
              <button onClick={() => exportExcel(a)} className="rounded-lg border border-border p-1.5 hover:bg-accent" aria-label="Excel"><FileSpreadsheet className="h-4 w-4" /></button>
              <button onClick={() => exportPdf(a)} className="rounded-lg border border-border p-1.5 hover:bg-accent" aria-label="PDF"><FileText className="h-4 w-4" /></button>
              <button onClick={() => handleDelete(a.id)} className="rounded-lg border border-border p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" aria-label="Delete"><Trash2 className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
