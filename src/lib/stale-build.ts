/**
 * One reload into the current build when the page is holding an old one.
 * A deploy replaces the hashed files, so a page left open across a deploy asks for a
 * chunk that no longer exists. Instead of showing that error, reload once into the
 * build the server is actually serving now. The guard stops a reload loop when the
 * new build is broken too.
 */
const KEY = "studley.reloadedForStaleBuild";
const COOLDOWN_MS = 60_000;

const looksStale = (message: string) =>
  /dynamically imported module|Importing a module script failed|Loading chunk .* failed|Unable to preload CSS/i.test(message);

function reloadOnce(reason: string) {
  try {
    const last = Number(sessionStorage.getItem(KEY) ?? "0");
    if (Date.now() - last < COOLDOWN_MS) return;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return;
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
