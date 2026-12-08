import * as XLSX from "xlsx";
import type { Session, Scan, Student, Servant, Activity, ActivityScan } from "./db";
import {
  scansBySessionMap,
  fridaySessions,
  computePersonStats,
} from "./attendance-stats";

function fmtTime(ts: number) { return new Date(ts).toLocaleString(); }
function fmtDate(ts: number) { return new Date(ts).toLocaleDateString(); }
function fmtTimeOnly(ts: number) { return new Date(ts).toLocaleTimeString(); }
function safeFileName(s: string) {
  return s.replace(/[^a-z0-9-_\s\u0600-\u06FF]/gi, "_").trim() || "session";
}

// ============================================================
// PER-SESSION EXCEL
//
// STUDENTS:
//   Sheet 1: ملخص (summary)
//   Sheet 2: الحاضرون (sorted by stage, then name)
//   Sheet 3: الغائبون (sorted by stage, then name)
//   Columns in Sheets 2 & 3: الرقم | الاسم | المرحلة | الحالة | حضور متواصل | غياب متواصل
//
// SERVANTS (simplified per user request):
//   Sheet 1: الحاضرون — الرقم | الاسم | حضور متواصل | غياب متواصل
//   Sheet 2: الغائبون — same columns
// ============================================================
export function downloadSessionExcel(
  session: Session,
  scans: Scan[],
  roster: Student[] | Servant[],
  allSessions: Session[] = [session],
  allScans: Scan[] = scans,
  opts?: { silent?: boolean },
) {
  const kind: "students" | "servants" =
    (session.kind ?? "students") as "students" | "servants";
  const fridays = fridaySessions(allSessions, kind);
  const sbs = scansBySessionMap(allScans);
  const presentSet = new Set(scans.map((s) => s.studentId));
  // A scan recorded after the session was closed on some device is still real
  // attendance, so it counts; it is flagged so nobody has to guess.
  const closedAt = Number(session.endedAt ?? 0);
  const lateIds = new Set(
    scans.filter((s) => closedAt && Number(s.scannedAt) > closedAt).map((s) => s.studentId),
  );

  const stageRoster = session.stage
    ? roster.filter((r) => ("stage" in r ? r.stage : "") === session.stage)
    : roster.slice();

  // Sort by stage then name
  const sortByStageName = (a: Student | Servant, b: Student | Servant) => {
    const sa = ("stage" in a ? a.stage : "") || "—";
    const sb = ("stage" in b ? b.stage : "") || "—";
    const c = sa.localeCompare(sb, "ar");
    return c !== 0 ? c : a.name.localeCompare(b.name, "ar");
  };

  const present = stageRoster.filter((r) => presentSet.has(r.id)).sort(sortByStageName);
  const absent = stageRoster.filter((r) => !presentSet.has(r.id)).sort(sortByStageName);

  const wb = XLSX.utils.book_new();

  if (kind === "students") {
    // Sheet 1 — Summary
    const pct = stageRoster.length
      ? ((present.length / stageRoster.length) * 100).toFixed(1) + "%"
      : "—";
    const summary = [
      { "الحقل": "اسم الجلسة", "القيمة": session.name },
      { "الحقل": "المرحلة", "القيمة": session.stage || "(الكل)" },
      { "الحقل": "التاريخ", "القيمة": fmtDate(session.startedAt) },
      { "الحقل": "وقت البدء", "القيمة": fmtTimeOnly(session.startedAt) },
      { "الحقل": "وقت الانتهاء", "القيمة": session.endedAt ? fmtTimeOnly(session.endedAt) : "(جارية)" },
      { "الحقل": "إجمالي", "القيمة": stageRoster.length },
      { "الحقل": "الحاضرون", "القيمة": present.length },
      { "الحقل": "الغائبون", "القيمة": absent.length },
      { "الحقل": "نسبة الحضور", "القيمة": pct },
      { "الحقل": "سُجّل بعد إغلاق الجلسة", "القيمة": lateIds.size },
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summary), "ملخص");
  }

  const buildRow = (r: Student | Servant, i: number, status: string) => {
    const stats = computePersonStats(
      r.id,
      "stage" in r ? r.stage : "",
      session.monthKey,
      fridays,
      sbs,
      r.dismissedFromMissedAt,
    );
    if (kind === "students") {
      return {
        "#": i + 1,
        "الرقم": r.id,
        "الاسم": r.name,
        "المرحلة": ("stage" in r ? r.stage : "") || "—",
        "الحالة": status,
        "تسجيل متأخر": lateIds.has(r.id) ? "نعم" : "",
        "حضور متواصل": stats.consecutivePresent,
        "غياب متواصل": stats.consecutiveAbsent,
      };
    }
    return {
      "#": i + 1,
      "الرقم": r.id,
      "الاسم": r.name,
      "الحالة": status,
      "حضور متواصل": stats.consecutivePresent,
      "غياب متواصل": stats.consecutiveAbsent,
    };
  };

  const presentRows = present.map((r, i) => buildRow(r, i, "✓ حاضر"));
  const absentRows = absent.map((r, i) => buildRow(r, i, "✗ غائب"));

  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(presentRows), "الحاضرون");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(absentRows), "الغائبون");

  const date = new Date(session.startedAt).toISOString().slice(0, 10);
  const fileName = `${date}_${safeFileName(session.name)}.xlsx`;
  if (!opts?.silent) XLSX.writeFile(wb, fileName);
  const out = XLSX.write(wb, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
  const blob = new Blob([out], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  return blob;
}

/** Builds + backs up a session report without downloading it (auto backup on session end). */
export function backupSessionExcel(
  session: Session,
  scans: Scan[],
  roster: Student[] | Servant[],
  allSessions: Session[] = [session],
  allScans: Scan[] = scans,
) {
  return downloadSessionExcel(session, scans, roster, allSessions, allScans, { silent: true });
}

// ----------------------------- Template ---------------------------------
export function downloadStudentsTemplate() {
  const data = [
    { id: "S001", name: "أحمد علي", stage: "الإعدادي", level: "الصف الأول", phone: "01000000000", address: "—", birthDate: "2012-03-15", servant: "أ. مينا" },
    { id: "S002", name: "سارة محمود", stage: "الإعدادي", level: "الصف الثاني", phone: "01100000000", address: "—", birthDate: "2011-06-22", servant: "أ. مريم" },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), "Students");
  XLSX.writeFile(wb, "students_template.xlsx");
}

