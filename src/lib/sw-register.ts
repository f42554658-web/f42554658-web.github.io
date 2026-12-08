// Single place that registers the offline service worker (published app only).
let reloaded = false;

export async function registerOffline() {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  const h = location.hostname;
  const refused =
    !import.meta.env.PROD ||
    window.self !== window.top ||
    h.startsWith("id-preview--") ||
    h.startsWith("preview--") ||
    h === "lovableproject.com" || h.endsWith(".lovableproject.com") ||
    h === "lovableproject-dev.com" || h.endsWith(".lovableproject-dev.com") ||
    h === "beta.lovable.dev" || h.endsWith(".beta.lovable.dev") ||
    new URLSearchParams(location.search).get("sw") === "off";
  if (refused) {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.filter((r) => r.active?.scriptURL.endsWith("/sw.js")).map((r) => r.unregister()));
    return;
  }
  try {
    // updateViaCache none: GitHub Pages caches sw.js for ten minutes, and a
    // cached copy would delay the next deploy from taking over.
    const reg = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
    void reg.update().catch(() => { /* ignore */ });
    // When a new worker takes over a page that was already controlled, that page is
    // still running the old build: reload once so he lands on the new one.
    if (navigator.serviceWorker.controller) {
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (reloaded) return;
        reloaded = true;
        location.reload();
      });
    }
  } catch {
    /* ignore */
  }
}
