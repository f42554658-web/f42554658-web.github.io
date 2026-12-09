import { Link, useLocation } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BookOpen, Brain, CalendarClock, ChevronRight, Download, FolderOpen, GraduationCap, Layers, ListChecks, Loader2, Mic, MicOff, Network, Pause, Play, RotateCcw, Save, Timer, TrendingUp, Upload, Volume2, Target, Languages, KeyRound, Menu, Moon, Sun, HelpCircle, WifiOff } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { KEYS, logActivity, readLocal, SUBJECTS_KEY, useDocs, useLocal, writeLocal, type Doc } from "@/lib/store";
import { docLabel, groupDocs } from "@/lib/classify";
import { geminiSpeech, speechChunks, speechText } from "@/lib/gemini";
import { mmss, usePomodoro } from "@/lib/pomodoro";
import { downloadBackup, restoreBackup } from "@/lib/backup";
import { JobPill } from "@/lib/examstyle";
import { RestoreBar } from "@/components/restore-bar";
import { startTour } from "@/components/tutorial";
import { InstallButton } from "@/components/install";
import { stripFigureMarkers, type Figure } from "@/lib/wikimedia";
import type { FileFigure } from "@/lib/store";



const NAV = [
  { to: "/library", k: "library", icon: BookOpen },
  { to: "/tutor", k: "tutor", icon: GraduationCap },
  { to: "/flashcards", k: "flashcards", icon: Layers },
  { to: "/quiz", k: "quiz", icon: ListChecks },
  { to: "/exam", k: "exam", icon: Timer },
  { to: "/drill", k: "drill", icon: Target },
  { to: "/lecture", k: "lecture", icon: Mic },
  { to: "/mindmap", k: "mindmap", icon: Network },
  { to: "/plan", k: "plan", icon: CalendarClock },
  { to: "/progress", k: "progress", icon: TrendingUp },
] as const;

