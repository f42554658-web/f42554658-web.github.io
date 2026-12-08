import { useEffect, useMemo, useState } from "react";
import { X, Delete as DeleteIcon, Check, ShieldCheck } from "lucide-react";
import { PasswordsManager } from "./PasswordsManager";
import { DailyBanner } from "./DailyBanner";
import { CountdownGate } from "./CountdownGate";
import { AmbientScene } from "./AmbientScene";
import { getOccasion } from "@/lib/occasions";
import {
  PORTALS, type PortalId, type PortalDef,
  getPortalPassword, setActivePortal, getActivePortal,
  preloadPortalPasswordsFromCloud,
} from "@/lib/portals";
import { toast } from "sonner";
import { Link } from "@tanstack/react-router";
import { ParentalDashboard } from "./ParentalDashboard";

export function PortalGate({ children }: { children: React.ReactNode }) {
  const [active, setActive] = useState<PortalId | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setActive(getActivePortal());
    setMounted(true);
    // Ensure the freshest passwords are available before the PIN prompt is
    // shown — this fixes "default password shows first, then updates" on
    // fresh tabs / other devices.
    void preloadPortalPasswordsFromCloud();
    const onChange = () => setActive(getActivePortal());
    window.addEventListener("portal-change", onChange);
    return () => window.removeEventListener("portal-change", onChange);
  }, []);

  if (!mounted) return null;
  if (!active) return <PortalSelector />;
  if (active === "parental") return <ParentalDashboard />;
  return (
    <>
      {children}
      {active === "youth" && (
        <Link to="/youth-admin" className="fixed bottom-24 end-4 z-40 rounded-full bg-primary px-4 py-3 text-sm font-bold text-primary-foreground shadow-xl">
          🔥 إدارة الشباب
        </Link>
      )}
    </>
  );
}

function PinKeypad({ portal, onClose }: { portal: PortalDef; onClose: () => void }) {
  const [pin, setPin] = useState("");
  const [target, setTarget] = useState(() => getPortalPassword(portal.id));
  useEffect(() => {
    const refresh = () => setTarget(getPortalPassword(portal.id));
    window.addEventListener("portal-passwords-loaded", refresh);
    return () => window.removeEventListener("portal-passwords-loaded", refresh);
  }, [portal.id]);
  const max = Math.max(target.length, 10);

  const press = (k: string) => {
    if (pin.length >= max) return;
    setPin((p) => p + k);
  };
  const back = () => setPin((p) => p.slice(0, -1));
  const submit = () => {
    if (pin === target) {
      setActivePortal(portal.id);
      toast.success(`أهلاً بك في ${portal.nameAr}`);
    } else {
      toast.error("كلمة السر غير صحيحة");
      setPin("");
    }
  };

  // submit on full match length
  useEffect(() => {
    if (pin.length >= target.length) {
      const t = setTimeout(submit, 80);
      return () => clearTimeout(t);
    }
  }, [pin]);

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center">
      <div className="w-full max-w-sm rounded-t-3xl bg-card p-6 shadow-2xl sm:rounded-3xl">
        <div className="relative mb-4 text-center">
          <button
            onClick={onClose}
            aria-label="إغلاق"
            className="absolute end-0 top-0 inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
          >
            <X className="h-5 w-5" />
          </button>
          <div className="text-4xl">{portal.emoji}</div>
          <h2 className="mt-2 text-lg font-bold">{portal.nameAr}</h2>
          <p className="text-xs text-muted-foreground">أدخل كلمة السر</p>
        </div>

        {/* dots */}
        <div className="my-4 flex items-center justify-center gap-1.5">
          {Array.from({ length: target.length }).map((_, i) => (
            <span
              key={i}
              className={`h-2.5 w-2.5 rounded-full ${i < pin.length ? "bg-primary" : "bg-muted"}`}
            />
          ))}
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          {["1","2","3","4","5","6","7","8","9"].map((k) => (
            <button
              key={k}
              onClick={() => press(k)}
              className="aspect-square rounded-2xl bg-muted/60 text-2xl font-medium text-foreground transition active:scale-95 hover:bg-muted"
            >{k}</button>
          ))}
          <button
            onClick={back}
            className="aspect-square rounded-2xl bg-muted/60 text-foreground transition active:scale-95 hover:bg-muted flex items-center justify-center"
            aria-label="مسح"
          ><DeleteIcon className="h-5 w-5" /></button>
          <button
            onClick={() => press("0")}
            className="aspect-square rounded-2xl bg-muted/60 text-2xl font-medium text-foreground transition active:scale-95 hover:bg-muted"
          >0</button>
          <button
            onClick={submit}
            className="aspect-square rounded-2xl bg-primary text-primary-foreground transition active:scale-95 hover:opacity-90 flex items-center justify-center"
            aria-label="تأكيد"
          ><Check className="h-6 w-6" /></button>
        </div>

        <button onClick={onClose} className="mt-4 w-full py-2 text-sm text-muted-foreground hover:text-foreground">
          إلغاء
        </button>
      </div>
    </div>
  );
}

