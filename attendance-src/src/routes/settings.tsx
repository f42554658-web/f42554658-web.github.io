import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useI18n, LangToggle } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { Moon, Sun, Info, Shield, Trash2, KeyRound, LogOut } from "lucide-react";
import { purgeOlderThan } from "@/lib/db";
import { SyncIndicator } from "@/components/SyncIndicator";
import { toast } from "sonner";
import {
  getActivePortal, getPortalDef, getPortalPassword, setPortalPassword, clearActivePortal,
} from "@/lib/portals";

export const Route = createFileRoute("/settings")({
  head: () => ({ meta: [{ title: "الإعدادات — إدارة الخدمة" }] }),
  component: SettingsPage,
});

function SettingsPage() {
  const { t } = useI18n();
  const { theme, toggle } = useTheme();
  const [busy, setBusy] = useState(false);
  const activeId = getActivePortal();
  const activeDef = activeId ? getPortalDef(activeId) : null;
  const [oldPwd, setOldPwd] = useState("");
  const [newPwd, setNewPwd] = useState("");

  async function handleCleanup() {
    if (!confirm(t("cleanup_confirm"))) return;
    setBusy(true);
    try {
      const r = await purgeOlderThan(12);
      toast.success(`${t("cleanup_done")}: ${r.sessions} جلسة · ${r.scans} مسحة · ${r.months} أرشيف`);
    } finally {
      setBusy(false);
    }
  }

  function changePwd() {
    if (!activeId) return;
    if (oldPwd !== getPortalPassword(activeId)) return toast.error("كلمة السر الحالية غير صحيحة");
    if (newPwd.length < 4) return toast.error("الجديدة قصيرة جدًا");
    try {
      setPortalPassword(activeId, newPwd);
      setOldPwd(""); setNewPwd("");
      toast.success("تم تغيير كلمة السر");
    } catch { toast.error("فشل الحفظ"); }
  }

  return (
    <div className="mx-auto max-w-xl space-y-5 px-4 pb-24 pt-16">
      <header>
        <h1 className="text-2xl font-bold">{t("settings")}</h1>
        {activeDef && (
          <p className="mt-1 text-sm text-muted-foreground">{activeDef.emoji} {activeDef.nameAr}</p>
        )}
      </header>

      <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <Row label={t("dark_mode")}>
          <button onClick={toggle} className="flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-accent">
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            {theme === "dark" ? "Light" : "Dark"}
          </button>
        </Row>
        <Row label={t("language_setting")}>
          <LangToggle />
        </Row>
      </section>

      <SyncIndicator variant="panel" />

      {activeId && (
        <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold">كلمة سر البورتال</h2>
          </div>
          <input type="password" placeholder="كلمة السر الحالية" value={oldPwd}
            onChange={(e) => setOldPwd(e.target.value)}
            className="w-full rounded-lg border bg-background px-3 py-2 text-sm" />
          <input type="password" placeholder="كلمة السر الجديدة" value={newPwd}
            onChange={(e) => setNewPwd(e.target.value)}
            className="w-full rounded-lg border bg-background px-3 py-2 text-sm" />
          <button onClick={changePwd}
            className="w-full rounded-lg bg-primary py-2 text-sm font-medium text-primary-foreground hover:opacity-90">
            تغيير كلمة السر
          </button>
        </section>
      )}

      <section className="rounded-2xl border border-border bg-card p-4">
        <button
          onClick={() => clearActivePortal()}
          className="flex w-full items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium hover:bg-accent"
        >
          <LogOut className="h-4 w-4" /> تسجيل الخروج من البورتال
        </button>
      </section>


      <section className="space-y-2 rounded-2xl border border-border bg-card p-4">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">{t("data_safety")}</h2>
        </div>
        <p className="text-sm text-muted-foreground">{t("data_safety_desc")}</p>
        <button
          onClick={handleCleanup}
          disabled={busy}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-destructive/30 px-3 py-2 text-sm font-medium text-destructive hover:bg-destructive/10 disabled:opacity-50"
        >
          <Trash2 className="h-4 w-4" /> {t("cleanup_year")}
        </button>
      </section>

      <section className="space-y-2 rounded-2xl border border-border bg-card p-4">
        <div className="flex items-center gap-2">
          <Info className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">{t("about")}</h2>
        </div>
        <p className="text-sm text-muted-foreground">{t("about_desc")}</p>
        <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
          <li>• Offline-first (IndexedDB)</li>
          <li>• الخدام / المخدومون / النشاطات</li>
          <li>• Excel + PDF + Backup JSON</li>
          <li>• أرشفة تلقائية شهرية</li>
        </ul>
      </section>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <p className="text-sm font-medium">{label}</p>
      {children}
    </div>
  );
}
