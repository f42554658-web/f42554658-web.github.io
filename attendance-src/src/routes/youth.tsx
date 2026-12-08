import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Lock, User, Send, LogOut, KeyRound } from "lucide-react";
import { Tilt, RollingNumber, starShower } from "@/components/fx";
import { makeQR } from "@/lib/youth-qr";
import { setActivePortal } from "@/lib/portals";
import {
  CATEGORIES, getSession, setSession, login, listQuestions, saveQuestion, listPoints, totals, rankOf, monthStreak,
  ownerToken, uid, setPwd, getMasterCode, listStudents, normPhone, denseRanks, rankLabel, isPending, flushOutbox,
  type YouthStudent, type YouthQuestion, type PointEntry,
} from "@/lib/youth";

export const Route = createFileRoute("/youth")({
  head: () => ({
    meta: [
      { title: "خدمة شباب 🔥 — صفحة الشاب" },
      { name: "description", content: "صفحة الشاب: نقاطك، بطاقتك، وصندوق سؤال محيرني." },
      { property: "og:title", content: "خدمة شباب 🔥 — صفحة الشاب" },
      { property: "og:description", content: "نقاطك وبطاقتك وصندوق سؤال محيرني." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "apple-mobile-web-app-title", content: "خدمة شباب" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
    ],
    links: [
      { rel: "manifest", href: `${import.meta.env.BASE_URL}youth.webmanifest` },
      { rel: "apple-touch-icon", href: `${import.meta.env.BASE_URL}youth-icons/icon-180.png` },
      { rel: "icon", type: "image/png", href: `${import.meta.env.BASE_URL}youth-icons/icon-192.png` },
    ],
  }),
  component: YouthPage,
});

function YouthPage() {
  // Make the youth manifest/icon the only ones so "Add to Home Screen" opens /youth
  useEffect(() => {
    document.querySelectorAll('link[rel="manifest"]').forEach((l) => { if (!l.getAttribute("href")?.includes("youth")) l.remove(); });
    document.querySelectorAll('link[rel="apple-touch-icon"]').forEach((l) => { if (!l.getAttribute("href")?.includes("youth")) l.remove(); });
  }, []);
  const [me, setMe] = useState<YouthStudent | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => { setActivePortal("youth"); setMe(getSession()); setReady(true); }, []);
  if (!ready) return null;
  return (
    <div dir="rtl" className="mx-auto min-h-screen max-w-md px-4 pb-16 pt-16">
      {me ? <Home me={me} onOut={() => { setSession(null); setMe(null); }} /> : <Login onIn={(s) => { setSession(s); setMe(s); }} />}
    </div>
  );
}