/** Always-visible focus timer: keeps counting while moving between pages. */
export function FocusBar() {
  const { tr } = useI18n();
  const p = usePomodoro();
  const idle = !p.running && p.left >= p.total;
  if (idle) return null;
  const pct = 1 - p.left / p.total;
  return (
    <div className="border-b border-border bg-secondary/95 backdrop-blur print:hidden">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2 text-secondary-foreground">
        <Timer className="h-4 w-4 shrink-0" />
        <span className="text-xs font-semibold">{p.mode === "focus" ? tr("تركيز", "Focus") : tr("استراحة", "Break")}</span>
        <span className="font-display text-lg font-bold tabular-nums" dir="ltr">{mmss(p.left)}</span>
        <div className="mx-1 h-1.5 flex-1 overflow-hidden rounded-full bg-background/60">
          <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${pct * 100}%` }} />
        </div>
        <button onClick={p.toggle} className="rounded-lg p-1.5 hover:bg-background/60" title={p.running ? tr("إيقاف مؤقت", "Pause") : tr("تشغيل", "Resume")}>
          {p.running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </button>
        <button onClick={p.reset} className="rounded-lg p-1.5 hover:bg-background/60" title={tr("إعادة الضبط", "Reset")}>
          <RotateCcw className="h-4 w-4" />
        </button>
        <span className="hidden text-xs sm:inline">{tr("جلسات:", "Sessions:")} {p.count}</span>
      </div>
    </div>
  );
}


/** Follow the phone or laptop setting until the user picks a mode himself. */
function systemTheme() {
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  } catch {
    return "light";
  }
}

/**
 * Files imported before sections existed carry no marker in storage. The section is read from the
 * name (and the first page) on every read anyway; this writes that reading back once, so the field
 * is really stored and nothing is lost when the name is later edited.
 */
function useSectionMigration() {
  const [docs] = useDocs();
  useEffect(() => {
    if (!docs.length) return;
    const raw = readLocal<Doc[]>(KEYS.docs, []);
    let changed = false;
    const next = raw.map((r) => {
      if (!r || typeof r !== "object") return r;
      const sane = docs.find((d) => d.id === r.id);
      if (sane?.section && !(r as Doc).section) {
        changed = true;
        return { ...r, section: sane.section };
      }
      return r;
    });
    if (!changed) return;
    try {
      writeLocal(KEYS.docs, next);
    } catch {
      // Storage full: the derived section still shows, it just is not persisted.
    }
  }, [docs]);
}

export function Shell({ children }: { children: ReactNode }) {
  const { t, lang, setLang } = useI18n();
  const [key, , ready] = useLocal<string>(KEYS.apiKey, "");
  const [theme, setTheme] = useLocal<string>("studley.theme", systemTheme());
  useReadingSize();
  useSectionMigration();
  const loc = useLocation();
  const onHome = loc.pathname === "/";
  // Saved lectures live on the device, so the app has to say plainly when the network is gone.
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    setOnline(typeof navigator === "undefined" ? true : navigator.onLine);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  useEffect(() => {
    const dark = theme === "dark";
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
    let meta = document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "theme-color";
      document.head.appendChild(meta);
    }
    meta.content = dark ? "#10211c" : "#fbf8ef";
  }, [theme]);
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible" && !onHome) logActivity("min");
    }, 60000);
    return () => clearInterval(id);
  }, [onHome]);
  return (
    <div className="min-h-screen overflow-x-clip bg-background text-foreground">
      {/* The header and the focus timer ride together, so the timer stays put however tall the header gets. */}
      <div className="sticky top-0 z-40 print:hidden">
      <header className="border-b border-border bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl flex-nowrap items-center gap-2 px-3 sm:gap-3 sm:px-4">
          <Link to="/" className="flex shrink-0 items-center gap-2">
            <img src="/icon-192.png" alt="Studley AI" className="h-9 w-9 rounded-full" />
            <span className="hidden font-display text-xl font-bold tracking-tight sm:inline">Studley<span className="text-accent-strong"> AI</span></span>
          </Link>
          {online ? null : (
            <span
              className="ms-1 flex shrink-0 items-center gap-1 rounded-full bg-secondary px-1.5 py-1 text-[11px] font-bold text-secondary-foreground sm:ms-2 sm:px-2"
              title={lang === "ar" ? "محاضراتك المحفوظة تفتح من غير نت" : "Your saved lectures open without a network"}
              aria-label={lang === "ar" ? "أوفلاين" : "Offline"}
            >
              <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{lang === "ar" ? "أوفلاين" : "Offline"}</span>
            </span>
          )}
          <div className="ms-auto flex min-w-0 flex-nowrap items-center gap-2">
            <JobPill />
            <Link to="/" className="rounded-lg p-2 text-muted-foreground hover:bg-muted" title={t("goSetup")}>
              <KeyRound className="h-4 w-4" />
            </Link>
            <button
              type="button"
              onClick={() => startTour()}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border text-muted-foreground hover:bg-muted"
              title={lang === "ar" ? "الجولة التعريفية" : "Tour"}
              aria-label={lang === "ar" ? "الجولة التعريفية" : "Tour"}
            >
              <HelpCircle className="h-4 w-4" />
            </button>
            <PalettePick />
            <button
              type="button"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border text-muted-foreground hover:bg-muted"
              title={theme === "dark" ? (lang === "ar" ? "الوضع الفاتح" : "Light mode") : (lang === "ar" ? "الوضع الداكن" : "Dark mode")}
              aria-label={theme === "dark" ? (lang === "ar" ? "الوضع الفاتح" : "Light mode") : (lang === "ar" ? "الوضع الداكن" : "Dark mode")}
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button onClick={() => setLang(lang === "ar" ? "en" : "ar")} className="flex shrink-0 items-center gap-1 rounded-lg border border-border px-2 py-1.5 text-sm hover:bg-muted sm:px-3">
              <Languages className="hidden h-4 w-4 sm:block" /> {lang === "ar" ? "EN" : "عربي"}
            </button>
          </div>
        </div>
        {/* Links get their own row on wide screens: ten Arabic names never fit beside the logo and the tools. */}
        <nav className="mx-auto hidden max-w-6xl flex-wrap items-center justify-center gap-1 border-t border-border/70 px-3 pb-2 pt-1 sm:px-4 lg:flex">
          {NAV.map((n) => (
            <Link key={n.to} to={n.to} className="shrink-0 whitespace-nowrap rounded-lg px-2 py-2 text-[13px] text-muted-foreground hover:bg-muted hover:text-foreground xl:px-3 xl:text-sm" activeProps={{ className: "bg-muted !text-foreground font-semibold" }}>
              {t(n.k)}
            </Link>
          ))}
        </nav>
      </header>
      <FocusBar />
      </div>
      <RestoreBar />

      <main className="mx-auto w-full max-w-6xl overflow-x-hidden px-4 pb-28 pt-6 sm:px-6 md:max-w-3xl lg:max-w-6xl lg:px-8 lg:pb-10">
        {ready && !key && !onHome ? (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent-strong/40 bg-accent p-4 text-accent-foreground">
            <span>{t("needKey")}</span>
            <Link to="/" className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">{t("goSetup")}</Link>
          </div>
        ) : null}
        {children}
      </main>
      <MobileNav />
      <InstallButton />
    </div>
  );
}

const PALETTES = [
  ["ocean", "🌊 لبني", "🌊 Ocean"],
  ["amber", "🟡 ذهبي", "🟡 Amber"],
  ["royal", "🟣 بنفسجي", "🟣 Royal"],
  ["focus", "🔴 قرمزي", "🔴 Focus"],
] as const;
function PalettePick() {
  const { lang } = useI18n();
  const [p, setP] = useLocal<string>("studley.palette", "ocean");
  useEffect(() => {
    document.documentElement.dataset["palette"] = p;
  }, [p]);
  return (
    <select value={p} onChange={(e) => setP(e.target.value)} title={lang === "ar" ? "نظام ألوان الشرح" : "Text color scheme"} className="w-9 shrink-0 rounded-lg border border-border bg-background px-0 py-1.5 text-center text-xs text-emph font-bold sm:w-[5.5rem] sm:px-1">
      {PALETTES.map(([id, ar, en]) => (
        <option key={id} value={id}>{lang === "ar" ? ar : en}</option>
      ))}
    </select>
  );
}

const MAIN = ["/library", "/tutor", "/quiz", "/drill"];
function MobileNav() {
  const { t, tr } = useI18n();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);
  const more = NAV.filter((n) => !MAIN.includes(n.to));
  const item = "flex min-w-0 flex-col items-center gap-1 py-2 text-[11px] text-muted-foreground";
  return (
    <div className="fixed inset-x-0 bottom-0 z-50 lg:hidden print:hidden" data-bottom-nav>
      {open ? (
        <div className="mx-auto mb-2 grid max-w-md grid-cols-3 gap-2 rounded-2xl border border-border bg-card p-3 shadow-lg mx-3">
          {more.map((n) => (
            <Link key={n.to} to={n.to} className="flex flex-col items-center gap-1 rounded-xl p-2 text-xs hover:bg-muted" activeProps={{ className: "bg-muted !text-primary font-semibold" }}>
              <n.icon className="h-5 w-5" />
              <span className="truncate">{t(n.k)}</span>
            </Link>
          ))}
        </div>
      ) : null}
      <nav className="grid grid-cols-5 border-t border-border bg-background pb-[env(safe-area-inset-bottom)]">
        {NAV.filter((n) => MAIN.includes(n.to)).map((n) => (
          <Link key={n.to} to={n.to} className={item} activeProps={{ className: "!text-primary font-semibold" }}>
            <n.icon className="h-5 w-5" />
            <span className="w-full truncate text-center">{t(n.k)}</span>
          </Link>
        ))}
        <button onClick={() => setOpen(!open)} className={`${item} ${open ? "!text-primary" : ""}`}>
          <Menu className="h-5 w-5" />
          <span>{tr("المزيد", "More")}</span>
        </button>
      </nav>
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

export function DocPicker({ value, onChange, allowNone }: { value: string; onChange: (id: string) => void; allowNone?: boolean }) {
  const [docs] = useDocs();
  const { t, tr } = useI18n();
  useEffect(() => {
    if (!allowNone && !value && docs[0]) onChange(docs[0].id);
  }, [docs, value, onChange, allowNone]);
  if (!docs.length && !allowNone)
    return (
      <div className="rounded-2xl border border-dashed border-border p-6 text-center text-muted-foreground">
        {t("noDocs")} <Link to="/library" className="font-semibold text-primary underline">{t("library")}</Link>
      </div>
    );
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className="w-full min-w-0 max-w-full truncate rounded-xl border border-input bg-card px-3 py-2.5 md:w-80">
      {allowNone ? <option value="">{tr("بدون ملف — من التسجيل لوحده", "No file — from the recording alone")}</option> : null}
      {/* One group per subject and kind: "أحياء — سكشنات (2)". The subject name is never shortened. */}
      {groupDocs(docs, tr).map((g) => (
        <optgroup key={g.key} label={`${g.subject} — ${g.label} (${g.items.length})`}>
          {g.items.map((d) => (
            <option key={d.id} value={d.id}>{d.section ? `${d.section.label} — ${d.title}` : d.title}</option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

/** All subject/group names: the ones the user created plus any used by a file. */
export function useSubjects() {
  const [docs] = useDocs();
  const [saved, setSaved] = useLocal<string[]>(SUBJECTS_KEY, []);
  const all = useMemo(() => {
    const used = docs.map((d) => d.subject).filter((s): s is string => !!s);
    return Array.from(new Set([...saved, ...used])).sort((a, b) => a.localeCompare(b));
  }, [saved, docs]);
  return [all, setSaved] as const;
}

/** Pick several files at once, filtered by subject, for a shared session. */
export function DocMultiPicker({ value, onChange, noDoc, onNoDoc }: { value: string[]; onChange: (ids: string[]) => void; noDoc?: boolean; onNoDoc?: (v: boolean) => void }) {
  const [docs] = useDocs();
  const { t, tr } = useI18n();
  const [sub, setSub] = useState("*");
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const groups = useMemo(() => groupDocs(docs, tr), [docs, tr]);
  // A chip picks one subject plus its type ("أحياء — سكشنات"), the same split the list shows.
  const list = useMemo(() => (sub === "*" ? docs : groups.find((g) => g.key === sub)?.items ?? []), [docs, groups, sub]);
  const shownGroups = useMemo(() => (sub === "*" ? groups : groups.filter((g) => g.key === sub)), [groups, sub]);

  if (!docs.length && !onNoDoc)
    return (
      <div className="rounded-2xl border border-dashed border-border p-6 text-center text-muted-foreground">
        {t("noDocs")} <Link to="/library" className="font-semibold text-primary underline">{t("library")}</Link>
      </div>
    );

  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);

  return (
    <div className="w-full min-w-0 max-w-full overflow-hidden rounded-2xl border border-border bg-card p-3 md:w-96">
      <div className="mb-2 flex min-w-0 items-center gap-2 text-sm font-semibold">
        <FolderOpen className="h-4 w-4 shrink-0 text-primary" /> <span className="min-w-0 truncate">{tr("اختر ملفاتك", "Choose your files")}</span>
        <span className="ms-auto shrink-0 text-xs font-normal text-muted-foreground">{noDoc && !value.length ? tr("بدون ملف", "No file") : `${value.length} ${tr("محدد", "selected")}`}</span>
      </div>
      {groups.length ? (
        <div className="mb-2 flex flex-wrap gap-1.5">
          <button onClick={() => setSub("*")} className={`max-w-full break-words rounded-full border px-2.5 py-0.5 text-start text-xs ${sub === "*" ? "border-primary bg-primary text-primary-foreground" : "border-border"}`}>
            {tr("كل المواد", "All subjects")}
          </button>
          {groups.map((g) => (
            <button key={g.key} onClick={() => setSub(g.key)} className={`max-w-full break-words rounded-full border px-2.5 py-0.5 text-start text-xs ${sub === g.key ? "border-primary bg-primary text-primary-foreground" : "border-border"}`}>
              {g.subject} — {g.label} ({g.items.length})
            </button>
          ))}
        </div>
      ) : null}
      <div className="max-h-56 min-w-0 max-w-full space-y-1 overflow-x-hidden overflow-y-auto">
        {onNoDoc ? (
          <label className="flex min-w-0 cursor-pointer items-center gap-2 overflow-hidden rounded-lg px-2 py-1.5 text-sm hover:bg-muted">
            <input
              type="checkbox"
              checked={!!noDoc}
              onChange={() => {
                const next = !noDoc;
                if (next) onChange([]);
                onNoDoc(next);
              }}
              className="h-4 w-4 shrink-0 accent-[var(--primary)]"
            />
            <span className="min-w-0 flex-1 truncate">{tr("بدون ملف", "No file")}</span>
            <span className="max-w-[45%] shrink-0 truncate rounded-full bg-secondary px-2 text-[10px] text-secondary-foreground">{tr("إجابة عامة", "general answer")}</span>
          </label>
        ) : null}
        {shownGroups.map((g) => {
          const open = !closed[g.key];
          return (
            <div key={g.key} className="min-w-0">
              <button
                type="button"
                onClick={() => setClosed((p) => ({ ...p, [g.key]: !p[g.key] }))}
                className="flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-start text-xs font-semibold text-muted-foreground hover:bg-muted"
              >
                <ChevronRight className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? "rotate-90" : ""}`} />
                <span className="min-w-0 flex-1 break-words">{g.subject} — {g.label}</span>
                <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px]">{g.items.length}</span>
              </button>
              {open
                ? g.items.map((d) => (
                    <label key={d.id} className="flex min-w-0 cursor-pointer items-center gap-2 overflow-hidden rounded-lg px-2 py-1.5 ps-6 text-sm hover:bg-muted">
                      <input type="checkbox" checked={value.includes(d.id)} onChange={() => toggle(d.id)} className="h-4 w-4 shrink-0 accent-[var(--primary)]" />
                      <span className="min-w-0 flex-1 truncate">{d.title}</span>
                      {d.section ? <span className="max-w-[35%] shrink-0 truncate rounded-full bg-primary/10 px-2 text-[10px] text-primary">{d.section.label}</span> : null}
                    </label>
                  ))
                : null}
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex gap-2 text-xs">
        <button className="rounded-lg border border-border px-2 py-1 hover:bg-muted" onClick={() => onChange(list.map((d) => d.id))}>{tr("اختر الكل", "Select all")}</button>
        <button className="rounded-lg border border-border px-2 py-1 hover:bg-muted" onClick={() => onChange([])}>{tr("إلغاء التحديد", "Clear")}</button>
      </div>
    </div>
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
    <button {...p} className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:opacity-50 ${v} ${className}`}>
      {children}
    </button>
  );
}

let speakStop = false;
let sharedAudio: HTMLAudioElement | null = null;
let audioUnlocked = false;
const SILENT_WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=";

/** One audio element for all narration, unlocked by the first tap so the phone does not block playback. */
function audioEl() {
  if (!sharedAudio) sharedAudio = new Audio();
  return sharedAudio;
}

/** Call inside a tap, before generated audio plays. */
export function unlockAudio() {
  const a = audioEl();
  if (audioUnlocked) return;
  try {
    a.src = SILENT_WAV;
    void a.play().then(() => {
      a.pause();
      a.currentTime = 0;
      audioUnlocked = true;
    }).catch(() => { /* the device refused; the real play will report it */ });
  } catch { /* ignore */ }
}

/**
 * Speaks text with Gemini's own speech model using the user's key, plays the returned audio,
 * and falls back to the device voice only if that fails. Resolves only when sound actually
 * played; throws otherwise so the UI never claims "speaking" while the phone is silent.
 */
function shortErr(e: unknown, max = 140) {
  const m = e instanceof Error ? e.message : String(e);
  return m.replace(/\s+/g, " ").trim().slice(0, max);
}

/** Turns a raw speech failure into one readable line, so the phone can tell us what actually broke. */
export function describeSpeechError(raw: string): { ar: string; en: string } {
  const r = raw || "";
  if (/NO_KEY/i.test(r)) return { ar: "مفتاح Gemini مش متسجل في التطبيق.", en: "No Gemini key is saved in the app." };
  if (/API[_ ]?key not valid|API_KEY_INVALID|invalid.*key/i.test(r)) return { ar: "جوجل رفضت مفتاح Gemini.", en: "Google rejected the Gemini key." };
  if (/quota|RESOURCE_EXHAUSTED|429|rate.?limit|exceeded/i.test(r)) return { ar: "الحصة على المفتاح ده خلصت أو اتعدت.", en: "The quota on this key is used up or exceeded." };
  if (/not found|404|not supported|does not support|unsupported/i.test(r)) return { ar: "موديل الصوت مش متاح للمفتاح ده، وغالباً محتاج تفعيل الدفع في جوجل.", en: "The speech model is not available to this key; it usually needs billing enabled in Google." };
  if (/AUDIO_BLOCKED|NotAllowedError/i.test(r)) return { ar: "المتصفح منع تشغيل الصوت.", en: "The browser blocked audio playback." };
  if (/AUDIO_SILENT|AUDIO_FAILED/i.test(r)) return { ar: "الصوت اتولد بس مطلعش من السماعة.", en: "The audio was generated but nothing came out of the speaker." };
  if (/NO_VOICE|NO_ARABIC_VOICE|no voice/i.test(r)) return { ar: "مفيش صوت عربي متسطب على الجهاز.", en: "No Arabic voice is installed on the device." };
  return { ar: "الصوت مش شغال.", en: "Sound did not play." };
}

export async function speakOut(text: string, lang: string, onStart?: () => void): Promise<"gemini" | "device"> {
  speakStop = false;
  const chunks = speechChunks(text);
  let started = false;
  let used: "gemini" | "device" = "gemini";
  for (const chunk of chunks) {
    if (speakStop) return used;
    let played = false;
    let geminiErr = "";
    try {
      const blob = await geminiSpeech(chunk, { voice: lang === "ar" ? "Kore" : "Puck" });
      if (speakStop) return used;
      const url = URL.createObjectURL(blob);
      const a = audioEl();
      a.src = url;
      await new Promise<void>((resolve, reject) => {
        a.onended = () => resolve();
        a.onerror = () => reject(new Error("AUDIO_FAILED"));
        a.play().then(() => {
          played = true;
          if (!started) { started = true; onStart?.(); }
          // Playing but never advancing means nothing is actually audible.
          window.setTimeout(() => {
            if (!speakStop && a.currentTime === 0 && !a.ended) reject(new Error("AUDIO_SILENT"));
          }, 900);
        }).catch((err) => reject(new Error(`AUDIO_BLOCKED: ${shortErr(err, 90)}`)));
      });
      URL.revokeObjectURL(url);
      continue;
    } catch (e) {
      geminiErr = shortErr(e);
      if (played) continue;
      if (speakStop) return used;
    }
    // Fallback: the device's own voice.
    const synth = window.speechSynthesis;
    const voices = synth?.getVoices() ?? [];
    const deviceProblem = !synth ? "NO_SPEECH" : !voices.length ? "NO_VOICE" : lang === "ar" && !voices.some((v) => (v.lang ?? "").toLowerCase().startsWith("ar")) ? "NO_ARABIC_VOICE" : "";
    if (deviceProblem) throw new Error(`GEMINI: ${geminiErr || "unknown"} | DEVICE: ${deviceProblem}`);
    used = "device";
    try {
      await new Promise<void>((resolve, reject) => {
        const u = new SpeechSynthesisUtterance(speechText(chunk));
        u.lang = lang === "ar" ? "ar-SA" : "en-US";
        u.onend = () => resolve();
        u.onerror = () => reject(new Error("DEVICE_VOICE_FAILED"));
        synth!.speak(u);
        window.setTimeout(() => {
          if (!synth!.speaking && !synth!.pending) reject(new Error("DEVICE_VOICE_SILENT"));
        }, 1200);
        if (!started) { started = true; onStart?.(); }
      });
    } catch (e) {
      throw new Error(`GEMINI: ${geminiErr || "unknown"} | DEVICE: ${shortErr(e, 80)}`);
    }
  }
  return used;
}

/** Stops whatever speakOut is playing. */
export function stopSpeakOut() {
  speakStop = true;
  try { sharedAudio?.pause(); } catch { /* ignore */ }
  window.speechSynthesis?.cancel();
}

/** Narration for any answer or summary: Gemini's voice first, device voice only as a fallback. */
export function SpeakButton({ text }: { text: string }) {
  const { t, tr, lang } = useI18n();
  const [state, setState] = useState<"idle" | "loading" | "playing" | "failed">("idle");
  const [device, setDevice] = useState(false);
  const [raw, setRaw] = useState("");

  useEffect(() => () => { stopSpeakOut(); }, []);

  const toggle = () => {
    if (state === "loading" || state === "playing") {
      stopSpeakOut();
      setState("idle");
      return;
    }
    unlockAudio();
    setState("loading");
    void speakOut(text, lang, () => setState("playing"))
      .then((path) => {
        setDevice(path === "device");
        setState("idle");
      })
      .catch((e) => {
        setRaw(shortErr(e, 160));
        setState("failed");
      });
  };

  return (
    <div className="inline-flex flex-wrap items-center gap-1">
      <Btn variant="outline" onClick={toggle} type="button" className={state === "failed" ? "border-destructive text-destructive" : ""}>
        {state === "loading" ? <Loader2 className="h-4 w-4 animate-spin" /> : state === "playing" ? <Pause className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        {state === "loading" ? tr("جارٍ تحضير الصوت…", "Preparing audio…") : state === "playing" ? t("stop") : state === "failed" ? tr("الصوت مش شغال", "No sound") : t("listen")}
      </Btn>
      {state === "failed" ? (
        <span className="max-w-full text-xs text-destructive">
          {(() => {
            const d = describeSpeechError(raw);
            return lang === "ar" ? d.ar : d.en;
          })()}
          {raw ? <span className="block break-all text-[10px] text-muted-foreground" dir="ltr">{raw}</span> : null}
        </span>
      ) : null}
      {state === "idle" && device ? <span className="text-[10px] text-muted-foreground">{tr("صوت المتصفح", "device voice")}</span> : null}
    </div>
  );
}


export function ErrorNote({ error }: { error: string | null }) {
  const { tr } = useI18n();
  if (!error) return null;
  // One place turns the few internal codes into a sentence, so no page shows "NO_KEY" raw.
  const shown =
    /NO_KEY/i.test(error)
      ? tr("مفتاح Gemini مش متسجل في التطبيق. اضغط «إعداد المفتاح» فوق.", "No Gemini key is saved in the app. Tap Set up the key above.")
      : /^[A-Z][A-Z_]{2,}$/.test(error.trim())
        ? tr(`حصلت مشكلة غير متوقعة (${error.trim()}). جرّب تاني.`, `Something unexpected happened (${error.trim()}). Try again.`)
        : error;
  return <div className="my-3 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{shown}</div>;
}

/** Something worked but not completely — quieter than an error, and never silent. */
export function WarnNote({ warn }: { warn: string | null }) {
  if (!warn) return null;
  return <div className="my-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-300">{warn}</div>;
}

/** Live seconds counter with the current stage, shown while heavy work runs. */
export function LiveTimer({ active, stage }: { active: boolean; stage?: string | undefined }) {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    if (!active) {
      setSec(0);
      return;
    }
    const t0 = Date.now();
    setSec(0);
    const id = setInterval(() => setSec(Math.floor((Date.now() - t0) / 1000)), 1000);
    return () => clearInterval(id);
  }, [active, stage]);
  if (!active) return null;
  return (
    <div className="mt-2 flex items-center gap-2 text-sm text-primary">
      <Loader2 className="h-4 w-4 animate-spin" />
      <span className="font-semibold tabular-nums" dir="ltr">{sec}s</span>
      {stage ? <span dir="auto" className="truncate text-muted-foreground">{stage}</span> : null}
    </div>
  );
}

/** Full-screen image viewer for slide previews. */
export function Lightbox({ src, onClose }: { src: string; onClose: () => void }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/80 p-4" onClick={onClose}>
      <img src={src} alt="" className="max-h-full max-w-full rounded-xl shadow-2xl" onClick={(e) => e.stopPropagation()} />
      <button onClick={onClose} className="absolute right-4 top-4 rounded-full bg-white/90 p-2 text-black" aria-label="close">✕</button>
    </div>
  );
}

/** A real picture found for an explanation, with the page and licence it came from. */
export function FigureCard({ fig }: { fig: Figure }) {
  const { tr } = useI18n();
  const [zoom, setZoom] = useState(false);
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  return (
    <figure className="mt-3 w-fit max-w-full overflow-hidden rounded-2xl border border-border bg-card">
      <button type="button" onClick={() => setZoom(true)} className="block" title={tr("اضغط للتكبير", "Tap to enlarge")}>
        <img src={fig.url} alt={fig.title} loading="lazy" onError={() => setBroken(true)} className="block max-h-80 w-auto max-w-full bg-muted object-contain" />
      </button>
      <figcaption className="space-y-0.5 px-3 py-2 text-xs break-words text-muted-foreground">
        {fig.title ? <div className="font-semibold text-foreground">{fig.title}</div> : null}
        <div>
          {tr("المصدر:", "Source:")}{" "}
          <a href={fig.page} target="_blank" rel="noreferrer noopener" className="text-primary underline">
            {fig.sourceName}
          </a>
          {fig.author ? <> · {fig.author}</> : null}
          {fig.license ? <> · {fig.licenseUrl ? <a href={fig.licenseUrl} target="_blank" rel="noreferrer noopener" className="text-primary underline">{fig.license}</a> : fig.license}</> : null}
        </div>
      </figcaption>
      {zoom ? <Lightbox src={fig.url} onClose={() => setZoom(false)} /> : null}
    </figure>
  );
}

/**
 * A picture taken from the student's own file. No licence line: it is his own
 * material, and the page it sits on is the useful fact.
 */
export function FileFigureCard({ fig }: { fig: FileFigure }) {
  const { tr } = useI18n();
  const [zoom, setZoom] = useState(false);
  return (
    <figure className="mt-3 w-fit max-w-full overflow-hidden rounded-2xl border border-border bg-card">
      <button type="button" onClick={() => setZoom(true)} className="block" title={tr("اضغط للتكبير", "Tap to enlarge")}>
        <img src={fig.url} alt={tr(`صفحة ${fig.page} من ملفك`, `Page ${fig.page} of your file`)} className="block max-h-80 w-auto max-w-full bg-muted object-contain" />
      </button>
      <figcaption className="px-3 py-2 text-xs text-muted-foreground">
        {tr("من ملفك:", "From your file:")} <span className="font-semibold text-foreground">{fig.doc}</span> · {tr("ص", "p.")} {fig.page}
      </figcaption>
      {zoom ? <Lightbox src={fig.url} onClose={() => setZoom(false)} /> : null}
    </figure>
  );
}

export function MicButton({ onText, disabled }: { onText: (t: string) => void; disabled?: boolean }) {
  const { tr, lang } = useI18n();
  const [on, setOn] = useState(false);
  const onRef = useRef(false);
  const recRef = useRef<any>(null);
  useEffect(() => { onRef.current = on; }, [on]);
  useEffect(() => {
    return () => {
      try { recRef.current?.stop(); } catch { /* ignore */ }
    };
  }, []);
  const toggle = () => {
    const w = window as any;
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) {
      alert(tr("متصفحك لا يدعم الإدخال الصوتي. جرّب Chrome.", "Your browser does not support voice input. Try Chrome."));
      return;
    }
    if (on) {
      onRef.current = false;
      try { recRef.current?.stop(); } catch { /* ignore */ }
      setOn(false);
      return;
    }
    const start = () => {
      const rec = new SR();
      recRef.current = rec;
      rec.lang = lang === "ar" ? "ar-EG" : "en-US";
      rec.interimResults = true;
      rec.continuous = true;
      rec.onresult = (e: any) => {
        let all = "";
        for (let i = 0; i < e.results.length; i++) all += `${e.results[i]?.[0]?.transcript ?? ""} `;
        onText(all.trim());
      };
      rec.onend = () => {
        recRef.current = null;
        // The phone closes the recognizer on silence; reopen it while he still has the mic on.
        if (onRef.current) window.setTimeout(() => { if (onRef.current) start(); }, 250);
      };
      rec.onerror = (e: any) => {
        recRef.current = null;
        if (e?.error === "not-allowed" || e?.error === "service-not-allowed") {
          onRef.current = false;
          setOn(false);
        }
      };
      rec.start();
    };
    start();
    setOn(true);
  };
  return (
    <Btn type="button" variant="outline" disabled={disabled} onClick={toggle} className={`h-auto px-4 ${on ? "border-primary bg-secondary" : ""}`} title={tr("اسأل بصوتك", "Ask by voice")}>
      {on ? <MicOff className="h-5 w-5 text-primary" /> : <Mic className="h-5 w-5" />}
    </Btn>
  );
}

export function BackupCard() {
  const { tr } = useI18n();
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = async (f: File) => {
    setErr(null);
    setNote(null);
    try {
      const n = await restoreBackup(f);
      setNote(tr(`تم استرجاع ${n} عنصراً. سيتم تحديث الصفحة…`, `Restored ${n} items. Reloading…`));
      setTimeout(() => location.reload(), 900);
    } catch {
      setErr(tr("الملف غير صالح. اختر ملف نسخة احتياطية من Studley.", "Invalid file. Pick a Studley backup file."));
    }
  };
  return (
    <div className="rounded-3xl border border-border bg-card p-6">
      <div className="mb-3 flex items-center gap-3">
        <span className="grid h-11 w-11 place-items-center rounded-2xl bg-secondary text-secondary-foreground"><Save className="h-5 w-5" /></span>
        <div>
          <h2 className="text-lg font-bold">{tr("نسخة احتياطية من موادك", "Back up your material")}</h2>
          <p className="text-sm text-muted-foreground">{tr("انقل ملفاتك وبطاقاتك وأسئلتك لأي جهاز آخر.", "Move your files, cards and questions to any other device.")}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Btn variant="outline" onClick={() => { const n = downloadBackup(); setNote(tr(`تم تنزيل نسخة تحتوي ${n} عنصراً.`, `Downloaded a backup with ${n} items.`)); }}>
          <Download className="h-4 w-4" /> {tr("تنزيل نسخة احتياطية", "Download backup")}
        </Btn>
        <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold hover:bg-muted">
          <Upload className="h-4 w-4" /> {tr("استرجاع نسخة", "Restore backup")}
          <input type="file" accept="application/json,.json" className="hidden" onChange={(e) => e.target.files?.[0] && load(e.target.files[0])} />
        </label>
      </div>
      {note ? <div className="mt-3 rounded-xl bg-secondary p-3 text-sm text-secondary-foreground">{note}</div> : null}
      <ErrorNote error={err} />
    </div>
  );
}

const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const inlineHtml = (s: string) =>
  escHtml(s).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/==([^=]+)==/g, "<mark>$1</mark>").replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*/g, "");

/** Markdown → print HTML: real <table>s, headings, lists, paragraphs. Raw lines starting with "<" are passed through. */
export function mdToHtml(text: string): string {
  const lines = text.split("\n");
  const out: string[] = [];
  let list: "ul" | "ol" | null = null;
  const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  const cells = (l: string) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
  for (let i = 0; i < lines.length; i++) {
    const l = (lines[i] ?? "").trim();
    if (l.startsWith("|")) {
      closeList();
      const rows: string[] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith("|")) rows.push((lines[i++] ?? "").trim());
      i--;
      const sep = rows[1] && /^\|?\s*:?-{2,}/.test(rows[1]);
      const head = sep ? cells(rows[0]!) : null;
      const body = (sep ? rows.slice(2) : rows).map(cells);
      out.push(`<table>${head ? `<thead><tr>${head.map((c) => `<th>${inlineHtml(c)}</th>`).join("")}</tr></thead>` : ""}<tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${inlineHtml(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
      continue;
    }
    if (l.startsWith("<")) { closeList(); out.push(l); continue; }
    if (!l) { closeList(); continue; }
    const h = /^(#{1,4})\s+(.*)/.exec(l);
    if (h) { closeList(); const n = Math.min(4, (h[1] ?? "").length + 1); out.push(`<h${n}>${inlineHtml(h[2] ?? "")}</h${n}>`); continue; }
    const ul = /^[-*•]\s+(.*)/.exec(l);
    const ol = /^\d+[.)]\s+(.*)/.exec(l);
    if (ul || ol) {
      const k = ul ? "ul" : "ol";
      if (list !== k) { closeList(); out.push(`<${k}>`); list = k; }
      out.push(`<li>${inlineHtml((ul ?? ol)![1] ?? "")}</li>`);
      continue;
    }
    closeList();
    out.push(`<p>${inlineHtml(l)}</p>`);
  }
  closeList();
  return out.join("\n");
}

