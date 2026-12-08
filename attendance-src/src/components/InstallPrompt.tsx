import { useEffect, useState } from "react";
import { Download } from "lucide-react";

type BIP = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

// Permanent install button. Rules:
// - Appears ONLY when the browser itself offers the native install prompt
//   (beforeinstallprompt) — no manual instruction window, ever.
// - Hidden when opened as an installed app / shortcut (any display mode).
// - Hidden forever on the device after a successful install (localStorage flag
//   + getInstalledRelatedApps check).
export function InstallPrompt() {
  const [evt, setEvt] = useState<BIP | null>(null);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const isStandalone = () =>
      ["standalone", "minimal-ui", "fullscreen", "window-controls-overlay"].some((m) =>
        window.matchMedia(`(display-mode: ${m})`).matches,
      ) ||
      (navigator as any).standalone === true;

    const markInstalled = () => {
      try { localStorage.setItem("app_installed", "1"); } catch {}
      if (!cancelled) setHidden(true);
    };

    const evaluate = async () => {
      if (isStandalone()) return setHidden(true);
      try {
        if (localStorage.getItem("app_installed") === "1") return setHidden(true);
      } catch {}
      // Chrome/Android: ask the browser directly if the app is already installed.
      const related = (navigator as any).getInstalledRelatedApps;
      if (typeof related === "function") {
        try {
          const apps = await related.call(navigator);
          if (apps && apps.length > 0) return markInstalled();
        } catch {}
      }
      // Otherwise wait for the browser to be ready with the native prompt;
      // if `beforeinstallprompt` already fired and we captured it, show.
      if (!cancelled && evtRef) { setEvt(evtRef); setHidden(false); }
    };

    let evtRef: BIP | null = null;
    const on = (e: Event) => {
      e.preventDefault();
      evtRef = e as BIP;
      if (!cancelled && !isStandalone()) { setEvt(evtRef); setHidden(false); }
    };
    const onMode = () => { if (isStandalone()) setHidden(true); };

    const mqs = ["standalone", "minimal-ui", "fullscreen", "window-controls-overlay"].map((m) =>
      window.matchMedia(`(display-mode: ${m})`),
    );
    mqs.forEach((mq) => mq.addEventListener?.("change", onMode));
    window.addEventListener("beforeinstallprompt", on);
    window.addEventListener("appinstalled", markInstalled);
    evaluate();

    return () => {
      cancelled = true;
      mqs.forEach((mq) => mq.removeEventListener?.("change", onMode));
      window.removeEventListener("beforeinstallprompt", on);
      window.removeEventListener("appinstalled", markInstalled);
    };
  }, []);

  if (hidden || !evt) return null;

  const install = async () => {
    await evt.prompt();
    const choice = await evt.userChoice;
    if (choice.outcome === "accepted") {
      try { localStorage.setItem("app_installed", "1"); } catch {}
    }
    setEvt(null);
  };

  return (
    <button
      onClick={install}
      className="fixed inset-x-3 bottom-3 z-50 mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-primary/30 bg-primary px-4 py-3 text-start text-primary-foreground shadow-lg print:hidden"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-foreground/20">
        <Download className="h-5 w-5 animate-bounce" />
      </span>
      <span className="flex-1 leading-tight">
        <span className="block text-sm font-bold">ثبّت التطبيق على جهازك</span>
        <span className="block text-[11px] opacity-90">اضغط هنا للتثبيت بسرعة</span>
      </span>
      <span className="text-lg font-bold animate-pulse">⬇</span>
    </button>
  );
}
