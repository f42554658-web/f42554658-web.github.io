/**
 * A page loaded before a deploy asks for a JavaScript file the new deploy replaced, and the import
 * fails with "Failed to fetch dynamically imported module". Nothing is wrong with his data: the
 * page just needs to be fetched again. This reloads once, and remembers that it reloaded so a
 * genuinely broken build cannot put the app in a reload loop.
 */
const KEY = "studley.chunkReloadAt";
const WINDOW_MS = 60_000;

const isChunkError = (text: string) =>
  /dynamically imported module|Importing a module script failed|Loading chunk|ChunkLoadError|Failed to fetch/i.test(text);

function reloadOnce(): boolean {
  try {
    const last = Number(sessionStorage.getItem(KEY) ?? "0");
    if (Number.isFinite(last) && last && Date.now() - last < WINDOW_MS) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return false;
  }
  location.reload();
  return true;
}

export function installChunkReload() {
  if (typeof window === "undefined") return;
  // Vite fires this when a dynamic import's preload fails — the common stale-page case.
  window.addEventListener("vite:preloadError", (e) => {
    e.preventDefault();
    reloadOnce();
  });
  window.addEventListener("unhandledrejection", (e) => {
    const reason = (e as PromiseRejectionEvent).reason as { message?: string } | string | undefined;
    const text = typeof reason === "string" ? reason : reason?.message ?? "";
    if (isChunkError(text)) reloadOnce();
  });
  window.addEventListener("error", (e) => {
    if (isChunkError(String((e as ErrorEvent).message ?? ""))) reloadOnce();
  });
  // A page that loaded cleanly clears the flag, so the next deploy can reload it again.
  window.setTimeout(() => {
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      /* private mode */
    }
  }, 10_000);
}