export function printHtml(title: string, text: string, dir: "rtl" | "ltr") {
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.write(`<!doctype html><html dir="${dir}"><head><meta charset="utf-8"><title>${escHtml(title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Readex+Pro:wght@400;600&display=swap" rel="stylesheet">
<style>
body{font-family:'Readex Pro',sans-serif;max-width:800px;margin:32px auto;padding:0 24px;line-height:1.8;color:#1b2a24}
h1{border-bottom:2px solid #c98a2b;padding-bottom:8px}h2,h3,h4{margin:18px 0 6px;color:#1f4d3d}
table{width:100%;border-collapse:collapse;margin:12px 0;font-size:14px;page-break-inside:auto}
th,td{border:1px solid #9aa8a0;padding:8px 10px;vertical-align:top;text-align:start}
thead th{background:#e8efe9;font-weight:600}thead{display:table-header-group}
tbody tr:nth-child(even) td{background:#f7f9f7}tr{page-break-inside:avoid;break-inside:avoid}
mark{background:#fde8b8}code{background:#eee;padding:0 4px;border-radius:4px}
.q{border:1px solid #c9d3cc;border-radius:10px;padding:12px 14px;margin:14px 0;break-inside:avoid}
.lines{height:150px;background:repeating-linear-gradient(transparent,transparent 29px,#bbb 30px)}
.muted{color:#667;font-size:13px}
@media print{body{margin:0 auto}a{color:inherit}}
</style></head>
<body><h1>${escHtml(title)}</h1>${mdToHtml(text)}<script>setTimeout(()=>print(),700)</script></body></html>`);
  w.document.close();
}

