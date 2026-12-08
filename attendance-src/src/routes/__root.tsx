import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  useRouterState,
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { AppNav } from "@/components/AppNav";
import { Toaster } from "sonner";
import { I18nProvider, LangToggle } from "@/lib/i18n";
import { ThemeProvider, ThemeToggle } from "@/lib/theme";
import { PortalGate } from "@/components/PortalGate";
import { BroadcastMessages } from "@/components/BroadcastMessages";
import { InstallPrompt } from "@/components/InstallPrompt";
import { UpdateBanner } from "@/components/UpdateBanner";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href={import.meta.env.BASE_URL}
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "theme-color", content: "#0b1220" },
      { title: "QR Attendance — Offline" },
      {
        name: "description",
        content:
          "Offline QR attendance scanner. Track students by session and stage, compare continuity, and export Excel reports.",
      },
      { property: "og:title", content: "QR Attendance — Offline" },
      {
        property: "og:description",
        content: "Offline QR attendance scanner with Excel export per session.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: "QR Attendance — Offline" },
      { name: "description", content: "Attendance Keeper scans QR codes to track student attendance offline, classifying them by date and time." },
      { property: "og:description", content: "Attendance Keeper scans QR codes to track student attendance offline, classifying them by date and time." },
      { name: "twitter:description", content: "Attendance Keeper scans QR codes to track student attendance offline, classifying them by date and time." },
      { property: "og:image", content: "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/f1c3c260-5a48-471c-8607-d9283da17251/id-preview-86306dc6--cde0e795-8f26-45ec-ad74-c9ea436d0433.lovable.app-1781696063575.png" },
      { name: "twitter:image", content: "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/f1c3c260-5a48-471c-8607-d9283da17251/id-preview-86306dc6--cde0e795-8f26-45ec-ad74-c9ea436d0433.lovable.app-1781696063575.png" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "manifest", href: `${import.meta.env.BASE_URL}manifest.webmanifest` },
      { rel: "apple-touch-icon", href: `${import.meta.env.BASE_URL}favicon.ico` },
      { rel: "icon", href: `${import.meta.env.BASE_URL}favicon.ico` },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl" translate="no" className="notranslate">
      <head>
        <meta name="google" content="notranslate" />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const standalone = pathname.startsWith("/youth") || pathname.startsWith("/honor");

  useEffect(() => {
    let cancelled = false;
    let stopDismiss = () => {};
    (async () => {
      try {
        const { startSync } = await import("@/lib/sync");
        if (!cancelled) startSync();
      } catch (e) {
        console.warn("[sync] failed to start", e);
      }
      try {
        const { registerPWA, watchForUpdates } = await import("@/lib/pwa");
        if (!cancelled) { await registerPWA(); watchForUpdates(); }
      } catch (e) { console.warn("[pwa] failed", e); }
      try {
        const { autoDismissBadge } = await import("@/lib/auto-dismiss-badge");
        if (!cancelled) stopDismiss = autoDismissBadge();
      } catch (e) { console.warn("[badge] failed", e); }
    })();
    return () => {
      cancelled = true;
      stopDismiss();
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <I18nProvider>
          <div className="min-h-screen bg-background text-foreground">
            <div className="fixed start-3 top-3 z-50 flex items-center gap-2">
              <ThemeToggle />
              <LangToggle />
            </div>
            {standalone ? <Outlet /> : <PortalGate>
              <Outlet />
              <BroadcastMessages />
              <AppNav />
            </PortalGate>}
            <Toaster position="top-center" richColors closeButton />
            <InstallPrompt />
            <UpdateBanner />
          </div>
        </I18nProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
