/**
 * One reload into the current build when the page is holding an old one.
 * A deploy replaces the hashed files, so a page left open across a deploy asks for a
 * chunk that no longer exists. Instead of showing that error, reload once into the
 * build the server is actually serving now. The guard stops a reload loop when the
 * new build is broken too.
 */
const KEY = "studley.reloadedForStaleBuild";
// No cooldown between reloads: a deploy must be picked up at once, even when two
// deploys land a minute apart. The loop guard is per page load (one reload each)
// plus a hard cap across reloads, so a build that is genuinely broken still stops.
const WINDOW_MS = 60_000;
const MAX_RELOADS = 3;
let reloadedThisLoad = false;

const looksStale = (message: string) =>
  /dynamically imported module|Importing a module script failed|Loading chunk .* failed|Unable to preload CSS/i.test(message);

function reloadOnce(reason: string) {
  if (reloadedThisLoad) return;
  reloadedThisLoad = true;
  try {
    const now = Date.now();
    const raw = JSON.parse(sessionStorage.getItem(KEY) ?? "[]") as unknown;
    const stamps = (Array.isArray(raw) ? raw : []).filter(
      (at): at is number => typeof at === "number" && now - at < WINDOW_MS,
    );
    if (stamps.length >= MAX_RELOADS) return;
    stamps.push(now);
    sessionStorage.setItem(KEY, JSON.stringify(stamps));
  } catch {
    /* storage blocked: the per-load guard alone still stops a loop */
  }
  console.warn("[studley] stale build, reloading:", reason);
  location.reload();
}

let installed = false;

export function installStaleBuildGuard() {
  if (installed || typeof window === "undefined") return;
  installed = true;

  // Vite's own signal for a failed lazy import.
  window.addEventListener("vite:preloadError", (event) => {
    event.preventDefault();
    reloadOnce("vite:preloadError");
  });

  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason as { message?: string } | string | undefined;
    const message = typeof reason === "string" ? reason : (reason?.message ?? "");
    if (looksStale(message)) reloadOnce(message);
  });

  window.addEventListener("error", (event) => {
    if (looksStale(event.message ?? "")) reloadOnce(event.message ?? "");
  });
}
