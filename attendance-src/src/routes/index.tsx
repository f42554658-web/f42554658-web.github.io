import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { CountdownGate } from "@/components/CountdownGate";
import { RemindersPanel } from "@/components/RemindersPanel";
import {
  ScanLine, Users, FileBarChart, AlertCircle, CheckCircle2, Cake, QrCode,
  Check, FileSpreadsheet, FileText, ChevronDown, ChevronUp, Gift,
} from "lucide-react";
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from "recharts";
import {
  listAllScans, listSessions, listStudents, logVisit, logVisitMany,
  type Scan, type Session, type Student,
} from "@/lib/db";
import { useI18n } from "@/lib/i18n";
import { gregorianToCoptic, formatCoptic } from "@/lib/coptic";
import { fridayOfMonth, monthKey, monthLabelAr, fridaysInMonth } from "@/lib/sessions-helpers";
import {
  scansBySessionMap, fridaySessions,
  buildMissedList, buildRegularsList,
  weeklyAttendanceSeries, stageAttendanceBreakdown,
  type RegularEntry,
} from "@/lib/attendance-stats";
import { fetchRegularsHonoredAt, setRegularsHonored } from "@/lib/app-settings";
import { downloadListExcel } from "@/lib/excel";
import { generatePdf } from "@/lib/pdf-export";
import { toast } from "sonner";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "إدارة الخدمة — لوحة التحكم" },
      { name: "description", content: "إدارة حضور المخدومين والخدام بدون إنترنت." },
    ],
  }),
  component: Dashboard,
});

