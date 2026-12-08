import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { listPoints, totals, rankOf, denseRanks, rankLabel } from "@/lib/youth";
import { RollingNumber, starShower } from "@/components/fx";

export const Route = createFileRoute("/honor")({
  head: () => ({
    meta: [
      { title: "لوحة الشرف 👑 — خدمة شباب" },
      { name: "description", content: "شاشة العرض الحية للوحة شرف خدمة الشباب." },
      { property: "og:title", content: "لوحة الشرف 👑 — خدمة شباب" },
      { property: "og:description", content: "المتصدرون بالتيجان والأسماء المتحركة." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Honor,
});

const CACHE = "honor_cache";

function Honor() {
  const [rows, setRows] = useState<{ id: string; name: string; total: number }[]>([]);
  useEffect(() => {
    try { setRows(JSON.parse(localStorage.getItem(CACHE) || "[]")); } catch { /* */ }
    const load = () => listPoints().then((p) => {
      const all = totals(p);
      const rk = denseRanks(all);
      const t = all.filter((r) => (rk.get(r.id)?.rank ?? 99) <= 10);
      setRows(t); localStorage.setItem(CACHE, JSON.stringify(t));
    }).catch(() => {});
    load(); setTimeout(() => starShower(40), 600);
    const i = setInterval(load, 30000);
    return () => clearInterval(i);
  }, []);
  const ranks = useMemo(() => denseRanks(rows), [rows]);
  const crowns = ["👑", "🥈", "🥉"];
  return (
    <div dir="rtl" className="fixed inset-0 overflow-auto bg-gradient-to-b from-background via-card to-background p-6"
      onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}>
      <Link to="/youth" className="absolute end-4 top-4 text-sm text-muted-foreground">✕</Link>
      <h1 className="animate-rise-in mb-8 text-center text-4xl font-black text-primary">👑 لوحة الشرف</h1>
      <div className="mx-auto max-w-xl space-y-3">
        {rows.length === 0 && <p className="text-center text-muted-foreground">لا توجد نقاط بعد</p>}
        {rows.map((r, i) => {
          const rk = ranks.get(r.id); const n = rk?.rank ?? 99; const top = n <= 3;
          return (
          <div key={r.id} style={{ animationDelay: `${i * 0.15}s` }}
            className={`animate-rise-in flex items-center gap-4 rounded-2xl border p-4 shadow-lg ${top ? "border-primary bg-primary/10" : "border-border bg-card"}`}>
            <span className={`text-4xl ${top ? "animate-soft-pulse" : ""}`}>{crowns[n - 1] ?? `#${n}`}</span>
            <div className="flex-1">
              <div className={`font-bold ${n === 1 ? "text-2xl" : "text-lg"}`}>{r.name}</div>
              <div className="text-xs text-muted-foreground">{rankLabel(rk)} · {rankOf(r.total)}</div>
            </div>
            <div className="text-3xl font-black text-primary"><RollingNumber value={r.total} /></div>
          </div>
          );
        })}
      </div>
      <p className="mt-8 text-center text-xs text-muted-foreground">اضغط لملء الشاشة</p>
    </div>
  );
}
