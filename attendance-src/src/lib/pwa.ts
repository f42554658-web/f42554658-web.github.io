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

/** Tell the page when a newer build has taken over, so it can offer a refresh.
 *  The service worker activates a new version immediately (skipWaiting +
 *  clientsClaim), which means the page on screen is the only stale part. */
export function watchForUpdates() {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  let announced = false;
  const announce = () => {
    if (announced) return;
    announced = true;
    window.dispatchEvent(new Event("app-update-ready"));
  };
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadController) announce();
  });
  navigator.serviceWorker.getRegistration().then((reg) => {
    if (!reg) return;
    reg.addEventListener("updatefound", () => {
      const sw = reg.installing;
      if (!sw) return;
      sw.addEventListener("statechange", () => {
        if (sw.state === "installed" && navigator.serviceWorker.controller) announce();
      });
    });
    void reg.update().catch(() => {});
  }).catch(() => {});
}

export function applyUpdate() {
  try { window.location.reload(); } catch { /* ignore */ }
}
