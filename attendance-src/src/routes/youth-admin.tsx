import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { getActivePortal } from "@/lib/portals";
import { starShower } from "@/components/fx";
import {
  POINT_RULES, listStudents, listQuestions, saveQuestion, deleteQuestion, listPoints, addPoints, deletePoint,
  totals, uid, getMasterCode, setMasterCode, resetPwd, denseRanks, rankLabel,
  type YouthStudent, type YouthQuestion, type PointEntry,
} from "@/lib/youth";

export const Route = createFileRoute("/youth-admin")({
  head: () => ({
    meta: [
      { title: "إدارة خدمة شباب — الخدام" },
      { name: "description", content: "لوحة خدام الشباب: النقاط والأسئلة وكود الخادم." },
      { property: "og:title", content: "إدارة خدمة شباب — الخدام" },
      { property: "og:description", content: "النقاط والأسئلة وكود الخادم." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Admin,
});

function Admin() {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => setOk(getActivePortal() === "youth"), []);
  const [tab, setTab] = useState<"points" | "questions" | "settings">("points");
  if (ok === null) return null;
  if (!ok) return <p dir="rtl" className="p-10 text-center">هذه الصفحة متاحة فقط من بورتال خدمة شباب 🔥</p>;
  return (
    <div dir="rtl" className="mx-auto max-w-3xl px-4 pb-28 pt-16">
      <h1 className="mb-4 text-2xl font-bold">🔥 إدارة خدمة شباب</h1>
      <div className="mb-4 flex gap-2">
        {([["points", "النقاط"], ["questions", "سؤال محيرني"], ["settings", "الإعدادات"]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`rounded-full px-4 py-2 text-sm ${tab === k ? "bg-primary text-primary-foreground" : "bg-muted"}`}>{l}</button>
        ))}
        <Link to="/honor" className="ms-auto rounded-full bg-accent px-4 py-2 text-sm">👑 شاشة العرض</Link>
      </div>
      {tab === "points" && <Points />}
      {tab === "questions" && <Questions />}
      {tab === "settings" && <Settings />}
    </div>
  );
}

function Points() {
  const [students, setStudents] = useState<YouthStudent[]>([]);
  const [points, setPoints] = useState<PointEntry[]>([]);
  const [sel, setSel] = useState<string>(""), [q, setQ] = useState("");
  const load = () => Promise.all([listStudents(), listPoints()]).then(([s, p]) => { setStudents(s); setPoints(p); }).catch(() => toast.error("تعذر التحميل"));
  useEffect(() => { void load(); }, []);
  const board = useMemo(() => totals(points), [points]);
  const tot = useMemo(() => new Map(board.map((t) => [t.id, t.total])), [board]);
  const ranks = useMemo(() => denseRanks(board), [board]);
  const st = students.find((s) => s.id === sel);
  const give = async (action: string, pts: number) => {
    if (!st) return;
    const e = { id: uid(), studentId: st.id, studentName: st.name, action, points: pts, at: Date.now() };
    setPoints((p) => [...p, e]);
    try { await addPoints(e); if (pts >= 15) starShower(20); toast.success(`+${pts} ${st.name}`); }
    catch { toast.error("تعذر الحفظ"); setPoints((p) => p.filter((x) => x.id !== e.id)); }
  };
  const filtered = students.filter((s) => s.name.includes(q) || (s.phone ?? "").includes(q));
  return (
    <div className="space-y-4">
      <input placeholder="بحث بالاسم أو الهاتف" value={q} onChange={(e) => setQ(e.target.value)} className="w-full rounded-xl border border-border bg-background px-3 py-2" />
      <div className="max-h-64 space-y-1 overflow-auto">
        {filtered.map((s) => (
          <button key={s.id} onClick={() => setSel(s.id)} className={`flex w-full justify-between rounded-xl px-3 py-2 text-sm ${sel === s.id ? "bg-primary text-primary-foreground" : "bg-card"}`}>
            <span>{s.name}</span><span>{ranks.get(s.id) ? `${rankLabel(ranks.get(s.id))} · ` : ""}{tot.get(s.id) ?? 0} ⭐</span>
          </button>
        ))}
        {students.length === 0 && <p className="text-sm text-muted-foreground">أضف الشباب من صفحة المخدومين (مع رقم الهاتف).</p>}
      </div>
      {st && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {POINT_RULES.map((r) => (
            <button key={r.action} onClick={() => give(r.action, r.points)} className="rounded-2xl border border-border bg-card p-3 text-sm active:scale-95">
              <div className="text-2xl">{r.emoji}</div>{r.action}<div className="font-bold text-primary">+{r.points}</div>
            </button>
          ))}
        </div>
      )}
      {st && (
        <div className="space-y-1">
          <h3 className="font-bold">سجل {st.name}</h3>
          {points.filter((p) => p.studentId === st.id).sort((a, b) => b.at - a.at).slice(0, 20).map((p) => (
            <div key={p.id} className="flex items-center justify-between rounded-lg bg-muted px-3 py-1 text-sm">
              <span>{p.action} · {new Date(p.at).toLocaleDateString("ar-EG")}</span>
              <span>+{p.points} <button onClick={async () => { await deletePoint(p.id); setPoints((x) => x.filter((y) => y.id !== p.id)); }} className="ms-2 text-destructive">✕</button></span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Questions() {
  const [qs, setQs] = useState<YouthQuestion[]>([]), [filter, setFilter] = useState<"all" | "anon" | "named">("all");
  const [cat, setCat] = useState("الكل");
  useEffect(() => { listQuestions().then(setQs).catch(() => toast.error("تعذر التحميل")); }, []);
  const shown = qs.filter((q) => (filter === "all" || (filter === "anon") === q.anonymous) && (cat === "الكل" || q.category === cat))
    .sort((a, b) => Number(!!a.reply) - Number(!!b.reply) || b.createdAt - a.createdAt);
  const update = async (q: YouthQuestion) => { setQs((x) => x.map((y) => (y.id === q.id ? q : y))); await saveQuestion(q); toast.success("تم الحفظ"); };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 text-sm">
        {([["all", "الكل"], ["anon", "🔒 مجهولة"], ["named", "👤 بأسماء"]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setFilter(k)} className={`rounded-full px-3 py-1 ${filter === k ? "bg-primary text-primary-foreground" : "bg-muted"}`}>{l}</button>
        ))}
        <select value={cat} onChange={(e) => setCat(e.target.value)} className="rounded-full bg-muted px-3 py-1">
          {["الكل", "روحي", "عقائدي", "نفسي", "اجتماعي", "أخرى"].map((c) => <option key={c}>{c}</option>)}
        </select>
      </div>
      {shown.length === 0 && <p className="text-sm text-muted-foreground">لا توجد أسئلة.</p>}
      {shown.map((q) => <QItem key={q.id} q={q} onSave={update} onDelete={async () => { await deleteQuestion(q.id); setQs((x) => x.filter((y) => y.id !== q.id)); }} />)}
    </div>
  );
}

function QItem({ q, onSave, onDelete }: { q: YouthQuestion; onSave: (q: YouthQuestion) => void; onDelete: () => void }) {
  const [reply, setReply] = useState(q.reply ?? ""), [pub, setPub] = useState(!!q.replyPublic);
  return (
    <div className="space-y-2 rounded-2xl border border-border bg-card p-3">
      <div className="text-xs text-muted-foreground">{q.category} · {q.anonymous ? "🔒 مجهول" : `👤 ${q.studentName}`} · {new Date(q.createdAt).toLocaleDateString("ar-EG")}</div>
      <p>{q.text}</p>
      <textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={2} placeholder="اكتب الرد..." className="w-full rounded-xl border border-border bg-background p-2 text-sm" />
      <div className="flex items-center gap-3 text-sm">
        <label className="flex items-center gap-1"><input type="checkbox" checked={pub} onChange={(e) => setPub(e.target.checked)} />رد عام للجميع (بدون اسم)</label>
        <button onClick={() => onSave({ ...q, reply, replyPublic: pub, repliedAt: Date.now() })} className="ms-auto rounded-lg bg-primary px-3 py-1 text-primary-foreground">حفظ الرد</button>
        <button onClick={onDelete} className="text-destructive">حذف</button>
      </div>
    </div>
  );
}

function Settings() {
  const [code, setCode] = useState("");
  const [students, setStudents] = useState<YouthStudent[]>([]);
  useEffect(() => { getMasterCode().then(setCode).catch(() => {}); listStudents().then(setStudents).catch(() => {}); }, []);
  const url = typeof window !== "undefined" ? `${window.location.origin}/youth` : "/youth";
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-border bg-card p-4">
        <h3 className="mb-2 font-bold">رابط صفحة الشباب</h3>
        <div className="flex gap-2"><code className="flex-1 truncate rounded bg-muted px-2 py-1 text-sm" dir="ltr">{url}</code>
          <button onClick={() => { navigator.clipboard?.writeText(url); toast.success("تم النسخ"); }} className="rounded-lg bg-primary px-3 text-sm text-primary-foreground">نسخ</button></div>
      </div>
      <div className="rounded-2xl border border-border bg-card p-4">
        <h3 className="mb-2 font-bold">كود الخادم الموحد</h3>
        <p className="mb-2 text-xs text-muted-foreground">يستخدمه الخادم لمساعدة الشاب على تعيين كلمة مرور جديدة إذا نسيها.</p>
        <div className="flex gap-2">
          <input value={code} onChange={(e) => setCode(e.target.value)} className="flex-1 rounded-xl border border-border bg-background px-3 py-2" />
          <button onClick={async () => { if (code.length < 4) return toast.error("4 أحرف على الأقل"); await setMasterCode(code); toast.success("تم الحفظ"); }} className="rounded-lg bg-primary px-3 text-sm text-primary-foreground">حفظ</button>
        </div>
      </div>
      <div className="rounded-2xl border border-border bg-card p-4">
        <h3 className="mb-2 font-bold">إعادة كلمة مرور شاب للافتراضي (رقم هاتفه)</h3>
        <div className="max-h-60 space-y-1 overflow-auto">
          {students.map((s) => (
            <div key={s.id} className="flex items-center justify-between text-sm">
              <span>{s.name} <span className="text-muted-foreground" dir="ltr">{s.phone ?? "— بدون هاتف"}</span></span>
              <button onClick={async () => { await resetPwd(s.id); toast.success("تمت الإعادة"); }} className="text-primary underline">إعادة</button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
