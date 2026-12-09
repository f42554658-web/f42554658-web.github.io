import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  type ErrorComponentProps,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { I18nProvider, useI18n } from "../lib/i18n";
import { useOnline } from "../lib/use-online";
import { Shell } from "../components/studley";
import { Assistant } from "../components/assistant";
import { registerOffline } from "../lib/sw-register";
import { installChunkReload } from "../lib/chunk-reload";
import { PanelBoundary } from "../components/boundary";
import { Tutorial } from "../components/tutorial";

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

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          الصفحة دي مش قادرة تفتح
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          حصل خطأ ومفيش حاجة من بياناتك اتأثرت. جرّب تحديث الصفحة، ولو المشكلة فضلت ارجع للمكتبة.
        </p>
        <p className="mt-1 text-[11px] text-muted-foreground" dir="ltr">
          This page failed to load. Your data is untouched — reload to try again.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            جرّب تاني
          </button>
          <button
            onClick={() => location.reload()}
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            حدّث الصفحة
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            المكتبة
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
      { title: "Studley AI" },
      { name: "description", content: "Studley AI study platform" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Readex+Pro:wght@300;400;500;600;700&family=Reem+Kufi:wght@500;700&family=Baloo+Bhaijaan+2:wght@500;600;700;800&display=swap" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <head>
        <HeadContent />
        <script
          // Applies the saved theme before the first paint so a dark-mode phone never flashes white.
          dangerouslySetInnerHTML={{
            __html:
              'try{var r=localStorage.getItem("studley.theme");var t=r?r.replace(/^"|"$/g,""):(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");if(t==="dark"){document.documentElement.classList.add("dark");document.documentElement.style.colorScheme="dark"}}catch(e){}',
          }}
        />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

/** Says what still works with no connection, instead of leaving a half-drawn page. */
function OfflineBar() {
  const online = useOnline();
  const { tr } = useI18n();
  if (online) return null;
  return (
    <div
      role="status"
      className="sticky top-0 z-40 border-b border-border bg-accent px-3 py-1.5 text-center text-[11px] font-semibold leading-snug text-accent-foreground"
    >
      {tr(
        "مفيش نت: المكتبة والبطاقات والأسئلة والشرح المحفوظ شغالين من جهازك. المدرس الذكي والتوليد محتاجين اتصال.",
        "No internet: your library, cards, quizzes and saved explanations work from your device. The tutor and anything generated need a connection.",
      )}
    </div>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  useEffect(() => {
    // A page left open across a deploy asks for a JavaScript file that no longer exists; this
    // reloads it once instead of showing a dead page.
    installChunkReload();
    void registerOffline();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <I18nProvider>
        <Shell>
          <OfflineBar />
          <Assistant />
          <PanelBoundary key="tour">
            <Tutorial />
          </PanelBoundary>
          <PanelBoundary key={pathname}>
            <Outlet />
          </PanelBoundary>
        </Shell>
      </I18nProvider>
    </QueryClientProvider>
  );
}
