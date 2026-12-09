/**
 * A page loaded before a deploy asks for a JavaScript file the new deploy replaced, and the import
 * fails with "Failed to fetch dynamically imported module". Nothing is wrong with his data: the
 * page just needs to be fetched again. This reloads once, and remembers that it reloaded so a
 * genuinely broken build cannot put the app in a reload loop.
 */
const KEY = "studley.chunkReloadAt";
// No cooldown: a deploy must be picked up at once, even when two deploys land a minute apart.
// The loop guard is one reload per page load plus a hard cap across reloads.
const WINDOW_MS = 60_000;
const MAX_RELOADS = 3;
let reloadedThisLoad = false;

const isChunkError = (text: string) =>
  /dynamically imported module|Importing a module script failed|Loading chunk|ChunkLoadError|Failed to fetch/i.test(text);

function reloadOnce(): boolean {
  if (reloadedThisLoad) return false;
  reloadedThisLoad = true;
  try {
    const now = Date.now();
    const prev = JSON.parse(sessionStorage.getItem(KEY) ?? "[]") as unknown;
    const stamps = (Array.isArray(prev) ? prev : []).filter(
      (at): at is number => typeof at === "number" && now - at < WINDOW_MS,
    );
    if (stamps.length >= MAX_RELOADS) return false;
    stamps.push(now);
    sessionStorage.setItem(KEY, JSON.stringify(stamps));
  } catch {
    /* private mode: the per-load guard alone still stops a loop */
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
}
