import { useState } from "react";
import { toast } from "sonner";
import { PORTALS } from "@/lib/portals";
import { loadStudents, plan, saveBackup, apply, restoreLastBackup, type Move, type Row } from "@/lib/promotion";

const PHRASE = "أوافق على الترحيل السنوي";
const nameOf = (id: string) => PORTALS.find((p) => p.id === id)?.nameAr ?? id;

export function PromotionPanel() {
  const [stage, setStage] = useState<"idle" | "loading" | "preview" | "running" | "done">("idle");
  const [moves, setMoves] = useState<Move[]>([]);
  const [unknown, setUnknown] = useState<Row[]>([]);
  const [all, setAll] = useState<Row[]>([]);
  const [girls, setGirls] = useState<Set<string>>(new Set());
  const [txt, setTxt] = useState("");
  const [prog, setProg] = useState(0);

  const preview = async () => {
    setStage("loading");
    try { const r = await loadStudents(); const p = plan(r); setAll(r); setMoves(p.moves); setUnknown(p.unknown); setStage("preview"); }
    catch { toast.error("محتاج إنترنت للمعاينة"); setStage("idle"); }
  };
  const run = async () => {
    setStage("running");
    try {
      await saveBackup(all);
      toast.success("اتعملت نسخة احتياطية واتنزلت على جهازك");
      await apply(moves, girls, setProg);
      setStage("done"); toast.success("تم الترحيل السنوي بنجاح");
    } catch (e: any) { toast.error("حصل خطأ: " + (e?.message ?? "")); setStage("preview"); }
  };
  const restore = async () => {
    if (!confirm("استعادة البيانات زي ما كانت قبل الترحيل؟")) return;
    try { await restoreLastBackup(); toast.success("تمت الاستعادة"); setStage("idle"); }
    catch { toast.error("مفيش نسخة احتياطية أو مفيش إنترنت"); }
  };

  const groups = new Map<string, Move[]>();
  for (const m of moves) { const k = `${m.row.portal_id}→${m.toPortal}|${m.toLabel}`; groups.set(k, [...(groups.get(k) ?? []), m]); }

  return (
    <div className="rounded-xl border bg-muted/40 p-3">
      <div className="mb-2 text-xs font-semibold text-muted-foreground">🎓 الترحيل السنوي للعام الجديد</div>
      {stage === "idle" && (
        <div className="space-y-2">
          <button onClick={preview} className="w-full rounded-md bg-primary py-2 text-xs font-medium text-primary-foreground">معاينة الترحيل</button>
          <button onClick={restore} className="w-full rounded-md border py-1.5 text-[11px]">استعادة آخر نسخة احتياطية</button>
        </div>
      )}
      {stage === "loading" && <p className="text-xs">…جاري تحميل المخدومين</p>}
      {(stage === "preview" || stage === "running") && (
        <div className="space-y-2 text-xs">
          <p>سيتم ترحيل <b>{moves.length}</b> مخدوم.</p>
          {[...groups.entries()].map(([k, list]) => {
            const m = list[0];
            return (
              <details key={k} className="rounded-md border bg-card p-2">
                <summary className="cursor-pointer">
                  {nameOf(m.row.portal_id)} ← {m.toPortal !== m.row.portal_id ? nameOf(m.toPortal) : "نفس البورتال"} · {m.toLabel} (<b>{list.length}</b>)
                </summary>
                <ul className="mt-1 space-y-1">
                  {list.map((x) => (
                    <li key={x.row.record_id} className="flex items-center justify-between">
                      <span>{x.name}</span>
                      {x.split && (
                        <label className="flex items-center gap-1 text-[11px]">
                          <input type="checkbox" checked={girls.has(x.row.record_id)} onChange={(e) => { const s = new Set(girls); e.target.checked ? s.add(x.row.record_id) : s.delete(x.row.record_id); setGirls(s); }} />
                          بنت
                        </label>
                      )}
                    </li>
                  ))}
                </ul>
              </details>
            );
          })}
          {unknown.length > 0 && (
            <details className="rounded-md border border-amber-400/50 bg-card p-2">
              <summary>⚠️ {unknown.length} مخدوم صفهم مش واضح (مش هيتنقلوا)</summary>
              <ul className="mt-1">{unknown.map((u) => <li key={u.record_id}>{u.payload.name} — {nameOf(u.portal_id)} ({u.payload.level || u.payload.stage || "بدون صف"})</li>)}</ul>
            </details>
          )}
          <p className="text-[11px] text-muted-foreground">هيتعمل نسخة احتياطية تلقائياً قبل الترحيل. اكتب: <b>{PHRASE}</b></p>
          <input value={txt} onChange={(e) => setTxt(e.target.value)} className="w-full rounded-md border bg-background px-2 py-1.5" />
          {stage === "running" && <div className="h-2 overflow-hidden rounded bg-muted"><div className="h-full bg-primary" style={{ width: `${(prog / Math.max(1, moves.length)) * 100}%` }} /></div>}
          {stage === "running" && <p>تم ترحيل {prog} من {moves.length}</p>}
          <div className="flex gap-2">
            <button disabled={txt.trim() !== PHRASE || stage === "running" || !moves.length} onClick={run} className="flex-1 rounded-md bg-destructive py-2 font-medium text-destructive-foreground disabled:opacity-40">تنفيذ الترحيل</button>
            <button disabled={stage === "running"} onClick={() => { setStage("idle"); setTxt(""); }} className="rounded-md border px-3">إلغاء</button>
          </div>
        </div>
      )}
      {stage === "done" && (
        <div className="space-y-2 text-xs">
          <p className="font-semibold text-primary">✅ تم ترحيل {prog} مخدوم بنجاح</p>
          <button onClick={restore} className="w-full rounded-md border py-1.5">تراجع واستعادة النسخة الاحتياطية</button>
        </div>
      )}
    </div>
  );
}