function Login({ onIn }: { onIn: (s: YouthStudent) => void }) {
  const [phone, setPhone] = useState(""), [pwd, setPwdV] = useState(""), [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false), [code, setCode] = useState(""), [np, setNp] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      const s = await login(phone, pwd);
      if (s) { toast.success(`أهلاً ${s.name} 🔥`); starShower(); onIn(s); }
      else toast.error("رقم الهاتف أو كلمة المرور غير صحيحة");
    } catch { toast.error("تعذر الاتصال، تأكد من الإنترنت"); } finally { setBusy(false); }
  };
  const reset = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      if (code !== (await getMasterCode())) { toast.error("كود الخادم غير صحيح"); return; }
      const s = (await listStudents()).find((x) => x.phone && normPhone(x.phone) === normPhone(phone));
      if (!s) { toast.error("رقم الهاتف غير مسجل"); return; }
      if (np.length < 4) { toast.error("كلمة المرور 4 أحرف على الأقل"); return; }
      await setPwd(s.id, np); toast.success("تم تعيين كلمة المرور الجديدة"); setForgot(false); setPwdV("");
    } finally { setBusy(false); }
  };
  const inp = "w-full rounded-xl border border-border bg-background px-4 py-3 text-base";
  return (
    <div className="animate-rise-in space-y-6 text-center">
      <div className="text-6xl animate-soft-pulse">🔥</div>
      <h1 className="text-3xl font-bold">خدمة شباب</h1>
      {!forgot ? (
        <form onSubmit={submit} className="space-y-3 rounded-3xl border border-border bg-card p-5 text-start shadow-xl">
          <label className="text-sm text-muted-foreground">رقم الهاتف</label>
          <input className={inp} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required />
          <label className="text-sm text-muted-foreground">كلمة المرور (أول مرة = رقم الهاتف)</label>
          <input className={inp} type="password" value={pwd} onChange={(e) => setPwdV(e.target.value)} required />
          <button disabled={busy} className="w-full rounded-xl bg-primary py-3 font-bold text-primary-foreground disabled:opacity-60">{busy ? "..." : "دخول"}</button>
          <button type="button" onClick={() => setForgot(true)} className="w-full text-sm text-muted-foreground underline">نسيت كلمة المرور؟</button>
        </form>
      ) : (
        <form onSubmit={reset} className="space-y-3 rounded-3xl border border-border bg-card p-5 text-start shadow-xl">
          <p className="text-sm text-muted-foreground">اطلب من الخادم إدخال كود الخادم الموحد.</p>
          <input className={inp} placeholder="رقم الهاتف" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required />
          <input className={inp} placeholder="كود الخادم" type="password" value={code} onChange={(e) => setCode(e.target.value)} required />
          <input className={inp} placeholder="كلمة المرور الجديدة" type="password" value={np} onChange={(e) => setNp(e.target.value)} required />
          <button disabled={busy} className="w-full rounded-xl bg-primary py-3 font-bold text-primary-foreground">تعيين</button>
          <button type="button" onClick={() => setForgot(false)} className="w-full text-sm text-muted-foreground underline">رجوع</button>
        </form>
      )}
      <Link to="/honor" className="inline-block text-sm text-primary underline">👑 لوحة الشرف</Link>
    </div>
  );
}

