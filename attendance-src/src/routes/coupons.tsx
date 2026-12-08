import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { changeCoupons, adjustCouponsSilent, listStudents, type Student } from "@/lib/db";

export const Route = createFileRoute("/coupons")({
  head: () => ({
    meta: [
      { title: "الكوبونات — إدارة الخدمة" },
      { name: "description", content: "أرصدة كوبونات المخدومين، الإضافة والاستبدال بالهدايا والخصم الجماعي." },
      { property: "og:title", content: "الكوبونات — إدارة الخدمة" },
      { property: "og:description", content: "أرصدة كوبونات المخدومين والاستبدال بالهدايا." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CouponsPage,
});

type Mode = null | { kind: "add" | "redeem"; id?: string } | { kind: "bulk" };

function CouponsPage() {
  const [list, setList] = useState<Student[]>([]);
  const [q, setQ] = useState("");
  const [sortTop, setSortTop] = useState(true);
  const [mode, setMode] = useState<Mode>(null);
  const [open, setOpen] = useState<string | null>(null);

  const refresh = async () => setList(await listStudents());
  useEffect(() => {
    void refresh();
    const h = () => void refresh();
    window.addEventListener("sync-applied", h);
    window.addEventListener("portal-change", h);
    return () => { window.removeEventListener("sync-applied", h); window.removeEventListener("portal-change", h); };
  }, []);

  const silentRemove = async (s: Student) => {
    if ((s.coupons ?? 0) <= 0) return toast.error("لا يوجد كوبونات في رصيده");
    if (!confirm(`إزالة كوبون من رصيد ${s.name} بدون تسجيل عملية خصم؟`)) return;
    await adjustCouponsSilent(s.id, -1);
    toast.success("تم التصحيح بهدوء");
    void refresh();
  };

  const shown = useMemo(() => {
    const f = list.filter((s) => !q || s.name.includes(q) || (s.phone ?? "").includes(q));
    return f.sort((a, b) => sortTop ? (b.coupons ?? 0) - (a.coupons ?? 0) : a.name.localeCompare(b.name, "ar"));
  }, [list, q, sortTop]);
  const total = list.reduce((n, s) => n + (s.coupons ?? 0), 0);

  return (
    <div className="mx-auto max-w-xl space-y-4 px-4 pb-24 pt-16">
      <header>
        <h1 className="text-2xl font-bold">🎟️ الكوبونات</h1>
        <p className="text-xs text-muted-foreground">كوبون تلقائي مع كل حضور · إجمالي الكوبونات: {total}</p>
      </header>

      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => setMode({ kind: "redeem" })} className="rounded-2xl bg-primary p-3 text-sm font-bold text-primary-foreground">🎁 استبدال بهدية</button>
        <button onClick={() => setMode({ kind: "bulk" })} className="rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-sm font-bold text-destructive">🔻 خصم من الجميع</button>
      </div>

      <div className="flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث بالاسم أو الرقم" className="flex-1 rounded-xl border border-border bg-card px-3 py-2 text-sm" />
        <button onClick={() => setSortTop((v) => !v)} className="rounded-xl border border-border bg-card px-3 text-xs">{sortTop ? "الأكثر أولاً" : "أبجدي"}</button>
      </div>

      <ul className="space-y-2">
        {shown.map((s) => (
          <li key={s.id} className="rounded-2xl border border-border bg-card p-3">
            <div className="flex items-center gap-2">
              <button className="flex-1 text-start" onClick={() => setOpen(open === s.id ? null : s.id)}>
                <div className="text-sm font-semibold">{s.name}</div>
                <div className="text-[11px] text-muted-foreground">{s.stage}</div>
              </button>
              <span className="rounded-full bg-primary/10 px-3 py-1 text-sm font-bold text-primary">🎟️ {s.coupons ?? 0}</span>
              <button onClick={() => silentRemove(s)} className="h-8 w-8 rounded-full border border-border text-sm text-muted-foreground hover:bg-destructive/10 hover:text-destructive" aria-label="تصحيح: إزالة كوبون بدون تسجيل">−</button>
              <button onClick={() => setMode({ kind: "add", id: s.id })} className="h-8 w-8 rounded-full bg-primary text-primary-foreground" aria-label="إضافة كوبونات">+</button>
            </div>
            {open === s.id && (
              <ul className="mt-2 space-y-1 border-t border-border pt-2 text-xs">
                {(s.couponLog ?? []).length === 0 && <li className="text-muted-foreground">لا توجد حركات</li>}
                {(s.couponLog ?? []).map((l, i) => (
                  <li key={i} className="flex justify-between">
                    <span>{l.reason} · {new Date(l.at).toLocaleDateString("ar-EG")}</span>
                    <span className={l.delta > 0 ? "text-primary font-bold" : "text-destructive font-bold"}>{l.delta > 0 ? `+${l.delta}` : l.delta}</span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
        {shown.length === 0 && <li className="text-center text-sm text-muted-foreground">لا يوجد مخدومون</li>}
      </ul>

      {mode && <Dialog mode={mode} list={list} onClose={() => setMode(null)} onDone={() => { setMode(null); void refresh(); }} />}
    </div>
  );
}

function Dialog({ mode, list, onClose, onDone }: { mode: NonNullable<Mode>; list: Student[]; onClose: () => void; onDone: () => void }) {
  const [id, setId] = useState(mode.kind !== "bulk" ? mode.id ?? "" : "");
  const [q, setQ] = useState("");
  const [n, setN] = useState(1);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const picked = list.find((s) => s.id === id);
  const title = mode.kind === "add" ? "➕ إضافة كوبونات" : mode.kind === "redeem" ? "🎁 استبدال بهدية" : "🔻 خصم من الجميع";
  const matches = q ? list.filter((s) => s.name.includes(q)).slice(0, 6) : [];

  async function submit() {
    if (!n || n < 1) return toast.error("اكتب عدد صحيح");
    if (!reason.trim()) return toast.error(mode.kind === "redeem" ? "اكتب اسم الهدية" : "اكتب السبب");
    setBusy(true);
    try {
      if (mode.kind === "bulk") {
        if (!confirm(`خصم ${n} كوبون من كل المخدومين (${list.length})؟`)) { setBusy(false); return; }
        let c = 0;
        for (const s of list) if (await changeCoupons(s.id, -n, reason.trim())) c++;
        toast.success(`تم الخصم من ${c} مخدوم`);
      } else {
        if (!picked) { setBusy(false); return toast.error("اختار المخدوم"); }
        if (mode.kind === "redeem") {
          const bal = picked.coupons ?? 0;
          if (bal < n) { setBusy(false); return toast.error(`رصيد ${picked.name} غير كافٍ (معه ${bal} فقط)`); }
          await changeCoupons(picked.id, -n, `هدية: ${reason.trim()}`);
          toast.success("تم الاستبدال");
        } else {
          await changeCoupons(picked.id, n, reason.trim());
          toast.success("تمت الإضافة");
        }
      }
      onDone();
    } finally { setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-background/70 p-4 backdrop-blur" onClick={onClose}>
      <div className="w-full max-w-sm space-y-3 rounded-2xl border border-border bg-card p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="text-base font-bold">{title}</div>
        {mode.kind !== "bulk" && (
          picked ? (
            <div className="flex items-center justify-between rounded-xl bg-muted p-2 text-sm">
              <span>{picked.name} · 🎟️ {picked.coupons ?? 0}</span>
              {mode.kind === "redeem" && <button className="text-xs text-primary" onClick={() => setId("")}>تغيير</button>}
            </div>
          ) : (
            <div>
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="اكتب اسم المخدوم" className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm" />
              <ul className="mt-1 space-y-1">
                {matches.map((s) => (
                  <li key={s.id}><button onClick={() => setId(s.id)} className="w-full rounded-lg px-2 py-1 text-start text-sm hover:bg-muted">{s.name} · 🎟️ {s.coupons ?? 0}</button></li>
                ))}
              </ul>
            </div>
          )
        )}
        <input type="number" min={1} value={n} onChange={(e) => setN(Number(e.target.value))} className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm" placeholder="العدد" />
        <input value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm" placeholder={mode.kind === "redeem" ? "اسم الهدية" : "السبب"} />
        {mode.kind === "bulk" && <p className="text-[11px] text-muted-foreground">لن ينزل رصيد أي طفل تحت الصفر.</p>}
        <div className="flex gap-2">
          <button disabled={busy} onClick={submit} className="flex-1 rounded-xl bg-primary py-2 text-sm font-bold text-primary-foreground disabled:opacity-50">تأكيد</button>
          <button onClick={onClose} className="rounded-xl border border-border px-4 text-sm">إلغاء</button>
        </div>
      </div>
    </div>
  );
}