export function downloadServantsTemplate() {
  const data = [
    { id: "SV001", name: "أ. مينا", stage: "الإعدادي", role: "خادم", phone: "01000000000", address: "—", birthDate: "1990-01-15" },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), "Servants");
  XLSX.writeFile(wb, "servants_template.xlsx");
}

// ----------------------------- Monthly Report --------------------------
export function downloadMonthlyExcel(
  monthKey: string,
  allSessions: Session[],
  allScans: Scan[],
  roster: Student[],
) {
  const monthSessions = allSessions
    .filter((s) => s.monthKey === monthKey && !s.exceptional && (s.kind ?? "students") === "students")
    .sort((a, b) => a.startedAt - b.startedAt);
  const sbs = scansBySessionMap(allScans);
  const sorted = roster.slice().sort((a, b) => {
    const c = (a.stage || "").localeCompare(b.stage || "", "ar");
    if (c !== 0) return c;
    const l = (a.level || "").localeCompare(b.level || "", "ar");
    if (l !== 0) return l;
    return a.name.localeCompare(b.name, "ar");
  });
  const rows = sorted.map((r, i) => {
    const row: Record<string, string | number> = {
      "#": i + 1,
      "المرحلة": r.stage || "",
      "المستوى": r.level || "",
      "الرقم": r.id,
      "الاسم": r.name,
      "الخادم المسؤول": r.servant || "",
      "الهاتف": r.phone || "",
    };
    let present = 0;
    monthSessions.forEach((sess, idx) => {
      const ok = sbs.get(sess.id)?.has(r.id) ?? false;
      row[`جلسة ${idx + 1}`] = ok ? "✓" : "✗";
      if (ok) present++;
    });
    const absent = monthSessions.length - present;
    row["نسبة الحضور"] = monthSessions.length
      ? `${((present / monthSessions.length) * 100).toFixed(0)}%`
      : "—";
    row["ملاحظة"] = absent >= 2 ? `يحتاج افتقاد (${absent})` : (absent === 1 ? "غياب 1" : "منتظم");
    return row;
  });
  const summary = [
    { Field: "الشهر", Value: monthKey },
    { Field: "عدد الجمع المحسوبة", Value: monthSessions.length },
    { Field: "عدد المخدومين", Value: roster.length },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summary), "ملخص");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "حضور الشهر");
  XLSX.writeFile(wb, `report-${monthKey}.xlsx`);
}

// ----------------------------- Simple list export ----------------------
export function downloadListExcel(
  title: string,
  rows: Array<Record<string, string | number>>,
  fileName: string,
) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), title.slice(0, 28));
  XLSX.writeFile(wb, fileName);
  const out = XLSX.write(wb, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
  const blob = new Blob([out], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  return blob;
}

// ----------------------------- Activity Export -------------------------
export function downloadActivityExcel(
  activity: Activity,
  scans: ActivityScan[],
  roster: Student[],
  servants: Servant[],
) {
  const presentIds = new Set(scans.map((s) => s.personId));
  const allPeople: Array<{ id: string; name: string; stage: string; kind: string; phone?: string }> = [
    ...roster.map((r) => ({ id: r.id, name: r.name, stage: r.stage, kind: "مخدوم", phone: r.phone })),
    ...servants.map((r) => ({ id: r.id, name: r.name, stage: r.stage ?? "", kind: "خادم", phone: r.phone })),
  ];
  const summary = [
    { Field: "النشاط", Value: activity.name },
    { Field: "التاريخ", Value: fmtDate(activity.date) },
    { Field: "الحضور", Value: scans.length },
  ];
  const presentRows = scans.map((s, i) => ({
    "#": i + 1,
    "النوع": s.kind === "servants" ? "خادم" : "مخدوم",
    "الرقم": s.personId,
    "الاسم": s.personName,
    "المرحلة": s.stage,
    "وقت المسح": fmtTimeOnly(s.scannedAt),
  }));
  const absentRows = allPeople
    .filter((p) => !presentIds.has(p.id))
    .map((p, i) => ({
      "#": i + 1,
      "النوع": p.kind,
      "الرقم": p.id,
      "الاسم": p.name,
      "المرحلة": p.stage,
      "الهاتف": p.phone || "",
    }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summary), "ملخص");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(presentRows), "الحضور");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(absentRows), "الغياب");
  const date = new Date(activity.date).toISOString().slice(0, 10);
  XLSX.writeFile(wb, `activity_${date}_${safeFileName(activity.name)}.xlsx`);
}

export function downloadArchiveExcel(
  monthKey: string,
  sessions: Session[],
  scans: Scan[],
  roster: Student[],
) {
  downloadMonthlyExcel(monthKey, sessions, scans, roster);
}

export { fmtTime, fmtDate, fmtTimeOnly };
