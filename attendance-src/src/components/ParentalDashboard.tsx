import { useEffect, useMemo, useState } from "react";
import { portalDb } from "@/lib/portal-client";
import { PORTALS, STAGE_PORTALS, clearActivePortal, type PortalId } from "@/lib/portals";
import { RollingNumber } from "./fx";

type Row = { portal_id: string; store: string; payload: any };
const CACHE = "parental_cache_v1";
const WEEK = 7 * 864e5;

async function loadAll(): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await (portalDb().from("portal_data") as any)
      .select("portal_id,store,payload").in("portal_id", STAGE_PORTALS)
      .in("store", ["students", "servants", "sessions", "scans"]).eq("deleted", false).range(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export function ParentalDashboard() {
  const [rows, setRows] = useState<Row[]>([]);
  const [state, setState] = useState<"loading" | "ok" | "offline">("loading");
  useEffect(() => {
    try { setRows(JSON.parse(localStorage.getItem(CACHE) || "[]")); } catch { /* */ }
    const load = (onErr?: () => void) =>
      loadAll().then((r) => { setRows(r); setState("ok"); try { localStorage.setItem(CACHE, JSON.stringify(r)); } catch { /* quota */ } })
        .catch(() => { if (onErr) onErr(); });
    load(() => setState("offline"));
    // Reload silently when fresh data arrives from another device
    const h = () => load();
    window.addEventListener("sync-applied", h);
    return () => window.removeEventListener("sync-applied", h);
  }, []);

  const stats = useMemo(() => {
    const by = (p: string, s: string) => rows.filter((r) => r.portal_id === p && r.store === s).map((r) => r.payload);
    const now = Date.now();
    const per = STAGE_PORTALS.map((p) => {
      const students = by(p, "students"), servants = by(p, "servants");
      const sessions = by(p, "sessions").sort((a, b) => b.startedAt - a.startedAt);
      const scans = by(p, "scans");
      const stSess = sessions.filter((s) => s.kind !== "servants");
      const svSess = sessions.filter((s) => s.kind === "servants");
      const att = (sid: string) => new Set(scans.filter((x) => x.sessionId === sid).map((x) => x.studentId));
      const last = stSess[0];
      const lastPct = last && students.length ? Math.round((att(last.id).size / students.length) * 100) : 0;
      const month = stSess.filter((s) => now - s.startedAt < 30 * 864e5);
      const monthPct = month.length && students.length
        ? Math.round(month.reduce((a, s) => a + att(s.id).size, 0) / (month.length * students.length) * 100) : 0;
      const recent3 = stSess.slice(0, 3).map((s) => att(s.id));
      const missed = recent3.length === 3 ? students.filter((st) => recent3.every((set) => !set.has(st.id))) : [];
      const svWeeks = svSess.filter((s) => now - s.startedAt < 4 * WEEK);
      const svRows = servants.map((sv) => {
        const weeks = svWeeks.map((s) => att(s.id).has(sv.id));
        const absentStreak = (() => { let n = 0; for (const w of weeks) { if (w) break; n++; } return n; })();
        return { name: sv.name, weeks, absentStreak };
      });
      return { p, def: PORTALS.find((x) => x.id === p)!, students: students.length, lastPct, monthPct, missed, svRows, svWeeks };
    });
    const total = per.reduce((a, x) => a + x.students, 0);
    const withData = per.filter((x) => x.students);
    const avgLast = withData.length ? Math.round(withData.reduce((a, x) => a + x.lastPct, 0) / withData.length) : 0;
    const avgMonth = withData.length ? Math.round(withData.reduce((a, x) => a + x.monthPct, 0) / withData.length) : 0;
    return { per, total, avgLast, avgMonth };
  }, [rows]);

  return (
    <div dir="rtl" className="mx-auto max-w-5xl space-y-6 px-4 pb-16 pt-16">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">⛪ الرعاية الأبوية — لوحة الإحصائيات</h1>
        <button onClick={clearActivePortal} className="rounded-full bg-muted px-4 py-2 text-sm">خروج</button>
      </div>
      {state === "loading" && <p className="text-sm text-muted-foreground">جارٍ التحميل…</p>}
      {state === "offline" && <p className="text-sm text-muted-foreground">بدون إنترنت — تُعرض آخر بيانات محفوظة.</p>}
      <div className="grid grid-cols-3 gap-3">
        {[["إجمالي المخدومين", stats.total, ""], ["حضور آخر جمعة", stats.avgLast, "%"], ["متوسط الشهر", stats.avgMonth, "%"]].map(([l, v, u]) => (
          <div key={l as string} className="animate-rise-in rounded-2xl border border-border bg-card p-4 text-center">
            <div className="text-3xl font-black text-primary"><RollingNumber value={v as number} />{u}</div>
            <div className="text-xs text-muted-foreground">{l}</div>
          </div>
        ))}
      </div>

      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="mb-3 font-bold">مقارنة نسب الحضور بين المراحل (آخر جمعة)</h2>
        <div className="space-y-2">
          {stats.per.map((x) => (
            <div key={x.p} className="flex items-center gap-2 text-sm">
              <span className="w-40 shrink-0 truncate">{x.def.emoji} {x.def.nameAr}</span>
              <div className="h-4 flex-1 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary transition-all duration-700" style={{ width: `${x.lastPct}%` }} />
              </div>
              <span className="w-24 text-end tabular-nums">{x.lastPct}% · {x.students}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="mb-3 font-bold">تقرير حضور الخدام (آخر 4 أسابيع)</h2>
        {stats.per.map((x) => x.svRows.length > 0 && (
          <div key={x.p} className="mb-4">
            <h3 className="mb-1 text-sm font-bold">{x.def.emoji} {x.def.nameAr}</h3>
            <table className="w-full text-sm">
              <tbody>
                {x.svRows.map((r) => (
                  <tr key={r.name} className={r.absentStreak >= 2 ? "text-destructive" : ""}>
                    <td className="py-0.5">{r.name}</td>
                    {r.weeks.map((w, i) => <td key={i} className="text-center">{w ? "✅" : "❌"}</td>)}
                    <td className="text-xs">{r.absentStreak >= 2 ? "⚠️ يحتاج افتقاد" : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {x.svWeeks.length === 0 && <p className="text-xs text-muted-foreground">لا توجد جلسات خدام مسجلة.</p>}
          </div>
        ))}
      </section>

      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="mb-3 font-bold">قائمة الافتقاد الحرجة (غياب آخر 3 جمعات)</h2>
        {stats.per.every((x) => x.missed.length === 0) && <p className="text-sm text-muted-foreground">لا يوجد حالياً.</p>}
        {stats.per.map((x) => x.missed.length > 0 && (
          <div key={x.p} className="mb-3">
            <h3 className="text-sm font-bold">{x.def.emoji} {x.def.nameAr} ({x.missed.length})</h3>
            <ul className="grid grid-cols-1 gap-1 text-sm sm:grid-cols-2">
              {x.missed.map((s: any) => <li key={s.id} className="rounded bg-muted px-2 py-1">{s.name} <span dir="ltr" className="text-muted-foreground">{s.phone ?? ""}</span></li>)}
            </ul>
          </div>
        ))}
      </section>
      <button onClick={() => window.print()} className="w-full rounded-xl bg-primary py-3 font-bold text-primary-foreground">🖨️ طباعة / حفظ PDF</button>
    </div>
  );
}

export type { PortalId };
