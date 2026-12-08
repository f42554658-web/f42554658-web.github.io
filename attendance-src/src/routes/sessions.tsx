import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Download, Trash2, FileSpreadsheet, Save, Upload, Archive as ArchiveIcon,
  FileText, RotateCcw,
} from "lucide-react";
import {
  deleteSession, listSessions, listStudents, listAllScans, listArchives,
  listScansForSession, reopenSession,
  maybeAutoArchive, type Session, type Scan, type Student, type Archive,
} from "@/lib/db";
import { downloadMonthlyExcel, downloadSessionExcel } from "@/lib/excel";
import { generatePdf } from "@/lib/pdf-export";
import { exportBackup, downloadBackup, importBackupMerge } from "@/lib/backup";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n";
import { monthKey, monthLabelAr } from "@/lib/sessions-helpers";


export const Route = createFileRoute("/sessions")({
  head: () => ({ meta: [{ title: "التقارير — إدارة الخدمة" }] }),
  component: ReportsPage,
});

function ReportsPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<Session[]>([]);

  const [roster, setRoster] = useState<Student[]>([]);
  const [allScans, setAllScans] = useState<Scan[]>([]);
  const [archives, setArchives] = useState<Archive[]>([]);
  const [selectedMonth, setSelectedMonth] = useState<string>(monthKey());
  const fileRef = useRef<HTMLInputElement>(null);

  async function refresh() {
    setSessions(await listSessions());
    setRoster(await listStudents());
    setAllScans(await listAllScans());
    setArchives(await listArchives());
  }
  useEffect(() => { refresh(); }, []);

  useEffect(() => {
    (async () => {
      const months = new Set(sessions.map((s) => s.monthKey).filter(Boolean) as string[]);
      let archived = false;
      for (const m of months) {
        if (await maybeAutoArchive(m)) archived = true;
      }
      if (archived) {
        setArchives(await listArchives());
        toast.success("تمت الأرشفة التلقائية");
      }
    })();
  }, [sessions]);

  const months = useMemo(() => {
    const set = new Set<string>([monthKey()]);
    sessions.forEach((s) => s.monthKey && set.add(s.monthKey));
    return Array.from(set).sort().reverse();
  }, [sessions]);

  const monthSessions = useMemo(
    () => sessions.filter((s) => s.monthKey === selectedMonth),
    [sessions, selectedMonth],
  );

  async function handleMonthlyExcel() {
    downloadMonthlyExcel(selectedMonth, sessions, allScans, roster);
    toast.success(t("excel_downloaded"));
  }
  async function handleMonthlyPdf() {
    const mSessions = sessions
      .filter((s) => s.monthKey === selectedMonth && !s.exceptional && (s.kind ?? "students") === "students")
      .sort((a, b) => a.startedAt - b.startedAt);
    const sbs = new Map<string, Set<string>>();
    allScans.forEach((sc) => {
      let set = sbs.get(sc.sessionId);
      if (!set) { set = new Set(); sbs.set(sc.sessionId, set); }
      set.add(sc.studentId);
    });
    const sorted = roster.slice().sort((a, b) => (a.stage || "").localeCompare(b.stage || "", "ar") || a.name.localeCompare(b.name, "ar"));
    generatePdf(
      `تقرير شهر — ${labelForMonth(selectedMonth)}`,
      `${selectedMonth} — ${mSessions.length} جلسة · ${roster.length} مخدوم`,
      [{
        title: "حضور الشهر",
        headers: ["#", "المرحلة", "الاسم", ...mSessions.map((_, i) => `ج${i + 1}`), "نسبة"],
        rows: sorted.map((r, i) => {
          let present = 0;
          const cells = mSessions.map((s) => {
            const ok = sbs.get(s.id)?.has(r.id) ?? false;
            if (ok) present++;
            return ok ? "✓" : "✗";
          });
          const pct = mSessions.length ? Math.round((present / mSessions.length) * 100) + "%" : "—";
          return [i + 1, r.stage || "", r.name, ...cells, pct];
        }),
      }],
      `report-${selectedMonth}.pdf`,
    );
    toast.success(t("excel_downloaded"));
  }

  async function handleDelete(id: string) {
    if (!confirm(t("delete_session_confirm"))) return;
    await deleteSession(id);
    await refresh();
  }
  async function handleReopen(s: Session) {
    await reopenSession(s.id);
    await refresh();
    toast.success("تم إعادة فتح الجلسة — يمكنك إكمال تسجيل الحضور");
    navigate({ to: "/scan" });
  }

  async function handleBackup() {
    const b = await exportBackup();
    downloadBackup(b);
    toast.success(t("excel_downloaded"));
  }
  async function handleRestore(file: File) {
    try {
      const text = await file.text();
      const b = JSON.parse(text);
      await importBackupMerge(b);
      await refresh();
      toast.success(t("restored"));
    } catch (e) {
      console.error(e);
      toast.error("ملف غير صالح");
    }
  }

  async function handleExportSession(s: Session) {
    const sc = await listScansForSession(s.id);
    downloadSessionExcel(s, sc, roster, sessions, allScans);
    toast.success(t("excel_downloaded"));
  }
  async function handleExportSessionPdf(s: Session) {
    const sc = await listScansForSession(s.id);
    const presentIds = new Set(sc.map((x) => x.studentId));
    const stageRoster = s.stage ? roster.filter((r) => r.stage === s.stage) : roster;
    const present = stageRoster.filter((r) => presentIds.has(r.id))
      .sort((a, b) => a.stage.localeCompare(b.stage, "ar") || a.name.localeCompare(b.name, "ar"));
    const absent = stageRoster.filter((r) => !presentIds.has(r.id))
      .sort((a, b) => a.stage.localeCompare(b.stage, "ar") || a.name.localeCompare(b.name, "ar"));
    const pct = stageRoster.length ? Math.round((present.length / stageRoster.length) * 100) : 0;
    generatePdf(
      `جلسة — ${s.name}`,
      `${new Date(s.startedAt).toLocaleString()} — حضور ${present.length}/${stageRoster.length} (${pct}%)`,
      [
        {
          title: "الحضور",
          headers: ["#", "المرحلة", "الاسم", "الرقم", "الهاتف"],
          rows: present.map((r, i) => [i + 1, r.stage, r.name, r.id, r.phone || ""]),
        },
        {
          title: "الغياب",
          headers: ["#", "المرحلة", "الاسم", "الرقم", "الهاتف"],
          rows: absent.map((r, i) => [i + 1, r.stage, r.name, r.id, r.phone || ""]),
        },
      ],
      `session-${new Date(s.startedAt).toISOString().slice(0, 10)}.pdf`,
    );
  }

  async function handleArchiveExport(a: Archive) {
    downloadMonthlyExcel(a.monthKey, a.data.sessions, a.data.scans, a.data.studentsSnapshot);
    toast.success(t("excel_downloaded"));
  }

  function labelForMonth(m: string) {
    const [y, mo] = m.split("-").map(Number);
    return monthLabelAr(new Date(y, (mo || 1) - 1, 1));
  }

  return (
    <div className="mx-auto max-w-xl space-y-5 px-4 pb-24 pt-16">
      <header>
        <h1 className="text-2xl font-bold">{t("sessions")}</h1>
        <p className="text-sm text-muted-foreground">
          {sessions.length} {t("total_export")}
        </p>
      </header>

      <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">{t("monthly_excel")}</h2>
        </div>
        <select
          value={selectedMonth}
          onChange={(e) => setSelectedMonth(e.target.value)}
          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
        >
          {months.map((m) => (
            <option key={m} value={m}>{labelForMonth(m)} ({m})</option>
          ))}
        </select>
        <div className="grid grid-cols-2 gap-2">
          <button onClick={handleMonthlyExcel} className="flex items-center justify-center gap-1 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90">
            <FileSpreadsheet className="h-4 w-4" /> Excel
          </button>
          <button onClick={handleMonthlyPdf} className="flex items-center justify-center gap-1 rounded-lg border border-border px-3 py-2 text-sm font-semibold hover:bg-accent">
            <FileText className="h-4 w-4" /> PDF
          </button>
        </div>
      </section>

      <section className="space-y-2 rounded-2xl border border-border bg-card p-4">
        <div className="flex items-center gap-2">
          <Save className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">{t("backup")}</h2>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button onClick={handleBackup} className="flex items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-accent">
            <Download className="h-4 w-4" /> {t("download_backup")}
          </button>
          <button onClick={() => fileRef.current?.click()} className="flex items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-accent">
            <Upload className="h-4 w-4" /> {t("restore_backup")}
          </button>
          <input ref={fileRef} type="file" accept=".json,application/json" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) handleRestore(f); e.target.value = ""; }}
          />
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card">
        <div className="flex items-center gap-2 border-b border-border p-4">
          <h2 className="text-sm font-semibold">جلسات {labelForMonth(selectedMonth)}</h2>
          <span className="ms-auto text-xs text-muted-foreground">{monthSessions.length}</span>
        </div>
        <ul className="divide-y divide-border">
          {monthSessions.length === 0 && (
            <li className="p-6 text-center text-sm text-muted-foreground">{t("no_sessions")}</li>
          )}
          {monthSessions.map((s) => {
            const count = allScans.filter((sc) => sc.sessionId === s.id).length;
            const late = s.endedAt
              ? allScans.filter((sc) => sc.sessionId === s.id && Number(sc.scannedAt) > Number(s.endedAt)).length
              : 0;
            return (
              <li key={s.id} className="flex items-start justify-between gap-2 p-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">
                    {s.name}
                    {s.exceptional && (
                      <span className="ms-2 rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-semibold text-violet-700 dark:text-violet-300">استثنائية</span>
                    )}
                    {!s.exceptional && s.weekOfMonth && (
                      <span className="ms-2 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">جمعة {s.weekOfMonth}</span>
                    )}
                    {late > 0 && (
                      <span className="ms-2 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300" title="مسحات سُجّلت بعد إغلاق الجلسة على جهاز آخر">{late} متأخر</span>
                    )}
                    {s.kind === "servants" && (
                      <span className="ms-2 rounded-full bg-cyan-500/15 px-2 py-0.5 text-[10px] font-semibold text-cyan-700 dark:text-cyan-300">خدام</span>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(s.startedAt).toLocaleString()} · {s.stage || t("all_stages")} · {count} {t("scanned_count")}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                {s.endedAt !== null ? (
                  <button onClick={() => handleReopen(s)} className="rounded-lg border border-border p-1.5 text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400" aria-label="إعادة فتح الجلسة" title="إعادة فتح الجلسة">
                    <RotateCcw className="h-4 w-4" />
                  </button>
                ) : (
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">مفتوحة</span>
                )}
                <button onClick={() => handleExportSession(s)} className="rounded-lg border border-border p-1.5 hover:bg-accent" aria-label="Excel">
                  <FileSpreadsheet className="h-4 w-4" />
                </button>
                <button onClick={() => handleExportSessionPdf(s)} className="rounded-lg border border-border p-1.5 hover:bg-accent" aria-label="PDF">
                  <FileText className="h-4 w-4" />
                </button>
                <button onClick={() => handleDelete(s.id)} className="rounded-lg p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" aria-label="Delete">
                  <Trash2 className="h-4 w-4" />
                </button>
                </div>
              </li>

            );
          })}
        </ul>
      </section>

      <section className="rounded-2xl border border-border bg-card p-4">
        <div className="mb-2 flex items-center gap-2">
          <ArchiveIcon className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">{t("archives")}</h2>
        </div>
        {archives.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("no_archives")}</p>
        ) : (
          <ul className="divide-y divide-border">
            {archives.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <div>
                  <p className="font-medium">{labelForMonth(a.monthKey)}</p>
                  <p className="text-xs text-muted-foreground">
                    {t("archived_on")}: {new Date(a.createdAt).toLocaleDateString()} · {a.data.sessions.length} جلسة
                  </p>
                </div>
                <button onClick={() => handleArchiveExport(a)} className="flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs font-medium hover:bg-accent">
                  <Download className="h-3.5 w-3.5" /> {t("download_archive")}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