const SUP: Record<string, string> = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "+": "⁺", "-": "⁻", n: "ⁿ" };
const SUB: Record<string, string> = { "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉", "+": "₊", "-": "₋" };
const TEX: Record<string, string> = { alpha: "α", beta: "β", gamma: "γ", delta: "δ", Delta: "Δ", theta: "θ", lambda: "λ", mu: "μ", pi: "π", sigma: "σ", Sigma: "Σ", omega: "ω", Omega: "Ω", times: "×", cdot: "·", div: "÷", pm: "±", leq: "≤", geq: "≥", neq: "≠", approx: "≈", infty: "∞", rightarrow: "→", to: "→", leftarrow: "←", leftrightarrow: "↔", Rightarrow: "⇒", degree: "°", circ: "°", sqrt: "√", rightleftharpoons: "⇌" };
/** Plain-text rendering of simple LaTeX ($CO_2$, \\frac{a}{b}, x^2, Greek). */
export function texToText(m: string): string {
  const map = (x: string, tbl: Record<string, string>) => [...x].map((c) => tbl[c] ?? c).join("");
  return m
    .replace(/\\(?:text|mathrm|mathbf|textbf|operatorname)\{([^}]*)\}/g, "$1")
    .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, "($1)/($2)")
    .replace(/\\sqrt\{([^}]*)\}/g, "√($1)")
    .replace(/\^\{([^}]*)\}/g, (_, x: string) => map(x, SUP)).replace(/\^(.)/g, (_, x: string) => map(x, SUP))
    .replace(/_\{([^}]*)\}/g, (_, x: string) => map(x, SUB)).replace(/_(.)/g, (_, x: string) => map(x, SUB))
    .replace(/\\([a-zA-Z]+)/g, (a, w: string) => TEX[w] ?? a.slice(1))
    .replace(/\\[,;! ]/g, " ").replace(/[{}]/g, "");
}
/** Normalise AI text: unify page citations and turn LaTeX into readable text. */
export function cleanAi(t: string): string {
  return stripFigureMarkers(t)
    .replace(/\[\s*(?:Page|page|p\.?|P|ص|صفحة)\s*(\d+)\s*\]/g, "(p. $1)")
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, m: string) => texToText(m))
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, m: string) => texToText(m))
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, m: string) => texToText(m))
    .replace(/\$([^$\n]{1,80}?)\$/g, (_, m: string) => texToText(m));
}

