import { useEffect, useMemo, useState } from "react";
import { Sparkle } from "lucide-react";
import { getVerseOfDay, getSynaxariumOfDay } from "@/lib/daily-content";
import { gregorianToCoptic, formatCoptic } from "@/lib/coptic";
import { getOccasion } from "@/lib/occasions";

export function DailyBanner() {
  const { verse, synax, coptic, occasion } = useMemo(() => {
    const now = new Date();
    return {
      verse: getVerseOfDay(now),
      synax: getSynaxariumOfDay(now),
      coptic: formatCoptic(gregorianToCoptic(now), "ar"),
      occasion: getOccasion(now),
    };
  }, []);

  // gentle cross-fade between the verse and the day's commemoration
  const slides = useMemo(
    () => [
      { main: `«${verse.text}»`, sub: verse.ref },
      { main: `${occasion.emoji} ${occasion.nameAr}`, sub: occasion.kindAr },
    ],
    [verse, occasion],
  );
  const [i, setI] = useState(0);
  const [shown, setShown] = useState(true);

  useEffect(() => {
    const id = setInterval(() => {
      setShown(false);
      setTimeout(() => {
        setI((p) => (p + 1) % slides.length);
        setShown(true);
      }, 350);
    }, 9000);
    return () => clearInterval(id);
  }, [slides.length]);

  const slide = slides[i];

  return (
    <div
      className="live-rise live-sheen mb-6 rounded-3xl border border-primary/25 bg-card/50 px-4 py-4 text-center backdrop-blur-sm"
      dir="rtl"
      style={{ animationDelay: "0.15s" }}
    >
      <div
        className="flex items-center justify-center gap-2 transition-all duration-300"
        style={{ opacity: shown ? 1 : 0, transform: shown ? "none" : "translateY(6px)" }}
      >
        <Sparkle className="h-4 w-4 shrink-0 text-primary live-glow rounded-full" strokeWidth={1.6} />
        <p className="font-display text-lg leading-relaxed text-primary/90 sm:text-xl">{slide.main}</p>
      </div>
      <p className="mt-2 text-xs text-muted-foreground transition-opacity duration-300" style={{ opacity: shown ? 1 : 0 }}>
        {slide.sub} · {synax}
      </p>
      <p className="mt-1 text-[10px] text-muted-foreground/70">{coptic}</p>
    </div>
  );
}