function Home({ me, onOut }: { me: YouthStudent; onOut: () => void }) {
  const [points, setPoints] = useState<PointEntry[]>([]);
  const [qs, setQs] = useState<YouthQuestion[]>([]);
  const [qr, setQr] = useState("");
  const [offline, setOffline] = useState(false);
  const load = async () => {
    setOffline(typeof navigator !== "undefined" && !navigator.onLine);
    const [p, q] = await Promise.allSettled([listPoints(), listQuestions()]);
    if (p.status === "fulfilled") setPoints(p.value);
    if (q.status === "fulfilled") setQs(q.value);
  };
  useEffect(() => {
    void load();
    const QK = `youth_qr_${me.id}`;
    const cached = localStorage.getItem(QK);
    if (cached) setQr(cached);
    makeQR(me).then((d) => { setQr(d); localStorage.setItem(QK, d); }).catch(() => {});
    const on = () => { void flushOutbox().then(load); };
    const re = () => { void load(); };
    window.addEventListener("online", on); window.addEventListener("offline", re); window.addEventListener("youth-outbox", re);
    const i = setInterval(load, 60000);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", re); window.removeEventListener("youth-outbox", re); clearInterval(i); };
  }, [me.id]);
  const mine = points.filter((p) => p.studentId === me.id).sort((a, b) => b.at - a.at);
  const total = mine.reduce((s, p) => s + p.points, 0);
  const board = useMemo(() => totals(points), [points]);
  const rank = rankLabel(denseRanks(board).get(me.id));
  const token = typeof window !== "undefined" ? ownerToken() : "";
  const myQs = qs.filter((q) => q.ownerToken === token || q.studentId === me.id).sort((a, b) => b.createdAt - a.createdAt);
  const publicAns = qs.filter((q) => q.reply && q.replyPublic && !myQs.includes(q));

  return (
    <div className="space-y-6">
      {offline && <div className="rounded-xl border border-border bg-muted px-3 py-2 text-center text-sm">📴 أنت بدون إنترنت — بياناتك محفوظة على جهازك وتعمل عادي</div>}
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">أهلاً {me.name} 🔥</h1>
        <button onClick={onOut} className="inline-flex items-center gap-1 text-sm text-muted-foreground"><LogOut className="h-4 w-4" />خروج</button>
      </div>
      <Tilt>
        <div className="animate-rise-in rounded-3xl bg-gradient-to-br from-primary to-accent p-5 text-primary-foreground shadow-2xl">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-sm opacity-80">رصيد النقاط</div>
              <div className="text-5xl font-black"><RollingNumber value={total} /></div>
              <div className="mt-1 text-sm">{rankOf(total)} · المركز {rank}</div>
            </div>
            {qr && <img src={qr} alt="QR" className="h-28 w-28 rounded-xl bg-white p-1" />}
          </div>
        </div>
      </Tilt>
      <MonthStreak mine={mine} />
      <Progress mine={mine} total={total} rank={rank} count={board.length} />
      <AskBox me={me} token={token} onSent={load} />
      <section className="space-y-2">
        <h2 className="font-bold">تساؤلاتي</h2>
        {myQs.length === 0 && <p className="text-sm text-muted-foreground">لا توجد أسئلة بعد.</p>}
        {myQs.map((q) => <QCard key={q.id} q={q} />)}
      </section>
      {publicAns.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-bold">ردود عامة</h2>
          {publicAns.map((q) => <QCard key={q.id} q={q} />)}
        </section>
      )}
      <section className="space-y-2">
        <h2 className="font-bold">سجل نقاطي</h2>
        {mine.slice(0, 30).map((p) => (
          <div key={p.id} className="flex justify-between rounded-xl border border-border bg-card px-3 py-2 text-sm">
            <span>{p.action}</span><span className="font-bold text-primary">+{p.points}</span>
          </div>
        ))}
      </section>
      <ChangePwd me={me} />
      <Link to="/honor" className="block text-center text-primary underline">👑 لوحة الشرف</Link>
    </div>
  );
}

function QCard({ q }: { q: YouthQuestion }) {
  const [pending, setPending] = useState(false);
  useEffect(() => {
    const chk = () => setPending(isPending("youth_questions", q.id));
    chk();
    window.addEventListener("youth-outbox", chk); window.addEventListener("online", chk); window.addEventListener("offline", chk);
    const i = setInterval(chk, 2000);
    return () => { window.removeEventListener("youth-outbox", chk); window.removeEventListener("online", chk); window.removeEventListener("offline", chk); clearInterval(i); };
  }, [q.id]);
  return (
    <div className="rounded-2xl border border-border bg-card p-3 text-sm">
      <div className="mb-1 text-xs text-muted-foreground">{q.category} · {q.anonymous ? "🔒 مجهول" : "👤 باسمي"}{pending ? " · ⏳ سيُرسل فور عودة الإنترنت" : ""}</div>
      <p>{q.text}</p>
      {q.reply ? <p className="mt-2 rounded-xl bg-muted p-2">💬 {q.reply}</p> : !pending && <p className="mt-2 text-xs text-muted-foreground">✅ وصل للخدام · في انتظار الرد</p>}
    </div>
  );
}

