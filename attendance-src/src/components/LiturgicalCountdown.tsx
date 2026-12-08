import { useEffect, useState } from "react";
import { currentSeason, splitDuration, type Scene } from "@/lib/fasts";

const SCENE_ART: Record<Scene, string> = {
  thorns: "👑🩸",
  tomb: "🪨✨🌅",
  nayrouz: "🌾🌴🌾",
  fast: "🕯️",
  feast: "🎉",
};

export function LiturgicalCountdown() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!now) return null;
  const st = currentSeason(now);
  const { d, h, m, s } = splitDuration(st.target.getTime() - now.getTime());
  const sc = st.active ? st.season.scene : "feast";
  const cells: [number, string][] = [[d, "يوم"], [h, "ساعة"], [m, "دقيقة"], [s, "ثانية"]];

  return (
    <section
      className={`liturgy-scene liturgy-${sc} relative overflow-hidden rounded-2xl border border-primary/30 bg-card p-4`}
      aria-label="العداد الطقسي"
    >
      <div className="pointer-events-none absolute -left-2 -top-2 text-5xl opacity-25 liturgy-float" aria-hidden>
        {st.active ? SCENE_ART[sc] : st.season.emoji}
      </div>
      <p className="text-xs font-semibold text-primary">
        {st.active ? `نحن في ${st.season.nameAr} · اليوم ${st.dayIndex} من ${st.season.days}` : `يبدأ ${st.season.nameAr} بعد`}
      </p>
      <h2 className="mt-1 text-lg font-bold">
        {st.season.emoji} {st.active ? `متبقي على نهاية ${st.season.nameAr}` : st.season.nameAr}
      </h2>
      <div className="mt-3 grid grid-cols-4 gap-2 text-center" dir="rtl">
        {cells.map(([v, l]) => (
          <div key={l} className="rounded-xl bg-primary/10 py-2">
            <div className="text-2xl font-bold tabular-nums text-primary">{String(v).padStart(2, "0")}</div>
            <div className="text-[11px] text-muted-foreground">{l}</div>
          </div>
        ))}
      </div>
      {st.active && (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-primary transition-all" style={{ width: `${Math.min(100, ((st.dayIndex ?? 0) / st.season.days) * 100)}%` }} />
        </div>
      )}
    </section>
  );
}
