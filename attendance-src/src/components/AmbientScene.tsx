import { useMemo } from "react";
import type { Motif } from "@/lib/occasions";

/**
 * Live ambient background: an animated scene themed by the current Coptic
 * occasion. Purely decorative, sits behind all content, ignores pointer events
 * and is disabled automatically for users who prefer reduced motion.
 */
export function AmbientScene({ motif }: { motif: Motif }) {
  const stars = useMemo(
    () =>
      Array.from({ length: 26 }, (_, i) => ({
        left: (i * 37) % 100,
        top: (i * 61) % 90,
        delay: (i % 9) * 0.45,
        size: 1.5 + ((i * 7) % 3),
      })),
    [],
  );

  return (
    <div aria-hidden className="ambient-scene motion-safe-only">
      {/* aurora glow — present in every motif for depth */}
      <div className="ambient-aurora" />
      <div className="ambient-aurora ambient-aurora--alt" />

      {(motif === "star" || motif === "marian" || motif === "harvest") && (
        <div className="ambient-stars">
          {stars.map((s, i) => (
            <span
              key={i}
              className="ambient-star"
              style={{
                left: `${s.left}%`,
                top: `${s.top}%`,
                width: s.size,
                height: s.size,
                animationDelay: `${s.delay}s`,
              }}
            />
          ))}
        </div>
      )}

      {(motif === "ocean" || motif === "water") && (
        <>
          <div className="ambient-waves">
            <svg viewBox="0 0 1200 200" preserveAspectRatio="none" className="ambient-wave ambient-wave--1">
              <path d="M0 120 Q150 70 300 120 T600 120 T900 120 T1200 120 V200 H0Z" fill="currentColor" />
            </svg>
            <svg viewBox="0 0 1200 200" preserveAspectRatio="none" className="ambient-wave ambient-wave--2">
              <path d="M0 140 Q150 100 300 140 T600 140 T900 140 T1200 140 V200 H0Z" fill="currentColor" />
            </svg>
          </div>
          {motif === "ocean" && (
            <>
              <div className="ambient-swimmer">
                <Whale />
              </div>
              <div className="ambient-bubbles">
                {stars.slice(0, 12).map((s, i) => (
                  <span key={i} className="ambient-bubble" style={{ left: `${s.left}%`, animationDelay: `${s.delay}s` }} />
                ))}
              </div>
            </>
          )}
        </>
      )}

      {motif === "palm" && (
        <div className="ambient-palms">
          <PalmLeaf className="ambient-palm ambient-palm--start" />
          <PalmLeaf className="ambient-palm ambient-palm--end" />
        </div>
      )}

      {motif === "light" && <div className="ambient-rays" />}

      {motif === "dove" && (
        <div className="ambient-dove">
          <Dove />
        </div>
      )}

      {motif === "cross" && <div className="ambient-cross">✝</div>}
    </div>
  );
}

function Whale() {
  return (
    <svg viewBox="0 0 220 110" className="h-16 w-32 text-primary/25 sm:h-24 sm:w-48">
      <path
        fill="currentColor"
        d="M14 62c22-34 66-48 104-40 22 5 38 18 48 32 8 11 20 12 30 6-4 16-16 26-32 27-30 3-58 5-84-2C56 79 30 74 14 62Z"
      />
      <path fill="currentColor" d="M196 20c8 6 14 18 16 30-10 2-20-4-26-13 3-6 6-11 10-17Z" opacity="0.8" />
      <circle cx="52" cy="52" r="3.5" fill="var(--color-background)" />
    </svg>
  );
}

function PalmLeaf({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 200" className={className}>
      <path
        fill="currentColor"
        d="M60 200C58 140 52 90 20 40c30 14 44 34 52 56 6-26 18-50 44-72-24 44-30 106-32 176h-24Z"
      />
    </svg>
  );
}

function Dove() {
  return (
    <svg viewBox="0 0 120 80" className="h-10 w-16 text-primary/30">
      <path
        fill="currentColor"
        d="M6 44c18-6 34-4 46 4 6-18 20-32 40-38-8 10-12 20-12 30 12-2 24 2 34 12-16 2-26 10-32 22-10 18-30 24-50 14 6-8 8-16 4-24-10 2-20-2-30-14Z"
      />
    </svg>
  );
}
