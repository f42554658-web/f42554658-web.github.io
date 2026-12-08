// Guarded PWA service worker registration.
// Only registers in production browsers on the real deployed origin.
// Unregisters stale workers in dev / Lovable preview / kill-switch.

const APP_SW_PATH = `${import.meta.env.BASE_URL}sw.js`;

function isRefusedContext(): boolean {
  if (typeof window === "undefined") return true;
  if (!import.meta.env.PROD) return true;
  try { if (window.self !== window.top) return true; } catch { return true; }
  const h = window.location.hostname;
  if (h.startsWith("id-preview--") || h.startsWith("preview--")) return true;
  if (h === "lovableproject.com" || h.endsWith(".lovableproject.com")) return true;
  if (h === "lovableproject-dev.com" || h.endsWith(".lovableproject-dev.com")) return true;
  if (h === "beta.lovable.dev" || h.endsWith(".beta.lovable.dev")) return true;
  if (new URLSearchParams(window.location.search).get("sw") === "off") return true;
  return false;
}

async function unregisterAppWorkers() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    for (const r of regs) {
      const url = r.active?.scriptURL || r.installing?.scriptURL || r.waiting?.scriptURL || "";
      if (url.endsWith(APP_SW_PATH)) { try { await r.unregister(); } catch {} }
    }
  } catch {}
}

export async function registerPWA() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  if (isRefusedContext()) { await unregisterAppWorkers(); return; }
  try {
    await navigator.serviceWorker.register(APP_SW_PATH, { scope: import.meta.env.BASE_URL });
  } catch (e) { console.warn("[pwa] register failed", e); }
}
