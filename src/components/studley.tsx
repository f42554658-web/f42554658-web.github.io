import { Link, useLocation } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BookOpen, Brain, CalendarClock, Crosshair, Download, FolderOpen, GraduationCap, Layers, ListChecks, Loader2, Mic, MicOff, Network, Pause, Play, RotateCcw, Save, Timer, TrendingUp, Upload, Volume2, Target, Languages, KeyRound } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { KEYS, logActivity, SUBJECTS_KEY, useDocs, useLocal } from "@/lib/store";
import { geminiSpeech, speechChunks, speechText } from "@/lib/gemini";
import { mmss, usePomodoro } from "@/lib/pomodoro";
import { downloadBackup, restoreBackup } from "@/lib/backup";



const NAV = [
  { to: "/library", k: "library", icon: BookOpen },
  { to: "/tutor", k: "tutor", icon: GraduationCap },
  { to: "/flashcards", k: "flashcards", icon: Layers },
  { to: "/quiz", k: "quiz", icon: ListChecks },
  { to: "/exam", k: "exam", icon: Timer },
  { to: "/drill", k: "drill", icon: Target },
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
    <div className="sticky top-[57px] z-20 border-b border-border bg-secondary/95 backdrop-blur print:hidden">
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

// ============= Laser Focus Pointer =============
const LASER_KEY = "studley.laser";
const LASER_COLORS = ["#ff2d2d", "#22ff88", "#38bdf8"] as const;
type LaserState = { on: boolean; color: number; spot: boolean };

export function useLaser() {
  return useLocal<LaserState>(LASER_KEY, { on: false, color: 0, spot: false });
}

export function LaserToggle() {
  const { tr } = useI18n();
  const [laser, setLaser] = useLaser();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (e.key.toLowerCase() === "l" && !e.ctrlKey && !e.metaKey && !e.altKey)
        setLaser((s) => ({ ...s, on: !s.on }));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setLaser]);
  return (
    <button
      onClick={() => setLaser((s) => ({ ...s, on: !s.on }))}
      className={`rounded-lg p-2 hover:bg-muted ${laser.on ? "bg-muted text-primary" : "text-muted-foreground"}`}
      title={tr("ليزر التركيز (L)", "Focus laser (L)")}
    >
      <Crosshair className="h-4 w-4" />
    </button>
  );
}

