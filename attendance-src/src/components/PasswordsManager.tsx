import { useEffect, useState } from "react";
import { X, KeyRound, RotateCcw, Check, Eye, EyeOff, ShieldCheck } from "lucide-react";
import { PORTALS, DEFAULT_PASSWORD, getPortalPassword, setPortalPassword, type PortalId } from "@/lib/portals";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { getShowCountdownLocal, fetchShowCountdown, setShowCountdown } from "@/lib/app-settings";
import { syncAllNow } from "@/lib/sync";
import { masterDb } from "@/lib/portal-client";
import { PromotionPanel } from "./PromotionPanel";

const MASTER_KEY = "portal_pwd_master";
const DEFAULT_MASTER = "0000000000";

function getMaster(): string {
  if (typeof localStorage === "undefined") return DEFAULT_MASTER;
  return localStorage.getItem(MASTER_KEY) ?? DEFAULT_MASTER;
}
function setMaster(v: string) {
  if (!v || v.length < 4) throw new Error("short");
  localStorage.setItem(MASTER_KEY, v);
}

async function syncPassword(portalId: string, password: string) {
  try {
    await supabase.from("portal_passwords").upsert(
      { portal_id: portalId, password, updated_at: new Date().toISOString() },
      { onConflict: "portal_id" }
    );
  } catch (e) {
    console.warn("[passwords] sync failed", e);
  }
}

export function PasswordsManager({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState<"auth" | "panel">("auth");
  const [pin, setPin] = useState("");
  const [ready, setReady] = useState(false);

  // Pull the latest passwords from the cloud BEFORE the auth check runs, so
  // a fresh tab doesn't fall back to the default master password.
  useEffect(() => {
    (async () => {
      try {
        const { data } = await supabase.from("portal_passwords").select("portal_id,password");
        if (data) {
          for (const row of data) {
            if (!row?.portal_id || !row.password) continue;
            if (row.portal_id === "master") {
              localStorage.setItem(MASTER_KEY, row.password);
            } else {
              localStorage.setItem(`portal_pwd_${row.portal_id}`, row.password);
            }
          }
        }
      } catch (e) { console.warn("[passwords] preload failed", e); }
      finally { setReady(true); }
    })();
  }, []);

  const submit = () => {
    if (pin === getMaster()) {
      setStep("panel");
    } else {
      toast.error("كلمة السر غير صحيحة");
      setPin("");
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center print:hidden">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-card p-5 shadow-2xl sm:rounded-3xl">
        <div className="relative mb-4 text-center">
          <button
            onClick={onClose}
            aria-label="إغلاق"
            className="absolute end-0 top-0 inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
          >
            <X className="h-5 w-5" />
          </button>
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-slate-700 to-slate-900 text-white shadow">
            <ShieldCheck className="h-7 w-7" />
          </div>
          <h2 className="mt-2 text-lg font-bold">إدارة كلمات السر</h2>
          <p className="text-xs text-muted-foreground">
            {step === "auth"
              ? (ready ? "أدخل كلمة سر المسؤول" : "…جاري تحميل أحدث كلمات السر")
              : "تحكم كامل بكلمات سر البورتالات"}
          </p>
        </div>

        {step === "auth" ? (
          <AuthStep pin={pin} setPin={setPin} onSubmit={submit} ready={ready} />
        ) : (
          <PanelStep />
        )}
      </div>
    </div>
  );
}

function AuthStep({ pin, setPin, onSubmit, ready }: { pin: string; setPin: (v: string) => void; onSubmit: () => void; ready: boolean }) {
  const isDefault = ready && getMaster() === DEFAULT_MASTER;
  return (
    <div className="space-y-3">
      {isDefault && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
          🔒 كلمة سر المسؤول الافتراضية <code className="rounded bg-amber-200/60 px-1 dark:bg-amber-800/40">{DEFAULT_MASTER}</code> — يفضّل تغييرها بعد الدخول.
        </div>
      )}
      <input
        type="password"
        value={pin}
        onChange={(e) => setPin(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && onSubmit()}
        placeholder="كلمة سر المسؤول"
        autoFocus
        className="w-full rounded-lg border bg-background px-3 py-2.5 text-center text-lg tracking-widest"
      />
      <button
        onClick={onSubmit}
        className="w-full rounded-lg bg-primary py-2.5 text-sm font-medium text-primary-foreground hover:opacity-90"
      >
        دخول
      </button>
    </div>
  );
}

function PanelStep() {
  const [tick, setTick] = useState(0);
  const refresh = () => setTick((t) => t + 1);

  // Pull latest passwords from cloud on open
  useEffect(() => {
    (async () => {
      try {
        const { data } = await supabase.from("portal_passwords").select("*");
        if (data) {
          for (const row of data) {
            if (row.portal_id === "master") {
              localStorage.setItem(MASTER_KEY, row.password);
            } else {
              localStorage.setItem(`portal_pwd_${row.portal_id}`, row.password);
            }
          }
          refresh();
        }
      } catch (e) { console.warn(e); }
    })();
  }, []);

  return (
    <div className="space-y-4">
      <FullSyncButton />
      <MasterRow key={`m-${tick}`} onSaved={refresh} />
      <PromotionPanel />
      <div className="rounded-xl border bg-muted/40 p-2">
        <div className="mb-1 px-1 text-xs font-semibold text-muted-foreground">كلمات سر البورتالات</div>
        <div className="space-y-1.5">
          {PORTALS.map((p) => (
            <PortalRow key={`${p.id}-${tick}`} id={p.id} nameAr={p.nameAr} emoji={p.emoji} onSaved={refresh} />
          ))}
        </div>
      </div>
      <DisplaySettings />
      <MessagesComposer />
    </div>
  );
}

function FullSyncButton() {
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/40 p-3">
      <div className="text-xs font-semibold text-muted-foreground">🔄 مزامنة شاملة — رفع وتنزيل بيانات كل المراحل في نفس اللحظة</div>
      <button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          toast.loading("جاري المزامنة الشاملة…", { id: "full-sync" });
          try {
            await syncAllNow();
            toast.success("تمت المزامنة الشاملة لكل المراحل", { id: "full-sync" });
          } catch (e: any) {
            toast.error("فشلت المزامنة — تأكد من الاتصال", { id: "full-sync" });
          } finally { setBusy(false); }
        }}
        className="shrink-0 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
      >
        {busy ? "جارٍ…" : "مزامنة الآن"}
      </button>
    </div>
  );
}

