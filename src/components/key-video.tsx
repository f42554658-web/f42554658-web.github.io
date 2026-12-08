import { useEffect, useState } from "react";

// BASE_URL keeps the paths right whether the app is served from the domain root or a subpath.
const BASE = (import.meta.env.BASE_URL || "/").replace(/\/+$/, "");
const SRC = `${BASE}/videos/gemini-key.mp4`;
const POSTER = `${BASE}/videos/gemini-key-poster.jpg`;
const CAPTIONS = `${BASE}/videos/gemini-key.ar.vtt`;

/**
 * The 40-second walkthrough of getting a Gemini key, in Arabic. Silent, portrait, captions
 * burned in, so it plays itself. If the file is missing or will not load, it renders nothing
 * at all and the card stays exactly as it was.
 */
export function KeyVideo({ cap = "min(70vh, 560px)", compact = false }: { cap?: string; compact?: boolean }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    // Ask first: a missing file must not leave an empty black box in the card.
    fetch(SRC, { method: "HEAD" })
      .then((r) => {
        if (alive && !r.ok) setFailed(true);
      })
      .catch(() => {
        /* offline: the player still tries, and hides itself if it cannot */
      });
    return () => {
      alive = false;
    };
  }, []);

  if (failed) return null;

  return (
    <video
      className="mb-4 block"
      style={
        compact
          ? // Keeps the portrait ratio instead of letterboxing into black bars.
            { width: "auto", height: cap, maxWidth: "100%", marginInline: "auto", borderRadius: 16 }
          : { width: "100%", height: "auto", maxHeight: cap, borderRadius: 16, background: "#000" }
      }
      src={SRC}
      poster={POSTER}
      muted
      autoPlay
      loop
      playsInline
      preload="metadata"
      controls
      onError={() => setFailed(true)}
    >
      <track kind="captions" src={CAPTIONS} srcLang="ar" label="العربية" />
    </video>
  );
}
