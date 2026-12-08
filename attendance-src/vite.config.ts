// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, nitro (build-only using cloudflare as a default target),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { VitePWA } from "vite-plugin-pwa";

// Deployed as a GitHub Pages project page: https://<user>.github.io/attendance/
const BASE = "/attendance/";

export default defineConfig({
  tanstackStart: {
    spa: { enabled: true },
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  vite: {
    base: BASE,
    plugins: [
      VitePWA({
        registerType: "autoUpdate",
        injectRegister: null,
        devOptions: { enabled: false },
        filename: "sw.js",
        // Nitro serves dist/client as the public root, so the worker and the
        // manifest must land there to be reachable at /sw.js.
        outDir: "dist/client",
        manifest: {
          name: "متابعة الحضور",
          short_name: "الحضور",
          description: "منصة متابعة الحضور والخدمة — تعمل بدون إنترنت",
          theme_color: "#0b1220",
          background_color: "#0b1220",
          display: "standalone",
          orientation: "portrait",
          lang: "ar",
          dir: "rtl",
          start_url: BASE,
          scope: BASE,
          icons: [
            { src: `${BASE}favicon.ico`, sizes: "64x64 32x32 24x24 16x16", type: "image/x-icon" },
          ],
        },
        workbox: {
          globDirectory: ".output/public",
          globPatterns: ["**/*.{js,css,ico,png,svg,woff,woff2,ttf}"],
          // The app shell is server-rendered, so no HTML file exists to glob.
          // Precache "/" explicitly so ANY route opens with no network at all.
          additionalManifestEntries: [{ url: BASE, revision: `shell-${Date.now()}` }],
          navigateFallback: BASE,
          navigateFallbackDenylist: [/^\/~oauth/, /^\/api\//],
          runtimeCaching: [
            {
              urlPattern: ({ request }) => request.mode === "navigate",
              handler: "NetworkFirst",
              options: { cacheName: "html-pages", networkTimeoutSeconds: 3 },
            },
            {
              urlPattern: ({ url }) => url.origin === self.location.origin && /\.(js|css|woff2?|ttf|png|svg|ico)$/.test(url.pathname),
              handler: "CacheFirst",
              options: { cacheName: "static-assets", expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 } },
            },
          ],
        },
      }),
    ],
  },
});