function MessagesComposer() {
  const [target, setTarget] = useState<string>("__all");
  const [body, setBody] = useState("");
  const [tone, setTone] = useState<"info" | "warning" | "success">("info");
  const [list, setList] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const { data } = await masterDb().from("portal_messages").select("*").order("created_at", { ascending: false }).limit(20);
      setList(data ?? []);
    } catch (e) { console.warn(e); }
  };
  useEffect(() => { void load(); }, []);

  const send = async () => {
    const b = body.trim();
    if (!b) return toast.error("اكتب نص الرسالة");
    setBusy(true);
    try {
      const { error } = await masterDb().from("portal_messages").insert({
        body: b, tone, portal_id: target === "__all" ? null : target,
      });
      if (error) throw error;
      toast.success("تم إرسال الرسالة");
      setBody(""); await load();
    } catch (e: any) { toast.error(e?.message ?? "فشل الإرسال"); }
    finally { setBusy(false); }
  };
  const remove = async (id: string) => {
    if (!confirm("حذف هذه الرسالة؟")) return;
    try {
      await masterDb().from("portal_messages").delete().eq("id", id);
      await load();
    } catch (e) { console.warn(e); }
  };

  return (
    <div className="rounded-xl border bg-muted/40 p-3">
      <div className="mb-2 text-xs font-semibold text-muted-foreground">📣 رسائل عائمة للبورتالات</div>
      <div className="mb-2 grid grid-cols-2 gap-2">
        <select value={target} onChange={(e) => setTarget(e.target.value)}
          className="rounded-md border bg-background px-2 py-1.5 text-xs">
          <option value="__all">كل البورتالات</option>
          {PORTALS.map((p) => (<option key={p.id} value={p.id}>{p.emoji} {p.nameAr}</option>))}
        </select>
        <select value={tone} onChange={(e) => setTone(e.target.value as any)}
          className="rounded-md border bg-background px-2 py-1.5 text-xs">
          <option value="info">معلومة</option>
          <option value="warning">تحذير</option>
          <option value="success">نجاح</option>
        </select>
      </div>
      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2}
        placeholder="نص الرسالة…"
        className="w-full rounded-md border bg-background px-2 py-1.5 text-xs" />
      <button onClick={send} disabled={busy}
        className="mt-2 w-full rounded-md bg-primary py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50">
        إرسال
      </button>
      {list.length > 0 && (
        <div className="mt-3 space-y-1.5">
          <div className="text-[10px] font-semibold text-muted-foreground">الرسائل الحالية</div>
          {list.map((m) => (
            <div key={m.id} className="flex items-start gap-2 rounded-md border bg-card p-2 text-[11px]">
              <div className="flex-1">
                <div className="text-[9px] text-muted-foreground">
                  {m.portal_id ? PORTALS.find((p) => p.id === m.portal_id)?.nameAr ?? m.portal_id : "كل البورتالات"} · {m.tone}
                </div>
                <div className="whitespace-pre-wrap">{m.body}</div>
              </div>
              <button onClick={() => remove(m.id)} className="rounded p-1 text-destructive hover:bg-destructive/10">
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function MasterRow({ onSaved }: { onSaved: () => void }) {
  const [show, setShow] = useState(false);
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState("");
  const current = getMaster();

  const save = async () => {
    if (val.length < 4) return toast.error("قصيرة جدًا (4 أحرف على الأقل)");
    try {
      setMaster(val);
      await syncPassword("master", val);
      toast.success("تم تحديث كلمة سر المسؤول");
      setEditing(false); setVal(""); onSaved();
    } catch { toast.error("فشل الحفظ"); }
  };
  const reset = async () => {
    if (!confirm("إعادة كلمة سر المسؤول إلى الافتراضية؟")) return;
    setMaster(DEFAULT_MASTER);
    await syncPassword("master", DEFAULT_MASTER);
    toast.success("تمت إعادة الضبط");
    onSaved();
  };

  return (
    <div className="rounded-xl border border-primary/30 bg-primary/5 p-3">
      <div className="mb-2 flex items-center gap-2">
        <ShieldCheck className="h-4 w-4 text-primary" />
        <div className="text-sm font-bold">كلمة سر المسؤول</div>
      </div>
      {!editing ? (
        <div className="flex items-center gap-2">
          <div className="flex-1 rounded-lg bg-background px-3 py-2 font-mono text-sm tracking-wider">
            {show ? current : "•".repeat(Math.min(current.length, 12))}
          </div>
          <button onClick={() => setShow((s) => !s)} className="rounded-lg border p-2 hover:bg-accent" title="عرض">
            {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
          <button onClick={() => setEditing(true)} className="rounded-lg border p-2 hover:bg-accent" title="تغيير">
            <KeyRound className="h-4 w-4" />
          </button>
          <button onClick={reset} className="rounded-lg border p-2 hover:bg-accent" title="إعادة ضبط">
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <input
            autoFocus type="text" value={val} onChange={(e) => setVal(e.target.value)}
            placeholder="كلمة السر الجديدة"
            className="flex-1 rounded-lg border bg-background px-3 py-2 text-sm"
          />
          <button onClick={save} className="rounded-lg bg-primary p-2 text-primary-foreground hover:opacity-90">
            <Check className="h-4 w-4" />
          </button>
          <button onClick={() => { setEditing(false); setVal(""); }} className="rounded-lg border p-2 hover:bg-accent">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}

function PortalRow({ id, nameAr, emoji, onSaved }: { id: PortalId; nameAr: string; emoji: string; onSaved: () => void }) {
  const [show, setShow] = useState(false);
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState("");
  const current = getPortalPassword(id);
  const isDefault = current === DEFAULT_PASSWORD;

  const save = async () => {
    if (val.length < 4) return toast.error("قصيرة جدًا (4 أحرف على الأقل)");
    try {
      setPortalPassword(id, val);
      await syncPassword(id, val);
      toast.success(`تم التحديث: ${nameAr}`);
      setEditing(false); setVal(""); onSaved();
    } catch { toast.error("فشل الحفظ"); }
  };
  const reset = async () => {
    if (!confirm(`إعادة كلمة سر «${nameAr}» إلى ${DEFAULT_PASSWORD}؟`)) return;
    setPortalPassword(id, DEFAULT_PASSWORD);
    await syncPassword(id, DEFAULT_PASSWORD);
    toast.success("تمت إعادة الضبط");
    onSaved();
  };

  return (
    <div className="rounded-lg border bg-card p-2.5">
      <div className="mb-1.5 flex items-center gap-2">
        <span className="text-lg">{emoji}</span>
        <div className="flex-1 text-sm font-semibold">{nameAr}</div>
        {isDefault && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
            افتراضية
          </span>
        )}
      </div>
      {!editing ? (
        <div className="flex items-center gap-1.5">
          <div className="flex-1 rounded-md bg-muted px-2.5 py-1.5 font-mono text-xs tracking-wider">
            {show ? current : "•".repeat(Math.min(current.length, 12))}
          </div>
          <button onClick={() => setShow((s) => !s)} className="rounded-md border p-1.5 hover:bg-accent">
            {show ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </button>
          <button onClick={() => setEditing(true)} className="rounded-md border p-1.5 hover:bg-accent" title="تغيير">
            <KeyRound className="h-3.5 w-3.5" />
          </button>
          <button onClick={reset} className="rounded-md border p-1.5 hover:bg-accent" title="إعادة الضبط">
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-1.5">
          <input
            autoFocus type="text" value={val} onChange={(e) => setVal(e.target.value)}
            placeholder="كلمة السر الجديدة"
            className="flex-1 rounded-md border bg-background px-2.5 py-1.5 text-xs"
          />
          <button onClick={save} className="rounded-md bg-primary p-1.5 text-primary-foreground hover:opacity-90">
            <Check className="h-3.5 w-3.5" />
          </button>
          <button onClick={() => { setEditing(false); setVal(""); }} className="rounded-md border p-1.5 hover:bg-accent">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

function DisplaySettings() {
  const [gate, setGate] = useState(true);
  const [portal, setPortal] = useState(true);
  useEffect(() => {
    setGate(getShowCountdownLocal("gate"));
    setPortal(getShowCountdownLocal("portal"));
    void fetchShowCountdown("gate").then(setGate);
    void fetchShowCountdown("portal").then(setPortal);
  }, []);

  const toggleGate = async () => {
    const v = !gate; setGate(v);
    try { await setShowCountdown(v, "gate"); toast.success(v ? "العداد ظاهر في صفحة البداية" : "العداد مخفي من صفحة البداية"); }
    catch { toast.error("اتحفظ على الجهاز ده بس — مفيش إنترنت"); }
  };
  const togglePortal = async () => {
    const v = !portal; setPortal(v);
    try { await setShowCountdown(v, "portal"); toast.success(v ? "العداد ظاهر داخل البورتالات" : "العداد مخفي داخل البورتالات"); }
    catch { toast.error("اتحفظ على الجهاز ده بس — مفيش إنترنت"); }
  };

  const Row = ({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) => (
    <button onClick={onClick} role="switch" aria-checked={on} className="flex w-full items-center justify-between gap-3 text-sm">
      <span>{label}</span>
      <span className={`relative h-6 w-11 shrink-0 rounded-full transition ${on ? "bg-primary" : "bg-muted-foreground/30"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-background shadow transition-all ${on ? "right-0.5" : "right-[1.375rem]"}`} />
      </span>
    </button>
  );

  return (
    <div className="space-y-2 rounded-xl border bg-muted/40 p-3">
      <div className="text-xs font-semibold text-muted-foreground">إعدادات العرض العامة</div>
      <Row on={gate} label="إظهار عداد الأصوام في صفحة البداية الرئيسية" onClick={toggleGate} />
      <Row on={portal} label="إظهار عداد الأصوام داخل البورتالات" onClick={togglePortal} />
      <p className="text-[10px] text-muted-foreground">الإعداد محفوظ ومتزامن سحابياً على كل الأجهزة عند توفر الإنترنت.</p>
    </div>
  );
}
