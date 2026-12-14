// Offline worker for Studley AI.
// - Claims the open page the moment it activates, so a new deploy takes over at once.
// - Asks the network first for the HTML shell, so a new build is picked up on the first load.
// - Serves the hashed build assets from cache, which is what makes the app work offline.
const VERSION = "v35";
const SHELL = `shell-${VERSION}`;
const ASSETS = `assets-${VERSION}`;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      // A failed fetch here must not block the install: the app may be installed while offline.
      try {
        await cache.add(new Request("/index.html", { cache: "reload" }));
      } catch {
        /* offline install */
      }
      // Every file the build produced, listed by the deploy: the whole app then opens with
      // no network, not just the page he happened to visit.
      try {
        const res = await fetch("/asset-manifest.json", { cache: "reload" });
        const list = res.ok ? await res.json() : [];
        const assets = await caches.open(ASSETS);
        await Promise.all(list.map((url) => assets.add(url).catch(() => undefined)));
      } catch {
        /* offline install */
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([SHELL, ASSETS]);
      const names = await caches.keys();
      await Promise.all(names.filter((name) => !keep.has(name)).map((name) => caches.delete(name)));
      await self.clients.claim();
    })(),
  );
});

function isAsset(url) {
  return url.pathname.startsWith("/assets/") || /\.(?:js|css|woff2|png|svg|ico|webmanifest)$/.test(url.pathname);
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // A standalone page that is not part of this app (under /lacto/) goes straight to the
  // network, so opening it can never replace the app shell in the offline cache.
  if (url.pathname.startsWith("/lacto")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(request, { cache: "reload" });
          if (fresh && fresh.ok) {
            const cache = await caches.open(SHELL);
            void cache.put("/index.html", fresh.clone());
            return fresh;
          }
          // GitHub Pages answers deep links with the same app shell under a 404 status.
          if (fresh && (fresh.headers.get("content-type") ?? "").includes("text/html")) return fresh;
        } catch {
          /* offline: fall through to the cached shell */
        }
        const cache = await caches.open(SHELL);
        const cached = (await cache.match("/index.html")) ?? (await cache.match("/_shell.html"));
        return cached ?? Response.error();
      })(),
    );
    return;
  }

  if (isAsset(url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(ASSETS);
        const cached = await cache.match(request);
        if (cached) {
          // Serve at once, but refresh in the background: a cached script from an
          // older build must not stay in use for the rest of the day.
          void fetch(request)
            .then((fresh) => {
              if (fresh && fresh.ok) void cache.put(request, fresh.clone());
            })
            .catch(() => undefined);
          return cached;
        }
        const fresh = await fetch(request);
        if (fresh && fresh.ok) void cache.put(request, fresh.clone());
        // A script from an older build whose file is gone: answer with a stub that reloads once
        // into the current build, instead of a red "failed to fetch" box.
        if (fresh && fresh.status === 404 && /\.js$/.test(url.pathname)) {
          return new Response(
            'if(!sessionStorage.getItem("studley.swReload")){sessionStorage.setItem("studley.swReload","1");location.reload()}export default {};',
            { headers: { "Content-Type": "text/javascript; charset=utf-8" } },
          );
        }
        return fresh;
      })(),
    );
  }
});

// --- Reminders -------------------------------------------------------------
// The scheduled function pushes a task's start time here, so the notification
// arrives with the app closed. The payload is JSON: { title, body, url, tag }.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "Studley AI";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      // The app's own mark: the icon is the coloured app icon, the badge is the
      // white brain glyph Android tints (a full-colour badge shows as a blank square).
      icon: "/icon-192.png",
      badge: "/badge.png",
      // The large picture in the expanded notification: the same app mark, so the
      // big square on the right is the logo instead of an empty white box.
      image: "/icon-512.png",
      tag: data.tag || "studley-reminder",
      dir: "rtl",
      lang: "ar",
      data: { url: data.url || "/plan" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/plan";
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of all) {
        if (new URL(client.url).pathname === url && "focus" in client) return client.focus();
      }
      return self.clients.openWindow(url);
    })(),
  );
});
