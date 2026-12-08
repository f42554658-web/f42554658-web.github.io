import { Link } from "@tanstack/react-router";
import { ScanLine, Users, LayoutDashboard, QrCode, FileBarChart, Settings, UserCog, CalendarHeart, LogOut, RefreshCw, Ticket } from "lucide-react";

import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { SyncIndicator } from "./SyncIndicator";
import { getActivePortal, getPortalDef, clearActivePortal } from "@/lib/portals";
import { syncNow } from "@/lib/sync";
import { toast } from "sonner";

const items = [
  { to: "/", labelKey: "nav_home", icon: LayoutDashboard },
  { to: "/scan", labelKey: "nav_scan", icon: ScanLine },
  { to: "/students", labelKey: "nav_students", icon: Users },
  { to: "/servants", labelKey: "nav_servants", icon: UserCog },
  { to: "/activities", labelKey: "nav_activities", icon: CalendarHeart },
  { to: "/coupons", labelKey: "nav_coupons", icon: Ticket },
  { to: "/qrcodes", labelKey: "nav_qrcodes", icon: QrCode },
  { to: "/sessions", labelKey: "nav_sessions", icon: FileBarChart },
  { to: "/settings", labelKey: "nav_settings", icon: Settings },
] as const;

export function AppNav() {
  const { t } = useI18n();
  const [portal, setPortal] = useState(getActivePortal());

  useEffect(() => {
    const onChange = () => setPortal(getActivePortal());
    window.addEventListener("portal-change", onChange);
    return () => window.removeEventListener("portal-change", onChange);
  }, []);

  const def = portal ? getPortalDef(portal) : null;


  return (
    <>
      <div className="fixed top-2 end-2 z-50 flex items-center gap-1.5 print:hidden">
        {def && (
          <span className={`rounded-full bg-gradient-to-br ${def.color} px-2 py-1 text-[10px] font-medium text-white shadow`}>
            {def.emoji} {def.nameAr}
          </span>
        )}
        <SyncIndicator />
        {portal && (
          <>
            <button
              onClick={async () => { toast.loading("جاري المزامنة…", { id: "sync" }); try { await syncNow(); toast.success("تمت المزامنة", { id: "sync" }); } catch { toast.error("فشلت المزامنة", { id: "sync" }); } }}
              aria-label="مزامنة الآن"
              title="مزامنة الآن"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-border bg-card/80 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => { if (confirm("تسجيل الخروج من البورتال؟")) clearActivePortal(); }}
              aria-label="تسجيل الخروج"
              title="تسجيل الخروج"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-border bg-card/80 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </>
        )}
      </div>
      <nav className="fixed bottom-0 left-0 right-0 z-50 border-t border-border bg-card/95 backdrop-blur print:hidden">
        <ul className="mx-auto flex max-w-2xl items-stretch justify-between overflow-x-auto">
          {items.map(({ to, labelKey, icon: Icon }) => (
            <li key={to} className="flex-1 min-w-[44px]">
              <Link
                to={to}
                activeOptions={{ exact: to === "/" }}
                className="flex flex-col items-center gap-0.5 py-2.5 text-[9px] font-medium text-muted-foreground transition-colors hover:text-foreground"
                activeProps={{ className: "text-primary" }}
              >
                <Icon className="h-5 w-5" />
                {t(labelKey as never)}
              </Link>
            </li>
          ))}
        </ul>


      </nav>
    </>
  );
}
