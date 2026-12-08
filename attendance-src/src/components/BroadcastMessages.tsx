import { useEffect, useState } from "react";
import { X, Megaphone } from "lucide-react";
import { portalDb } from "@/lib/portal-client";
import { getActivePortal } from "@/lib/portals";

interface Msg { id: string; portal_id: string | null; body: string; tone: string; created_at: string }

const DISMISS_KEY = "dismissed_msgs";
function getDismissed(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(DISMISS_KEY) || "[]")); } catch { return new Set(); }
}
function addDismissed(id: string) {
  const s = getDismissed(); s.add(id);
  localStorage.setItem(DISMISS_KEY, JSON.stringify([...s]));
}

export function BroadcastMessages() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [dismissed, setDismissed] = useState<Set<string>>(() => getDismissed());
  const portal = getActivePortal();

  const load = async () => {
    if (!portal) return;
    try {
      const { data } = await portalDb().from("portal_messages").select("*")
        .or(`portal_id.eq.${portal},portal_id.is.null`)
        .order("created_at", { ascending: false }).limit(10);
      if (data) setMsgs(data as Msg[]);
    } catch (e) { console.warn("[msgs] load", e); }
  };

  useEffect(() => {
    void load();
    const onChange = () => void load();
    window.addEventListener("portal-messages-changed", onChange);
    window.addEventListener("portal-change", onChange);
    const t = window.setInterval(load, 60000);
    return () => {
      window.removeEventListener("portal-messages-changed", onChange);
      window.removeEventListener("portal-change", onChange);
      window.clearInterval(t);
    };
  }, [portal]);

  const dismiss = (id: string) => {
    addDismissed(id);
    setDismissed(new Set(getDismissed()));
  };

  const visible = msgs.filter((m) => !dismissed.has(m.id));
  if (!visible.length) return null;

  return (
    <div className="fixed bottom-20 left-1/2 z-40 flex w-full max-w-md -translate-x-1/2 flex-col gap-2 px-3 print:hidden">
      {visible.map((m) => {
        const tone = m.tone === "warning" ? "border-amber-400 bg-amber-50 text-amber-900 dark:bg-amber-950/60 dark:text-amber-100"
                   : m.tone === "success" ? "border-emerald-400 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-100"
                   : "border-sky-400 bg-sky-50 text-sky-900 dark:bg-sky-950/60 dark:text-sky-100";
        return (
          <div key={m.id} className={`flex items-start gap-2 rounded-xl border p-3 text-xs shadow-lg backdrop-blur ${tone}`}>
            <Megaphone className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="flex-1 whitespace-pre-wrap leading-relaxed">{m.body}</div>
            <button onClick={() => dismiss(m.id)} aria-label="إغلاق" className="rounded-full p-1 hover:bg-black/10 dark:hover:bg-white/10">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