function AskBox({ me, token, onSent }: { me: YouthStudent; token: string; onSent: () => void }) {
  const [text, setText] = useState(""), [cat, setCat] = useState(CATEGORIES[0]), [anon, setAnon] = useState(true);
  const [flying, setFlying] = useState(false), [busy, setBusy] = useState(false);
  const send = async () => {
    if (text.trim().length < 3) return toast.error("اكتب سؤالك أولاً");
    setBusy(true);
    try {
      const online = await saveQuestion({
        id: uid(), text: text.trim(), category: cat, anonymous: anon,
        studentId: anon ? null : me.id, studentName: anon ? null : me.name,
        ownerToken: token, createdAt: Date.now(),
      });
      setFlying(true); starShower(18);
      setTimeout(() => {
        setFlying(false); setText("");
        online ? toast.success("تم وصول تساؤلك بأمان، والخدام سيجيبون عليه قريباً") : toast("⏳ تم الحفظ على جهازك، وسيُرسل تلقائياً فور عودة الإنترنت");
        onSent();
      }, 900);
    } finally { setBusy(false); }
  };
  return (
    <section className={`space-y-3 rounded-3xl border border-border bg-card p-4 shadow-lg ${flying ? "animate-fly-up" : "animate-rise-in"}`}>
      <h2 className="font-bold">❓ سؤال محيرني</h2>
      <button onClick={() => { setAnon(!anon); try { navigator.vibrate?.(15); } catch { /* */ } }}
        className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-start transition-all duration-300 ${anon ? "border-primary bg-primary/10" : "border-border bg-muted"}`}>
        <span key={String(anon)} className="animate-rise-in text-2xl">{anon ? <Lock className="h-6 w-6" /> : <User className="h-6 w-6" />}</span>
        <span key={"t" + anon} className="animate-rise-in text-sm">
          {anon ? "مجهول الهوية 🔒 — سؤالك سيصل للخدام بدون اسمك أو رقم هاتفك نهائياً، اطمئن تماماً" : `معلن الهوية 👤 — باسم ${me.name} ليتابعك الخادم شخصياً`}
        </span>
      </button>
      <select value={cat} onChange={(e) => setCat(e.target.value)} className="w-full rounded-xl border border-border bg-background px-3 py-2">
        {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
      </select>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} placeholder="اكتب اللي محيرك بحرية..."
        className="w-full rounded-xl border border-border bg-background p-3" />
      <button onClick={send} disabled={busy} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 font-bold text-primary-foreground active:scale-95">
        <Send className="h-4 w-4" />إرسال السؤال
      </button>
    </section>
  );
}

function ChangePwd({ me }: { me: YouthStudent }) {
  const [open, setOpen] = useState(false), [a, setA] = useState(""), [b, setB] = useState("");
  const save = async () => {
    if (a.length < 4) return toast.error("4 أحرف على الأقل");
    if (a !== b) return toast.error("كلمتا المرور غير متطابقتين");
    try { await setPwd(me.id, a); toast.success("تم تغيير كلمة المرور"); setOpen(false); setA(""); setB(""); }
    catch { toast.error("تعذر الحفظ"); }
  };
  if (!open) return <button onClick={() => setOpen(true)} className="inline-flex w-full items-center justify-center gap-2 text-sm text-muted-foreground"><KeyRound className="h-4 w-4" />تغيير كلمة المرور</button>;
  return (
    <div className="space-y-2 rounded-2xl border border-border bg-card p-4">
      <input type="password" placeholder="كلمة المرور الجديدة" value={a} onChange={(e) => setA(e.target.value)} className="w-full rounded-xl border border-border bg-background px-3 py-2" />
      <input type="password" placeholder="تأكيدها" value={b} onChange={(e) => setB(e.target.value)} className="w-full rounded-xl border border-border bg-background px-3 py-2" />
      <button onClick={save} className="w-full rounded-xl bg-primary py-2 font-bold text-primary-foreground">حفظ</button>
    </div>
  );
}

const GROUPS: { label: string; emoji: string; actions: string[] }[] = [
  { label: "حضور وصلاة", emoji: "⛪", actions: ["حضور", "صلاة"] },
  { label: "أسئلة وألعاب وورش", emoji: "📖", actions: ["حل سؤال", "فوز لعبة", "مشاركة لعبة", "فوز ورشة", "مشاركة ورشة"] },
  { label: "ترانيم ودعاية وافتقاد", emoji: "👥", actions: ["ترنيمة", "دعاية", "افتقاد وإحضار شخص جديد"] },
];
const LEVELS = [0, 50, 150, 300, 500];

function Progress({ mine, total, rank, count }: { mine: PointEntry[]; total: number; rank: string; count: number }) {
  const days = new Set(mine.filter((p) => p.action === "حضور").map((p) => new Date(p.at).toDateString())).size;
  const groups = GROUPS.map((g) => ({ ...g, pts: mine.filter((p) => g.actions.includes(p.action)).reduce((s, p) => s + p.points, 0) }));
  const other = total - groups.reduce((s, g) => s + g.pts, 0);
  const next = LEVELS.find((l) => l > total);
  const prev = [...LEVELS].reverse().find((l) => l <= total) ?? 0;
  const pct = next ? Math.round(((total - prev) / (next - prev)) * 100) : 100;
  const stat = "rounded-2xl border border-border bg-card p-3 text-center shadow-sm";
  return (
    <section className="animate-rise-in space-y-3">
      <h2 className="font-bold">📊 لوحة التقدم</h2>
      <div className="grid grid-cols-3 gap-2">
        <div className={stat}><div className="text-2xl font-black text-primary"><RollingNumber value={total} /></div><div className="text-xs text-muted-foreground">إجمالي النقاط</div></div>
        <div className={stat}><div className="text-2xl font-black text-primary"><RollingNumber value={days} /></div><div className="text-xs text-muted-foreground">أيام الحضور</div></div>
        <div className={stat}><div className="text-lg font-black text-primary">{rank}</div><div className="text-xs text-muted-foreground">الترتيب{count ? ` بين ${count}` : ""}</div></div>
      </div>
      <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
        <div className="mb-2 flex justify-between text-sm"><span>{rankOf(total)}</span><span className="text-muted-foreground">{next ? `باقي ${next - total} نقطة للمستوى التالي` : "أعلى مستوى 👑"}</span></div>
        <div className="h-3 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-gradient-to-l from-primary to-accent transition-all duration-1000" style={{ width: `${pct}%` }} /></div>
      </div>
      <div className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
        <h3 className="text-sm font-bold">تصنيف النقاط</h3>
        {[...groups, ...(other > 0 ? [{ label: "أخرى", emoji: "⭐", actions: [], pts: other }] : [])].map((g) => {
          const w = total ? Math.round((g.pts / total) * 100) : 0;
          return (
            <div key={g.label}>
              <div className="mb-1 flex justify-between text-sm"><span>{g.emoji} {g.label}</span><span className="font-bold">{g.pts} <span className="text-xs text-muted-foreground">({w}%)</span></span></div>
              <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-all duration-1000" style={{ width: `${w}%` }} /></div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function MonthStreak({ mine }: { mine: PointEntry[] }) {
  const n = monthStreak(mine);
  const month = new Date().toLocaleDateString("ar-EG", { month: "long" });
  return (
    <section className={`animate-rise-in rounded-2xl border p-4 text-center shadow-sm ${n >= 4 ? "border-primary bg-primary/10" : "border-border bg-card"}`}>
      <div className="text-sm font-bold">انتظام شهر {month}: {n} من 4 جمعات</div>
      <div className="mt-2 flex justify-center gap-3 text-2xl">
        {[0, 1, 2, 3].map((i) => <span key={i} className={i < n ? "animate-pulse" : "opacity-40"}>{i < n ? "🟢" : "⚪"}</span>)}
      </div>
      {n >= 4
        ? <div className="mt-2 text-sm font-black text-primary">⭐ نجم الشهر! العداد هيبدأ من جديد أول الشهر الجاي</div>
        : <div className="mt-1 text-xs text-muted-foreground">العداد بيتصفر أول كل شهر — نقاطك الكلية محفوظة</div>}
    </section>
  );
}