function inline(text: string, key: string): ReactNode[] {
  const parts = text.split(/(\*\*.+?\*\*|==[^=]+==|`[^`]+`)/g);
  return parts.map((p, i) => {
    if (p.length > 4 && p.startsWith("**") && p.endsWith("**")) return <strong key={key + i} className="font-bold text-emph">{inline(p.slice(2, -2).replace(/\*\*/g, ""), key + i + "s")}</strong>;
    if (p.startsWith("==") && p.endsWith("==")) return <mark key={key + i} className="rounded bg-accent px-1 text-accent-foreground">{inline(p.slice(2, -2), key + i + "m")}</mark>;
    if (p.startsWith("`") && p.endsWith("`")) return <code key={key + i} className="rounded bg-muted px-1">{p.slice(1, -1)}</code>;
    return p.replace(/\*/g, "");
  });
}

const READING_SIZES = ["0.95rem", "1.05rem", "1.2rem"];

/** Reading text size for summaries and answers: small, normal, large. */
export function useReadingSize() {
  const [idx, setIdx] = useLocal<number>("studley.reading", 1);
  useEffect(() => {
    document.documentElement.style.setProperty("--reading-size", READING_SIZES[idx] ?? READING_SIZES[1]!);
  }, [idx]);
  return [idx, setIdx] as const;
}

export function ReadingSize() {
  const { tr } = useI18n();
  const [idx, setIdx] = useReadingSize();
  return (
    <div className="inline-flex items-center overflow-hidden rounded-lg border border-border" role="group" aria-label={tr("حجم خط القراءة", "Reading text size")}>
      <button type="button" onClick={() => setIdx(Math.max(0, idx - 1))} disabled={idx === 0} className="px-2 py-1.5 text-xs text-muted-foreground hover:bg-muted disabled:opacity-40" aria-label={tr("أصغر", "Smaller")}>أ−</button>
      <span className="border-x border-border px-2 py-1.5 text-xs text-muted-foreground">{idx === 0 ? tr("صغير", "Small") : idx === 1 ? tr("عادي", "Normal") : tr("كبير", "Large")}</span>
      <button type="button" onClick={() => setIdx(Math.min(2, idx + 1))} disabled={idx === 2} className="px-2 py-1.5 text-sm hover:bg-muted disabled:opacity-40" aria-label={tr("أكبر", "Larger")}>أ+</button>
    </div>
  );
}

export function Md({ text }: { text: string }) {
  const ls = cleanAi(text).split("\n");
  const out: ReactNode[] = [];
  for (let i = 0; i < ls.length; i++) {
    const l = (ls[i] ?? "").trim();
    if (!l) {
      out.push(<div key={i} className="h-1" />);
      continue;
    }
    // A rule the model writes between sections: draw a divider, never the raw dashes.
    if (/^([-*_])\1{2,}$/.test(l)) {
      out.push(<hr key={i} className="my-3 border-0 border-t border-border" />);
      continue;
    }
    // Markdown table → real styled <table> (comparison tables etc.).
    if (l.startsWith("|")) {
      let j = i;
      while (j < ls.length && (ls[j] ?? "").trim().startsWith("|")) j++;
      out.push(
        <div key={i} className="chat-table my-2 overflow-x-auto rounded-xl" dangerouslySetInnerHTML={{ __html: mdToHtml(ls.slice(i, j).join("\n")) }} />,
      );
      i = j - 1;
      continue;
    }
    const h = /^(#{1,4})\s+(.*)/.exec(l);
    if (h) {
      out.push(<div key={i} className={`font-display font-bold ${(h[1] ?? "").length <= 2 ? "mt-3 text-lg" : "mt-2"}`}>{inline(h[2] ?? "", "h" + i)}</div>);
      continue;
    }
    const b = /^([-*•]|\d+[.)])\s+(.*)/.exec(l);
    if (b) {
      out.push(<div key={i} className="flex gap-2 ps-2"><span className="font-bold text-destructive">{/\d/.test(b[1] ?? "") ? b[1] : "•"}</span><span>{inline(b[2] ?? "", "b" + i)}</span></div>);
      continue;
    }
    if (l.startsWith(">")) {
      out.push(<div key={i} className="rounded-xl border-s-4 border-primary bg-secondary px-3 py-2">{inline(l.slice(1).trim(), "q" + i)}</div>);
      continue;
    }
    out.push(<p key={i}>{inline(l, "p" + i)}</p>);
  }
  return <div className="space-y-2 leading-relaxed" style={{ fontSize: "var(--reading-size, 1.05rem)" }}>{out}</div>;
}
