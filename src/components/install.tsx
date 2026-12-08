import { useCallback, useEffect, useState } from "react";
import { Download, X } from "lucide-react";
import { readLocal, writeLocal } from "@/lib/store";

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice?: Promise<{ outcome: string }> };

const DISMISS = "studley.install.dismissed";
const EVENT = "studley:install";

/** Ask the install button to run, from anywhere (the tour uses this). */
export function requestInstall() {
  try {
    window.dispatchEvent(new Event(EVENT));
  } catch {
    /* never a reason for the app to fail */
  }
}

/** True when the app is already running as an installed app, not a browser tab. */
function alreadyInstalled() {
  try {
    return (
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true
    );
  } catch {
    return false;
  }
}

/**
 * A floating "install the app" button. It uses the browser's own install prompt when Chrome
 * offers one, and falls back to two short lines of instructions when it does not. It never
 * shows once the app is installed, and it sits above the bottom navigation.
 */
export function InstallButton() {
  const [prompt, setPrompt] = useState<PromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [hidden, setHidden] = useState(true);
  const [help, setHelp] = useState(false);

  const act = useCallback(async () => {
    if (!prompt) {
      setHelp(true);
      return;
    }
    try {
      await prompt.prompt();
      await prompt.userChoice;
    } catch {
      setHelp(true);
    }
    setPrompt(null);
  }, [prompt]);

  useEffect(() => {
    setInstalled(alreadyInstalled());
    try {
      setHidden(readLocal<boolean>(DISMISS, false));
    } catch {
      setHidden(false);
    }
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as PromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPrompt(null);
      setHelp(false);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  useEffect(() => {
    const run = () => {
      setHidden(false);
      void act();
    };
    window.addEventListener(EVENT, run);
    return () => window.removeEventListener(EVENT, run);
  }, [act]);

  const close = () => {
    setHidden(true);
    setHelp(false);
    try {
      writeLocal(DISMISS, true);
    } catch {
      /* it stays hidden for this visit either way */
    }
  };

  if (installed || hidden) return null;

  return (
    <div className="fixed bottom-20 left-3 z-40 print:hidden lg:bottom-4" data-tour="install">
      {help ? (
        <div className="w-64 rounded-2xl border border-border bg-card p-3 shadow-xl">
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs leading-6 text-muted-foreground">
              من قائمة المتصفح اختار «إضافة إلى الشاشة الرئيسية» — على آيفون: زر المشاركة، ثم «إضافة إلى الشاشة الرئيسية».
            </p>
            <button type="button" onClick={close} className="rounded-lg p-1 text-muted-foreground hover:bg-muted" aria-label="إغلاق">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-1 rounded-full border border-border bg-card p-1 shadow-xl">
          <button
            type="button"
            onClick={() => void act()}
            className="flex items-center gap-1.5 rounded-full bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground"
          >
            <Download className="h-3.5 w-3.5" />
            ثبّت التطبيق
          </button>
          <button type="button" onClick={close} className="rounded-full p-1.5 text-muted-foreground hover:bg-muted" aria-label="إغلاق">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