function Dashboard() {
  const { t, lang } = useI18n();
  const [students, setStudents] = useState<Student[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [scans, setScans] = useState<Scan[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [honoredAt, setHonoredAt] = useState(0);

  useEffect(() => {
    (async () => {
      setStudents(await listStudents());
      setSessions(await listSessions());
      setScans(await listAllScans());
    })();
  }, [refreshKey]);

  useEffect(() => {
    fetchRegularsHonoredAt().then(setHonoredAt);
    const onSettings = () => fetchRegularsHonoredAt().then(setHonoredAt);
    const onChange = () => setRefreshKey((k) => k + 1);
    window.addEventListener("app-settings", onSettings);
    window.addEventListener("portal-change", onChange);
    window.addEventListener("sync-applied", onChange);
    return () => {
      window.removeEventListener("sync-applied", onChange);
      window.removeEventListener("app-settings", onSettings);
      window.removeEventListener("portal-change", onChange);
    };
  }, []);

  const today = new Date();
  const mKey = monthKey(today);
  const fridayIdx = fridayOfMonth(today);
  const totalFridays = fridaysInMonth(today.getFullYear(), today.getMonth()).length;
  const coptic = formatCoptic(gregorianToCoptic(today), lang);

  const activeSession = sessions.find((s) => s.endedAt === null);

  const sbs = useMemo(() => scansBySessionMap(scans), [scans]);
  const allFridays = useMemo(() => fridaySessions(sessions, "students"), [sessions]);

  const missed = useMemo(
    () => buildMissedList(students, allFridays, sbs, mKey),
    [students, allFridays, sbs, mKey],
  );
  const regulars = useMemo(
    () => buildRegularsList(students, allFridays, sbs, 4, honoredAt || undefined),
    [students, allFridays, sbs, honoredAt],
  );
  const series = useMemo(
    () => weeklyAttendanceSeries(students, allFridays, sbs, 8),
    [students, allFridays, sbs],
  );
  const stageData = useMemo(
    () => stageAttendanceBreakdown(students, allFridays, sbs, mKey),
    [students, allFridays, sbs, mKey],
  );

  const birthdays = useMemo(() => {
    const m = today.getMonth() + 1;
    return students.filter((s) => {
      if (!s.birthDate) return false;
      const parts = s.birthDate.split("-");
      return parseInt(parts[1] || "0", 10) === m;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [students]);

  async function handleVisited(id: string) {
    await logVisit(id, "students");
    toast.success(t("visited"));
    setRefreshKey((k) => k + 1);
  }
  async function handleVisitAll(ids: string[]) {
    if (!ids.length) return;
    if (!confirm(t("visit_all_confirm"))) return;
    const n = await logVisitMany(ids, "students");
    toast.success(`${t("visited_n")} ${n}`);
    setRefreshKey((k) => k + 1);
  }

  return (
    <div className="mx-auto max-w-xl space-y-5 px-4 pb-24 pt-16">
      <header className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-primary">
          {t("tag_offline")}
        </p>
        <h1 className="text-3xl font-bold tracking-tight">{t("app_title")}</h1>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span>{monthLabelAr(today)}</span>
          <span>·</span>
          <span>{coptic}</span>
          <span>·</span>
          <span className="font-semibold text-primary">
            {t("this_friday")}: {fridayIdx}/{totalFridays}
          </span>
        </div>
      </header>

      <CountdownGate place="portal" />

      <section className="grid grid-cols-2 gap-3">
        <Stat label={t("stat_students")} value={students.length} tone="primary" />
        <Stat label={t("stat_regular")} value={regulars.length} tone="ok" icon={<CheckCircle2 className="h-4 w-4" />} />
        <Stat label={t("stat_missed")} value={missed.length} tone="warn" icon={<AlertCircle className="h-4 w-4" />} />
        <Stat label={t("stat_birthdays")} value={birthdays.length} tone="accent" icon={<Cake className="h-4 w-4" />} />
      </section>

      <RemindersPanel students={students} sessions={sessions} scans={scans} portalId={null} onChanged={() => setRefreshKey((k) => k + 1)} />

      {activeSession ? (
        <Link to="/scan" className="block rounded-2xl border border-primary/30 bg-primary/10 p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">{t("active_session")}</p>
          <p className="mt-1 text-lg font-semibold">{activeSession.name}</p>
          <p className="text-sm text-muted-foreground">{activeSession.stage || t("all_stages")} · {t("tap_continue")}</p>
        </Link>
      ) : (
        <Link to="/scan" className="flex items-center justify-between rounded-2xl bg-primary p-5 text-primary-foreground">
          <div>
            <p className="text-lg font-semibold">{t("start_session")}</p>
            <p className="text-sm opacity-80">{t("session_of")} {fridayIdx}/{totalFridays} · {monthLabelAr(today)}</p>
          </div>
          <ScanLine className="h-8 w-8" />
        </Link>
      )}

      {/* Charts */}
      {series.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-4">
          <h2 className="mb-3 text-sm font-semibold">{t("attendance_chart")}</h2>
          <div className="h-44">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="label" fontSize={11} />
                <YAxis fontSize={11} domain={[0, 100]} unit="%" />
                <Tooltip />
                <Line type="monotone" dataKey="pct" stroke="var(--primary)" strokeWidth={2} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {stageData.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-4">
          <h2 className="mb-3 text-sm font-semibold">{t("stage_breakdown")}</h2>
          <div className="h-44">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stageData}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="stage" fontSize={11} />
                <YAxis fontSize={11} unit="%" />
                <Tooltip />
                <Bar dataKey="pct" fill="var(--primary)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      <MissedSection missed={missed} onVisited={handleVisited} onVisitAll={handleVisitAll} />

      <RegularsSection
        regulars={regulars}
        onHonored={(at) => setHonoredAt(at)}
      />

      <BirthdaysSection birthdays={birthdays} />

      <div className="grid grid-cols-3 gap-2">
        <QuickLink to="/students" icon={<Users className="h-4 w-4" />} label={t("manage_students")} />
        <QuickLink to="/qrcodes" icon={<QrCode className="h-4 w-4" />} label={t("nav_qrcodes")} />
        <QuickLink to="/sessions" icon={<FileBarChart className="h-4 w-4" />} label={t("sessions_exports")} />
      </div>
    </div>
  );
}

// ============== Sections ==============

function MissedSection({
  missed, onVisited, onVisitAll,
}: {
  missed: Array<{ person: Student; stats: { consecutiveAbsent: number; monthAbsent: number; totalEligible: number }; lastAbsentAt: number }>;
  onVisited: (id: string) => void;
  onVisitAll: (ids: string[]) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const visible = open ? missed : missed.slice(0, 5);

  function exportExcel() {
    const rows = missed.map((m, i) => ({
      "#": i + 1,
      "الاسم": m.person.name,
      "الرقم": m.person.id,
      "المرحلة": m.person.stage,
      "المستوى": m.person.level || "",
      "الهاتف": m.person.phone || "",
      "العنوان": m.person.address || "",
      "الخادم المسؤول": m.person.servant || "",
      "تاريخ الميلاد": m.person.birthDate || "",
      "غياب متواصل": m.stats.consecutiveAbsent,
    }));
    downloadListExcel("قائمة الافتقاد", rows, `missed-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }
  function exportPdf() {
    generatePdf(
      "قائمة الافتقاد",
      `${new Date().toLocaleDateString()} — ${missed.length} مخدوم`,
      [{
        title: "غياب جمعتين متتاليتين أو أكثر",
        headers: ["#", "الاسم", "الرقم", "المرحلة", "الهاتف", "الخادم", "غياب"],
        rows: missed.map((m, i) => [
          i + 1, m.person.name, m.person.id, m.person.stage,
          m.person.phone || "", m.person.servant || "", m.stats.consecutiveAbsent,
        ]),
      }],
      `missed-${new Date().toISOString().slice(0, 10)}.pdf`,
    );
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="mb-2 flex items-center gap-2">
        <AlertCircle className="h-4 w-4 text-amber-500" />
        <h2 className="text-sm font-semibold">{t("missed_list")}</h2>
        <span className="ms-auto text-xs font-semibold tabular-nums text-muted-foreground">{missed.length}</span>
      </div>
      {missed.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("no_missed")}</p>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap gap-2">
            <button onClick={exportExcel} className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-accent">
              <FileSpreadsheet className="h-3.5 w-3.5" /> {t("export_excel")}
            </button>
            <button onClick={exportPdf} className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-accent">
              <FileText className="h-3.5 w-3.5" /> {t("export_pdf")}
            </button>
            <button
              onClick={() => onVisitAll(visible.map((m) => m.person.id))}
              className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-green-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-700"
            >
              <Check className="h-3.5 w-3.5" /> {t("visit_all")}
            </button>
          </div>
          <ul className="divide-y divide-border">
            {visible.map(({ person, stats }) => (
              <li key={person.id} className="space-y-1 py-2.5 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{person.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {person.stage}{person.level ? ` · ${person.level}` : ""} · #{person.id}
                    </p>
                    {person.phone && <p className="text-xs text-muted-foreground">📞 {person.phone}</p>}
                    {person.address && <p className="text-xs text-muted-foreground">🏠 {person.address}</p>}
                    {person.servant && <p className="text-xs text-muted-foreground">👤 {person.servant}</p>}
                    {person.birthDate && <p className="text-xs text-muted-foreground">🎂 {person.birthDate}</p>}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                      غاب {stats.consecutiveAbsent}
                    </span>
                    <button
                      onClick={() => onVisited(person.id)}
                      className="flex items-center gap-1 rounded-lg bg-green-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-green-700"
                    >
                      <Check className="h-3 w-3" /> {t("visited")}
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          {missed.length > 5 && (
            <button
              onClick={() => setOpen(!open)}
              className="mt-2 flex w-full items-center justify-center gap-1 rounded-lg border border-border py-1.5 text-xs font-medium hover:bg-accent"
            >
              {open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              {open ? t("show_less") : `${t("show_more")} (${missed.length - 5})`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

function BirthdaysSection({ birthdays }: { birthdays: Student[] }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const visible = open ? birthdays : birthdays.slice(0, 5);

  function exportExcel() {
    const rows = birthdays.map((s, i) => ({
      "#": i + 1, "الاسم": s.name, "الرقم": s.id, "المرحلة": s.stage,
      "تاريخ الميلاد": s.birthDate || "", "الهاتف": s.phone || "",
      "الخادم المسؤول": s.servant || "",
    }));
    downloadListExcel("مواليد الشهر", rows, `birthdays-${new Date().toISOString().slice(0, 7)}.xlsx`);
  }
  function exportPdf() {
    generatePdf(
      "مواليد الشهر",
      `${new Date().toLocaleDateString()} — ${birthdays.length} مخدوم`,
      [{
        title: "أعياد الميلاد",
        headers: ["#", "الاسم", "الرقم", "المرحلة", "تاريخ الميلاد", "الهاتف", "الخادم المسؤول"],
        rows: birthdays.map((s, i) => [
          i + 1, s.name, s.id, s.stage, s.birthDate || "", s.phone || "", s.servant || "",
        ]),
      }],
      `birthdays-${new Date().toISOString().slice(0, 7)}.pdf`,
    );
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="mb-2 flex items-center gap-2">
        <Cake className="h-4 w-4 text-pink-500" />
        <h2 className="text-sm font-semibold">{t("birthdays_this_month")}</h2>
        <span className="ms-auto text-xs font-semibold tabular-nums text-muted-foreground">{birthdays.length}</span>
      </div>
      {birthdays.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("no_birthdays")}</p>
      ) : (
        <>
          <div className="mb-3 flex gap-2">
            <button onClick={exportExcel} className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-accent">
              <FileSpreadsheet className="h-3.5 w-3.5" /> {t("export_excel")}
            </button>
            <button onClick={exportPdf} className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-accent">
              <FileText className="h-3.5 w-3.5" /> {t("export_pdf")}
            </button>
          </div>
          <ul className="divide-y divide-border">
            {visible.map((s) => (
              <li key={s.id} className="flex items-center justify-between py-2 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium">{s.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {s.stage}{s.phone ? ` · 📞 ${s.phone}` : ""}
                  </p>
                  {s.servant && (
                    <p className="truncate text-xs text-muted-foreground">👤 {s.servant}</p>
                  )}
                </div>
                <span className="shrink-0 text-xs text-muted-foreground">{s.birthDate}</span>
              </li>
            ))}
          </ul>
          {birthdays.length > 5 && (
            <button onClick={() => setOpen(!open)} className="mt-2 flex w-full items-center justify-center gap-1 rounded-lg border border-border py-1.5 text-xs font-medium hover:bg-accent">
              {open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              {open ? t("show_less") : `${t("show_more")} (${birthdays.length - 5})`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

function RegularsSection({
  regulars,
  onHonored,
}: {
  regulars: Array<RegularEntry<Student>>;
  onHonored: (at: number) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const mKey = monthKey(new Date());
  const sameMonth = regulars.filter((r) => r.counted.every((c) => c.monthKey === mKey));
  const crossMonth = regulars.filter((r) => !r.counted.every((c) => c.monthKey === mKey));
  const groups = [
    ...(sameMonth.length ? [{ title: t("reg_same_month"), icon: "🟢", rows: sameMonth }] : []),
    ...(crossMonth.length ? [{ title: t("reg_cross_month"), icon: "🟡", rows: crossMonth }] : []),
  ];

  function note(r: RegularEntry<Student>) {
    const m = new Map<string, number>();
    for (const c of r.counted) {
      const label = new Date(c.startedAt).toLocaleDateString("ar-EG", { month: "long" });
      m.set(label, (m.get(label) ?? 0) + 1);
    }
    return Array.from(m.entries()).map(([month, n]) => `${n} ${month}`).join(" + ");
  }

  async function honorAll() {
    if (!confirm(t("honor_confirm"))) return;
    const at = Date.now();
    try { await setRegularsHonored(at); } catch { /* offline: local only */ }
    toast.success(t("honored_toast"));
    onHonored(at);
  }

  function exportExcel() {
    const rows = regulars.map((r, i) => ({
      "#": i + 1, "الاسم": r.person.name, "الرقم": r.person.id,
      "المرحلة": r.person.stage, "المستوى": r.person.level || "",
      "الهاتف": r.person.phone || "", "الخادم": r.person.servant || "",
      "حضور متواصل": r.streak,
      "التقسيمة": note(r),
    }));
    downloadListExcel("المنتظمون", rows, `regulars-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }
  function exportPdf() {
    generatePdf(
      "قائمة المنتظمين",
      `${new Date().toLocaleDateString()} — ${regulars.length} مخدوم — للمكافأة`,
      [{
        title: "4 جمعات متتالية أو أكثر",
        headers: ["#", "الاسم", "الرقم", "المرحلة", "المستوى", "الخادم", "حضور متواصل", "التقسيمة"],
        rows: regulars.map((r, i) => [
          i + 1, r.person.name, r.person.id, r.person.stage,
          r.person.level || "", r.person.servant || "", r.streak, note(r),
        ]),
      }],
      `regulars-${new Date().toISOString().slice(0, 10)}.pdf`,
    );
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="mb-2 flex items-center gap-2">
        <CheckCircle2 className="h-4 w-4 text-green-500" />
        <h2 className="text-sm font-semibold">{t("regulars_list")}</h2>
        <span className="ms-auto text-xs font-semibold tabular-nums text-muted-foreground">{regulars.length}</span>
      </div>
      {regulars.length > 0 && (
        <button onClick={honorAll} className="mb-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-500/15 px-3 py-2 text-xs font-bold text-amber-700 transition-colors hover:bg-amber-500/25 dark:text-amber-300">
          <Gift className="h-4 w-4" /> {t("honor_all_btn")}
        </button>
      )}
      {regulars.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("no_regulars")}</p>
      ) : (
        <>
          <div className="mb-3 flex gap-2">
            <button onClick={exportExcel} className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-accent">
              <FileSpreadsheet className="h-3.5 w-3.5" /> {t("export_excel")}
            </button>
            <button onClick={exportPdf} className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-accent">
              <FileText className="h-3.5 w-3.5" /> {t("export_pdf")}
            </button>
          </div>
          {groups.map((g) => (
            <div key={g.title} className="mt-2">
              <p className="mb-1 text-xs font-semibold text-muted-foreground">
                {g.icon} {g.title} ({g.rows.length})
              </p>
              <ul className="divide-y divide-border rounded-lg border border-border">
                {(open ? g.rows : g.rows.slice(0, 5)).map((r) => (
                  <li key={r.person.id} className="flex items-center justify-between py-2 text-sm">
                    <div>
                      <p className="font-medium">{r.person.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {r.person.stage}{r.person.level ? ` · ${r.person.level}` : ""}
                      </p>
                      {crossMonth.includes(r) && (
                        <p className="text-[10px] text-muted-foreground">
                          ({t("split_note")}: {note(r)})
                        </p>
                      )}
                    </div>
                    <span className="rounded-full bg-green-500/15 px-2 py-0.5 text-[10px] font-semibold text-green-700 dark:text-green-300">
                      {r.streak} متتالية
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {regulars.length > 5 && (
            <button onClick={() => setOpen(!open)} className="mt-2 flex w-full items-center justify-center gap-1 rounded-lg border border-border py-1.5 text-xs font-medium hover:bg-accent">
              {open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              {open ? t("show_less") : `${t("show_more")} (${regulars.length - 5})`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

function Stat({
  label, value, tone = "primary", icon,
}: { label: string; value: number; tone?: "primary" | "ok" | "warn" | "accent"; icon?: React.ReactNode }) {
  const toneCls = {
    primary: "text-primary",
    ok: "text-green-600 dark:text-green-400",
    warn: "text-amber-600 dark:text-amber-400",
    accent: "text-pink-600 dark:text-pink-400",
  }[tone];
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className={`flex items-center gap-1.5 ${toneCls}`}>
        {icon}
        <p className="text-2xl font-bold tabular-nums">{value}</p>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{label}</p>
    </div>
  );
}

function QuickLink({ to, icon, label }: { to: string; icon: React.ReactNode; label: string }) {
  return (
    <Link
      to={to}
      className="flex flex-col items-center gap-1 rounded-2xl border border-border bg-card p-3 text-center text-xs font-medium hover:bg-accent"
    >
      <span className="text-primary">{icon}</span>
      {label}
    </Link>
  );
}
