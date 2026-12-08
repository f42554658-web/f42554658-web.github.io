import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { applyUpdate } from "@/lib/pwa";

/** Shown when a newer build has taken over the app: the page on screen is the
 *  only old part left, so one tap reloads it. */
export function UpdateBanner() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const on = () => setReady(true);
    window.addEventListener("app-update-ready", on);
    return () => window.removeEventListener("app-update-ready", on);
  }, []);
  if (!ready) return null;
  return (
    <button
      onClick={applyUpdate}
      className="fixed inset-x-3 bottom-3 z-[60] mx-auto flex max-w-md items-center justify-center gap-2 rounded-2xl border border-primary/40 bg-primary px-4 py-3 text-sm font-bold text-primary-foreground shadow-lg print:hidden"
    >
      <RefreshCw className="h-4 w-4" />
      نسخة جديدة جاهزة — اضغط للتحديث
    </button>
  );
}
