import { Link, useLocation } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { BookOpen, Brain, CalendarClock, GraduationCap, Layers, ListChecks, Network, TrendingUp, Volume2, Square, Languages, KeyRound, Search, Plus, Grid2X2, ScanLine, Headphones, Pause, Play } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { KEYS, useDocs, useLocal } from "@/lib/store";

const NAV = [
  { to: "/library", k: "library", icon: BookOpen },
  { to: "/tutor", k: "tutor", icon: GraduationCap },
  { to: "/flashcards", k: "flashcards", icon: Layers },
  { to: "/quiz", k: "quiz", icon: ListChecks },
  { to: "/mindmap", k: "mindmap", icon: Network },
  { to: "/plan", k: "plan", icon: CalendarClock },
  { to: "/progress", k: "progress", icon: TrendingUp },
] as const;

export function Shell({ children }: { children: ReactNode }) {
  const { t, tr, lang, setLang } = useI18n();
  const [key, , ready] = useLocal<string>(KEYS.apiKey, "");
  const [searchOpen, setSearchOpen] = useState(false);
  const [audioOn, setAudioOn] = useState(false);
  const [audioTitle, setAudioTitle] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const loc = useLocation();
  const onHome = loc.pathname === "/";
  useEffect(() => { const onAudio = (e: Event) => {const {active,title} = (e as CustomEvent<{active:boolean;title:string}>).detail; setAudioOn(active); setAudioTitle(active ? title : "");}; window.addEventListener("studley-audio",onAudio); return () => window.removeEventListener("studley-audio",onAudio); }, []);
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <Link to="/" className="flex items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-lg bg-primary text-primary-foreground">
              <Brain className="h-5 w-5" />
            </span>
            <span className="font-display text-xl font-bold tracking-tight">Studley<span className="text-accent-strong"> AI</span></span>
          </Link>
          <nav className="ms-4 hidden flex-1 items-center gap-1 lg:flex">
            {NAV.map((n) => (
              <Link key={n.to} to={n.to} className="rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground" activeProps={{ className: "bg-muted !text-foreground font-semibold" }}>
                {t(n.k)}
              </Link>
            ))}
          </nav>
          <div className="ms-auto flex items-center gap-2">
            <Link to="/" className="rounded-lg p-2 text-muted-foreground hover:bg-muted" title={t("goSetup")}>
              <KeyRound className="h-4 w-4" />
            </Link>
            <Btn variant="outline" onClick={() => setLang(lang === "ar" ? "en" : "ar")} className="!px-3 !py-1.5">
              <Languages className="h-4 w-4" /> {lang === "ar" ? "EN" : "عربي"}
            </Btn>
          </div>
        </div>
      </header>
      <nav className="flex gap-1 overflow-x-auto border-b border-border bg-background px-4 py-2 lg:hidden print:hidden">
        {NAV.map((n) => (
          <Link key={n.to} to={n.to} className="flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted" activeProps={{ className: "bg-muted !text-foreground font-semibold" }}>
            <n.icon className="h-3.5 w-3.5" />{t(n.k)}
          </Link>
        ))}
      </nav>
      <main className="mx-auto max-w-6xl px-4 pb-36 pt-6 lg:pb-28">
        {ready && !key && !onHome ? (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent-strong/40 bg-accent p-4 text-accent-foreground">
            <span>{t("needKey")}</span>
            <Link to="/" className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">{t("goSetup")}</Link>
          </div>
        ) : null}
        {children}
      </main>
      <div className="fixed inset-x-0 bottom-0 z-30 pointer-events-none print:hidden">
        <div className="mx-auto flex max-w-6xl items-end justify-between gap-3 px-4 pb-5">
          <div className="pointer-events-auto flex flex-col gap-2">
            {audioTitle && <Btn variant="outline" title={audioTitle} onClick={() => {if (audioOn) window.speechSynthesis?.pause(); else window.speechSynthesis?.resume(); setAudioOn(!audioOn);}} className="!max-w-44 !rounded-full !bg-card !px-3 !py-2 shadow-md"><Headphones className="h-4 w-4 shrink-0 text-info" /><span className="truncate text-xs">{audioTitle}</span>{audioOn ? <Pause className="h-3 w-3 shrink-0" /> : <Play className="h-3 w-3 shrink-0" />}</Btn>}
            <Btn title={tr("بحث", "Search")} aria-label={tr("بحث", "Search")} onClick={() => {setSearchOpen(!searchOpen); if (!onHome) window.location.assign("/");}} className="!h-12 !w-12 !rounded-full !bg-foreground !p-0 !text-background shadow-lg"><Search className="h-5 w-5" /></Btn>
          </div>
          <div className="pointer-events-auto flex rounded-full bg-foreground p-1 text-background shadow-lg"><Link to="/" className={`flex min-w-20 flex-col items-center rounded-full px-3 py-1.5 text-[10px] ${onHome || loc.pathname.startsWith("/study/") ? "bg-background/20" : ""}`}><Grid2X2 className="mb-0.5 h-4 w-4" />{tr("المجموعات", "Study Sets")}</Link></div>
          <Btn title={tr("إضافة درس أو مادة", "Add a lesson or subject")} aria-label={tr("إضافة درس أو مادة", "Add a lesson or subject")} onClick={() => setAddOpen(true)} className="pointer-events-auto !h-12 !w-12 shrink-0 !rounded-full !bg-action !p-0 !text-action-foreground shadow-lg hover:scale-105"><Plus className="h-6 w-6" /></Btn>
        </div>
      </div>
      {searchOpen && onHome && <div className="fixed inset-0 z-40 bg-foreground/30 p-4" onClick={() => setSearchOpen(false)}><form onSubmit={e => {e.preventDefault(); const value = (e.currentTarget.elements.namedItem("search") as HTMLInputElement).value; const target = document.querySelector<HTMLInputElement>('input[aria-label="Search study sets"], input[aria-label="ابحث في الدروس"]'); if(target) {const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")?.set; setter?.call(target,value); target.dispatchEvent(new Event("input",{bubbles:true})); target.focus();} setSearchOpen(false);}} onClick={e=>e.stopPropagation()} className="mx-auto mt-20 flex max-w-lg gap-2 rounded-lg bg-card p-3 shadow-lg"><input name="search" autoFocus placeholder={tr("ابحث في الدروس", "Search study sets")} className="min-w-0 flex-1 px-3 outline-none" /><Btn type="submit"><Search className="h-4 w-4" /></Btn></form></div>}
      {addOpen && <div className="fixed inset-0 z-50 grid place-items-center bg-foreground/30 p-4" onClick={() => setAddOpen(false)}><div role="dialog" aria-label={tr("إضافة", "Add new")} className="w-full max-w-sm rounded-lg bg-card p-6 shadow-xl" onClick={e => e.stopPropagation()}><h2 className="mb-5 text-lg font-bold">{tr("ماذا تريد أن تضيف؟", "What would you like to add?")}</h2><div className="grid gap-2"><Link to="/library" onClick={() => setAddOpen(false)} className="rounded-md border border-border p-4 hover:bg-muted"><BookOpen className="me-2 inline h-5 w-5 text-primary" />{tr("درس جديد", "New lesson")}</Link><Link to="/" onClick={() => {setAddOpen(false); window.dispatchEvent(new Event("studley-create-folder"));}} className="rounded-md border border-border p-4 hover:bg-muted"><Plus className="me-2 inline h-5 w-5 text-action" />{tr("مجلد مادة", "Subject folder")}</Link></div><Btn variant="ghost" className="mt-3 w-full" onClick={() => setAddOpen(false)}>{tr("إلغاء", "Cancel")}</Btn></div></div>}
    </div>
  );
}

export function PageTitle({ title, sub, children }: { title: string; sub?: string | undefined; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-3xl font-bold md:text-4xl">{title}</h1>
        {sub ? <p className="mt-1 text-muted-foreground">{sub}</p> : null}
      </div>
      {children}
    </div>
  );
}

export function DocPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [docs] = useDocs();
  const { t } = useI18n();
  useEffect(() => {
    if (!value && docs[0]) onChange(docs[0].id);
  }, [docs, value, onChange]);
  if (!docs.length)
    return (
      <div className="rounded-2xl border border-dashed border-border p-6 text-center text-muted-foreground">
        {t("noDocs")} <Link to="/library" className="font-semibold text-primary underline">{t("library")}</Link>
      </div>
    );
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className="w-full rounded-xl border border-input bg-card px-3 py-2.5 md:w-80">
      {docs.map((d) => (
        <option key={d.id} value={d.id}>{d.title}</option>
      ))}
    </select>
  );
}

export function Btn({ children, variant = "primary", className = "", ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "outline" }) {
  const v =
    variant === "primary"
      ? "bg-primary text-primary-foreground hover:opacity-90"
      : variant === "outline"
        ? "border border-border bg-card hover:bg-muted"
        : "hover:bg-muted";
  return (
    <button {...p} className={`inline-flex items-center justify-center gap-2 rounded-md px-4 py-2.5 text-sm font-semibold transition disabled:opacity-50 ${v} ${className}`}>
      {children}
    </button>
  );
}

export function SpeakButton({ text }: { text: string }) {
  const { t, lang } = useI18n();
  const [on, setOn] = useState(false);
  useEffect(() => () => { window.speechSynthesis?.cancel(); }, []);
  const toggle = () => {
    const s = window.speechSynthesis;
    if (!s) return;
    if (on) {
      s.cancel();
      setOn(false);
      return;
    }
    const u = new SpeechSynthesisUtterance(text.replace(/[#*_`>]/g, ""));
    u.lang = /[\u0600-\u06FF]/.test(text) ? "ar-SA" : lang === "ar" ? "ar-SA" : "en-US";
    u.onend = () => setOn(false);
    s.cancel();
    s.speak(u);
    setOn(true);
  };
  return (
    <Btn variant="outline" onClick={toggle} type="button">
      {on ? <Square className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />} {on ? t("stop") : t("listen")}
    </Btn>
  );
}

export function ErrorNote({ error }: { error: string | null }) {
  if (!error) return null;
  return <div className="my-3 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</div>;
}

export function printHtml(title: string, text: string, dir: "rtl" | "ltr") {
  const w = window.open("", "_blank");
  if (!w) return;
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  w.document.write(`<!doctype html><html dir="${dir}"><head><meta charset="utf-8"><title>${esc(title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Readex+Pro:wght@400;600&display=swap" rel="stylesheet">
<style>body{font-family:'Readex Pro',sans-serif;max-width:760px;margin:40px auto;padding:0 24px;line-height:1.8;color:#1b2a24}h1{border-bottom:2px solid #c98a2b;padding-bottom:8px}pre{white-space:pre-wrap;font-family:inherit}</style></head>
<body><h1>${esc(title)}</h1><pre>${esc(text)}</pre><script>setTimeout(()=>print(),600)</script></body></html>`);
  w.document.close();
}