function PortalSelector() {
  const [selected, setSelected] = useState<PortalDef | null>(null);
  const [pwMgr, setPwMgr] = useState(false);
  const occasion = useMemo(() => getOccasion(new Date()), []);

  return (
    <div className="relative min-h-screen overflow-hidden bg-background p-4 pb-12">
      <AmbientScene motif={occasion.motif} />
      <div className="relative z-10 mx-auto max-w-2xl">
        <div className="pt-10 pb-6 text-center">
          <div className="live-glow mx-auto h-24 w-24 overflow-hidden rounded-full border-2 border-primary/40 shadow-lg shadow-primary/20">
            <img
              src={`${import.meta.env.BASE_URL}church-logo.png`}
              alt="كنيستي المحبوبة"
              className="h-full w-full object-cover"
            />
          </div>
          <h1 className="font-display live-rise mt-5 text-4xl font-bold tracking-wide text-primary">
            كنيستي المحبوبة
          </h1>
          <p className="live-rise mt-2 text-sm text-muted-foreground" style={{ animationDelay: "0.1s" }}>
            اختر بوابة الخدمة للحضور والغياب
          </p>
          <p
            className="live-rise mt-3 inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-card/50 px-3 py-1 text-[11px] text-primary/90 backdrop-blur-sm"
            style={{ animationDelay: "0.2s" }}
          >
            <span>{occasion.emoji}</span>
            {occasion.nameAr}
          </p>
        </div>

        <DailyBanner />
        <CountdownGate place="gate" className="mb-4" />

        <div className="grid grid-cols-2 gap-3">
          {PORTALS.map((p, i) => (
            <PortalCard
              key={p.id}
              p={p}
              index={i}
              onClick={() => setSelected(p)}
              subtitle={subtitleFor(p.id)}
            />
          ))}
        </div>

        <p className="mt-6 text-center text-xs text-muted-foreground">
          البيانات محفوظة محلياً على جهازك ومُزامنة عبر السحابة عند توفر الإنترنت. كل بورتال له بياناته المستقلة تماماً.
        </p>

        <div className="mt-6 flex justify-center">
          <button
            onClick={() => setPwMgr(true)}
            className="live-sheen inline-flex items-center gap-2 rounded-full border border-border bg-card/70 px-4 py-2 text-xs font-medium text-muted-foreground shadow-sm transition hover:bg-accent hover:text-foreground"
          >
            <ShieldCheck className="h-4 w-4" />
            إدارة كلمات السر (مسؤول)
          </button>
        </div>

        <footer dir="ltr" className="mt-10 border-t border-border/60 pt-5 text-center text-[11px] text-muted-foreground">
          Designed by <span className="font-semibold text-primary">Brother Demas Dawoud</span>
        </footer>
      </div>

      {selected && <PinKeypad portal={selected} onClose={() => setSelected(null)} />}
      {pwMgr && <PasswordsManager onClose={() => setPwMgr(false)} />}
    </div>
  );
}

function PortalCard({
  p, onClick, subtitle, index,
}: { p: PortalDef; onClick: () => void; subtitle?: string; index: number }) {
  const [text, border, bg] = p.accent.split(" ");
  return (
    <button
      onClick={onClick}
      style={{ animationDelay: `${0.25 + index * 0.07}s` }}
      className={`live-rise live-sheen group flex min-h-[150px] flex-col items-center justify-center gap-3 rounded-3xl border ${border} bg-card/40 p-4 text-center backdrop-blur-sm transition duration-300 active:scale-[0.97] hover:-translate-y-1 hover:bg-card/70`}
    >
      <span className={`inline-flex h-14 w-14 items-center justify-center rounded-full border ${border} ${bg} transition duration-300 group-hover:scale-110`}>
        <ShieldCheck className={`h-6 w-6 ${text}`} strokeWidth={1.6} />
      </span>
      <span className="text-base font-semibold leading-snug text-foreground">{p.nameAr}</span>
      {subtitle && <span className="text-[11px] leading-snug text-muted-foreground">{subtitle}</span>}
    </button>
  );
}

function subtitleFor(id: PortalId): string | undefined {
  switch (id) {
    case "nursery": return "KG1 + KG2";
    case "primary12": return "الصف الأول والثاني الابتدائي";
    case "primary36b": return "من ثالثة إلى سادسة ابتدائي";
    case "primary36g": return "من ثالثة إلى سادسة ابتدائي";
    default: return undefined;
  }
}
