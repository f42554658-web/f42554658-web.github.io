import { useEffect, useState } from "react";
import { LiturgicalCountdown } from "./LiturgicalCountdown";
import { getShowCountdownLocal, fetchShowCountdown, type CountdownPlace } from "@/lib/app-settings";

/**
 * Countdown gate that respects the admin toggle for a given place
 * ("gate" = landing page, "portal" = inside portal dashboard).
 * Listens for live changes from the admin panel (same device) and
 * re-fetches from the cloud on mount (other devices).
 */
export function CountdownGate({ place, className }: { place: CountdownPlace; className?: string }) {
  const [show, setShow] = useState<boolean | null>(null); // null = until first read
  useEffect(() => {
    setShow(getShowCountdownLocal(place));
    void fetchShowCountdown(place).then(setShow);
    const h = () => setShow(getShowCountdownLocal(place));
    window.addEventListener("app-settings", h);
    return () => window.removeEventListener("app-settings", h);
  }, [place]);
  if (show === null) return null; // avoid flash before settings load
  return show ? <div className={className}><LiturgicalCountdown /></div> : null;
}