export function LaserFocus() {
  const { tr } = useI18n();
  const [laser, setLaser] = useLaser();
  const dotRef = useRef<HTMLDivElement>(null);
  const spotRef = useRef<HTMLDivElement>(null);
  const pos = useRef({ x: -100, y: -100 });
  const pinned = useRef<{ x: number; y: number } | null>(null);
  const color = LASER_COLORS[laser.color % LASER_COLORS.length];

  useEffect(() => {
    if (!laser.on) return;
    let raf = 0;
    const paint = () => {
      const p = pinned.current ?? pos.current;
      if (dotRef.current) dotRef.current.style.transform = `translate3d(${p.x}px, ${p.y}px, 0) translate(-50%, -50%)`;
      if (spotRef.current)
        spotRef.current.style.background = `radial-gradient(circle 130px at ${p.x}px ${p.y}px, transparent 0, transparent 100px, rgba(0,0,0,0.38) 170px)`;
    };
    const loop = () => { paint(); raf = requestAnimationFrame(loop); };
    const onMove = (e: PointerEvent) => {
      if (!pinned.current) { pos.current = { x: e.clientX, y: e.clientY }; }
    };
    const onClick = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("button, a, input, textarea, select, [role=button], [data-no-laser]")) return;
      if (pinned.current) { pinned.current = null; pos.current = { x: e.clientX, y: e.clientY }; }
      else pinned.current = { x: e.clientX, y: e.clientY };
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("click", onClick);
    raf = requestAnimationFrame(loop);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("click", onClick);
      cancelAnimationFrame(raf);
      pinned.current = null;
    };
  }, [laser.on]);

  if (!laser.on) return null;
  return (
    <>
      {laser.spot ? <div ref={spotRef} className="pointer-events-none fixed inset-0 z-[60] print:hidden" /> : null}
      <div
        ref={dotRef}
        className="laser-dot pointer-events-none fixed left-0 top-0 z-[61] h-5 w-5 rounded-full print:hidden"
        style={{ background: color, boxShadow: `0 0 12px 4px ${color}, 0 0 30px 10px ${color}55` }}
      />
      <div data-no-laser className="fixed bottom-20 left-1/2 z-[62] flex -translate-x-1/2 items-center gap-2 rounded-full border border-border bg-card/95 px-3 py-2 shadow-lg backdrop-blur lg:bottom-6 print:hidden">
        {LASER_COLORS.map((c, i) => (
          <button
            key={c}
            onClick={() => setLaser((s) => ({ ...s, color: i }))}
            className={`h-5 w-5 rounded-full border-2 ${i === laser.color ? "border-foreground" : "border-transparent"}`}
            style={{ background: c }}
            aria-label={c}
          />
        ))}
        <button
          onClick={() => setLaser((s) => ({ ...s, spot: !s.spot }))}
          className={`rounded-full px-2.5 py-1 text-xs font-semibold ${laser.spot ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}
        >
          {tr("تسليط الضوء", "Spotlight")}
        </button>
        <button
          onClick={() => setLaser((s) => ({ ...s, on: false }))}
          className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground"
        >
          {tr("إيقاف", "Off")}
        </button>
      </div>
    </>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { t, lang, setLang } = useI18n();
  const [key, , ready] = useLocal<string>(KEYS.apiKey, "");
  const loc = useLocation();
  const onHome = loc.pathname === "/";
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible" && !onHome) logActivity("min");
    }, 60000);
    return () => clearInterval(id);
  }, [onHome]);
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <Link to="/" className="flex items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary text-primary-foreground">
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
            <LaserToggle />
            <Link to="/" className="rounded-lg p-2 text-muted-foreground hover:bg-muted" title={t("goSetup")}>
              <KeyRound className="h-4 w-4" />
            </Link>
            <button onClick={() => setLang(lang === "ar" ? "en" : "ar")} className="flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-muted">
              <Languages className="h-4 w-4" /> {lang === "ar" ? "EN" : "عربي"}
            </button>
          </div>
        </div>
      </header>
      <FocusBar />
      <LaserFocus />

      <main className="mx-auto max-w-6xl px-4 pb-40 pt-6 lg:pb-10">
        {ready && !key && !onHome ? (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent-strong/40 bg-accent p-4 text-accent-foreground">
            <span>{t("needKey")}</span>
            <Link to="/" className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">{t("goSetup")}</Link>
          </div>
        ) : null}
        {children}
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-background lg:hidden print:hidden">
        {NAV.map((n) => (
          <Link key={n.to} to={n.to} className="flex flex-col items-center gap-1 py-2 text-[10px] text-muted-foreground" activeProps={{ className: "!text-primary font-semibold" }}>
            <n.icon className="h-5 w-5" />
            {t(n.k)}
          </Link>
        ))}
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
export function DocMultiPicker({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const [docs] = useDocs();
  const { t, tr } = useI18n();
  const [subjects] = useSubjects();
  const [sub, setSub] = useState("*");
  const list = useMemo(() => docs.filter((d) => sub === "*" || (d.subject ?? "") === sub), [docs, sub]);

  if (!docs.length)
    return (
      <div className="rounded-2xl border border-dashed border-border p-6 text-center text-muted-foreground">
        {t("noDocs")} <Link to="/library" className="font-semibold text-primary underline">{t("library")}</Link>
      </div>
    );

  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);

  return (
    <div className="w-full rounded-2xl border border-border bg-card p-3 md:w-96">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <FolderOpen className="h-4 w-4 text-primary" /> {tr("اختر ملفاتك", "Choose your files")}
        <span className="ms-auto text-xs font-normal text-muted-foreground">{value.length} {tr("محدد", "selected")}</span>
      </div>
      {subjects.length ? (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {["*", ...subjects].map((s) => (
            <button key={s} onClick={() => setSub(s)} className={`rounded-full border px-2.5 py-0.5 text-xs ${sub === s ? "border-primary bg-primary text-primary-foreground" : "border-border"}`}>
              {s === "*" ? tr("كل المواد", "All subjects") : s}
            </button>
          ))}
        </div>
      ) : null}
      <div className="max-h-56 space-y-1 overflow-y-auto">
        {list.map((d) => (
          <label key={d.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-muted">
            <input type="checkbox" checked={value.includes(d.id)} onChange={() => toggle(d.id)} className="h-4 w-4 accent-[var(--primary)]" />
            <span className="flex-1 truncate">{d.title}</span>
            {d.subject ? <span className="rounded-full bg-secondary px-2 text-[10px] text-secondary-foreground">{d.subject}</span> : null}
          </label>
        ))}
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

/**
 * Built-in narration. Uses Gemini's own Arabic-capable speech model so the
 * voice sounds the same on every device, and falls back to the browser voice
 * only if that fails.
 */
export function SpeakButton({ text }: { text: string }) {
  const { t, tr, lang } = useI18n();
  const [state, setState] = useState<"idle" | "loading" | "playing" | "paused">("idle");
  const [fallback, setFallback] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlsRef = useRef<(string | undefined)[]>([]);
  const chunksRef = useRef<string[]>([]);
  const idxRef = useRef(0);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      window.speechSynthesis?.cancel();
      urlsRef.current.forEach((u) => u && URL.revokeObjectURL(u));
    };
  }, []);

  const browserVoice = () => {
    const s = window.speechSynthesis;
    if (!s) return;
    const u = new SpeechSynthesisUtterance(speechText(text));
    u.lang = /[\u0600-\u06FF]/.test(text) || lang === "ar" ? "ar-SA" : "en-US";
    u.onend = () => setState("idle");
    s.cancel();
    s.speak(u);
    setFallback(true);
    setState("playing");
  };

  const playIdx = async (i: number) => {
    const chunks = chunksRef.current;
    if (i >= chunks.length) {
      setState("idle");
      return;
    }
    try {
      if (!urlsRef.current[i]) {
        setState("loading");
        const blob = await geminiSpeech(chunks[i] ?? "", { voice: lang === "ar" ? "Kore" : "Puck" });
        urlsRef.current[i] = URL.createObjectURL(blob);
      }
      const a = new Audio(urlsRef.current[i]!);
      audioRef.current = a;
      idxRef.current = i;
      a.onended = () => void playIdx(i + 1);
      await a.play();
      setState("playing");
    } catch {
      browserVoice();
    }
  };

  const toggle = () => {
    if (state === "playing") {
      if (fallback) {
        window.speechSynthesis?.cancel();
        setState("idle");
      } else {
        audioRef.current?.pause();
        setState("paused");
      }
      return;
    }
    if (state === "paused") {
      void audioRef.current?.play();
      setState("playing");
      return;
    }
    chunksRef.current = speechChunks(text);
    void playIdx(idxRef.current < chunksRef.current.length ? idxRef.current : 0);
  };

  const restart = () => {
    audioRef.current?.pause();
    window.speechSynthesis?.cancel();
    idxRef.current = 0;
    setFallback(false);
    chunksRef.current = speechChunks(text);
    void playIdx(0);
  };

  return (
    <div className="inline-flex items-center gap-1">
      <Btn variant="outline" onClick={toggle} type="button" disabled={state === "loading"}>
        {state === "loading" ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : state === "playing" ? (
          <Pause className="h-4 w-4" />
        ) : (
          <Volume2 className="h-4 w-4" />
        )}
        {state === "loading" ? tr("جارٍ تحضير الصوت…", "Preparing audio…") : state === "playing" ? t("stop") : state === "paused" ? tr("متابعة", "Resume") : t("listen")}
      </Btn>
      {state !== "idle" ? (
        <Btn variant="ghost" type="button" onClick={restart} title={tr("من البداية", "Restart")}>
          <RotateCcw className="h-4 w-4" />
        </Btn>
      ) : null}
    </div>
  );
}


export function ErrorNote({ error }: { error: string | null }) {
  if (!error) return null;
  return <div className="my-3 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</div>;
}

export function MicButton({ onText, disabled }: { onText: (t: string) => void; disabled?: boolean }) {
  const { tr, lang } = useI18n();
  const [on, setOn] = useState(false);
  const recRef = useRef<any>(null);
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
      try { recRef.current?.stop(); } catch { /* ignore */ }
      setOn(false);
      return;
    }
    const rec = new SR();
    recRef.current = rec;
    rec.lang = lang === "ar" ? "ar-EG" : "en-US";
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (e: any) => {
      let s = "";
      for (let i = 0; i < e.results.length; i++) s += e.results[i][0].transcript;
      onText(s);
    };
    rec.onend = () => setOn(false);
    rec.onerror = () => setOn(false);
    rec.start();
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

function inline(text: string, key: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|==[^=]+==|`[^`]+`)/g);
  return parts.map((p, i) => {
    if (p.startsWith("**") && p.endsWith("**")) return <strong key={key + i} className="font-bold text-primary">{p.slice(2, -2)}</strong>;
    if (p.startsWith("==") && p.endsWith("==")) return <mark key={key + i} className="rounded bg-accent px-1 text-accent-foreground">{p.slice(2, -2)}</mark>;
    if (p.startsWith("`") && p.endsWith("`")) return <code key={key + i} className="rounded bg-muted px-1">{p.slice(1, -1)}</code>;
    return p.replace(/\*/g, "");
  });
}

export function Md({ text }: { text: string }) {
  return (
    <div className="space-y-2 leading-relaxed">
      {text.split("\n").map((line, i) => {
        const l = line.trim();
        if (!l) return <div key={i} className="h-1" />;
        const h = /^(#{1,4})\s+(.*)/.exec(l);
        if (h) return <div key={i} className={`font-display font-bold ${(h[1] ?? "").length <= 2 ? "mt-3 text-lg" : "mt-2"}`}>{inline(h[2] ?? "", "h" + i)}</div>;
        const b = /^([-*•]|\d+[.)])\s+(.*)/.exec(l);
        if (b) return <div key={i} className="flex gap-2 ps-2"><span className="text-primary">{/\d/.test(b[1] ?? "") ? b[1] : "•"}</span><span>{inline(b[2] ?? "", "b" + i)}</span></div>;
        if (l.startsWith(">")) return <div key={i} className="rounded-xl border-s-4 border-primary bg-secondary px-3 py-2">{inline(l.slice(1).trim(), "q" + i)}</div>;
        return <p key={i}>{inline(l, "p" + i)}</p>;
      })}
    </div>
  );
}
