import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Pause, Play, RotateCcw, Sparkles } from "lucide-react";
import { Btn, ErrorNote, PageTitle } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { KEYS, useDocs, useLocal, type Card } from "@/lib/store";
import { geminiJSON, langHint } from "@/lib/gemini";
import { meta } from "@/lib/meta";

export const Route = createFileRoute("/plan")({
  head: () => meta("خطة المذاكرة — Studley AI", "خطة مذاكرة تكيفية حسب موعد الامتحان ومستواك مع مؤقت بومودورو."),
  component: Plan,
});

type Day = { date: string; tasks: { text: string; minutes: number; done?: boolean }[] };

function Pomodoro() {
  const { tr } = useI18n();
  const [mode, setMode] = useState<"focus" | "break">("focus");
  const total = mode === "focus" ? 25 * 60 : 5 * 60;
  const [left, setLeft] = useState(total);
  const [run, setRun] = useState(false);
  const [count, setCount] = useLocal<number>("studley.pomos", 0);
  const [, setFocus] = useLocal<Record<string, number>>(KEYS.focus, {});
  useEffect(() => {
    if (!run) return;
    const id = setInterval(() => setLeft((l) => l - 1), 1000);
    return () => clearInterval(id);
  }, [run]);
  useEffect(() => {
    if (left > 0) return;
    if (mode === "focus") {
      setCount((c) => c + 1);
      const day = new Date().toISOString().slice(0, 10);
      setFocus((f) => ({ ...f, [day]: (f[day] ?? 0) + 25 }));
    }
    const next = mode === "focus" ? "break" : "focus";
    setMode(next);
    setLeft(next === "focus" ? 25 * 60 : 5 * 60);
    try { new Audio("data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=").play(); } catch { /* noop */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left]);
  const pct = 1 - left / total;
  const mm = String(Math.floor(Math.max(left, 0) / 60)).padStart(2, "0");
  const ss = String(Math.max(left, 0) % 60).padStart(2, "0");
  return (
    <div className="rounded-3xl border border-border bg-card p-6 text-center">
      <div className="mb-2 text-sm font-semibold text-muted-foreground">{mode === "focus" ? tr("تركيز", "Focus") : tr("استراحة", "Break")}</div>
      <div className="relative mx-auto grid h-48 w-48 place-items-center rounded-full" style={{ background: `conic-gradient(var(--${mode === "focus" ? "primary" : "accent-strong"}) ${pct * 360}deg, var(--muted) 0)` }}>
        <div className="grid h-40 w-40 place-items-center rounded-full bg-card font-display text-4xl font-bold" dir="ltr">{mm}:{ss}</div>
      </div>
      <div className="mt-4 flex justify-center gap-2">
        <Btn onClick={() => setRun(!run)}>{run ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}</Btn>
        <Btn variant="outline" onClick={() => { setRun(false); setLeft(total); }}><RotateCcw className="h-4 w-4" /></Btn>
      </div>
      <div className="mt-3 text-sm text-muted-foreground">{tr("جلسات مكتملة:", "Sessions done:")} {count}</div>
    </div>
  );
}

function Plan() {
  const { t, tr, lang } = useI18n();
  const [docs] = useDocs();
  const [cards] = useLocal<Card[]>(KEYS.cards, []);
  const [plan, setPlan] = useLocal<Day[]>(KEYS.plan, []);
  const [exam, setExam] = useState("");
  const [hours, setHours] = useState(2);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const gen = async () => {
    setBusy(true);
    setErr(null);
    try {
      const stats = docs.map((d) => {
        const dc = cards.filter((c) => c.docId === d.id);
        return `- "${d.title}" (${d.pages.length} pages): ${dc.length} cards, ${dc.filter((c) => c.interval >= 6).length} mastered, ${dc.reduce((s, c) => s + c.lapses, 0)} lapses`;
      });
      const done = plan.flatMap((d) => d.tasks.filter((x) => x.done).map((x) => x.text));
      const r = await geminiJSON<{ days: Day[] }>({
        contents: `Today is ${new Date().toISOString().slice(0, 10)}. Exam date: ${exam}. Available: ${hours} hours/day. Create an adaptive day-by-day study plan up to the exam (max 21 days). Prioritize weak material (few mastered cards, many lapses). Mix reading, flashcard review, quizzes, and pomodoro-sized tasks. Include review days before the exam. Already completed: ${done.join("; ") || "none"}.\nMaterials:\n${stats.join("\n") || "none"}\nReturn JSON {"days":[{"date":"YYYY-MM-DD","tasks":[{"text":string,"minutes":number}]}]}. ${langHint(lang)}`,
      });
      setPlan(r.days);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggle = (di: number, ti: number) =>
    setPlan((p) => p.map((d, i) => (i !== di ? d : { ...d, tasks: d.tasks.map((x, j) => (j === ti ? { ...x, done: !x.done } : x)) })));

  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div>
        <PageTitle title={t("plan")} sub={tr("تتكيّف مع تقدّمك في البطاقات والمهام.", "Adapts to your flashcard and task progress.")} />
        <div className="mb-4 flex flex-wrap items-end gap-3 rounded-3xl border border-border bg-card p-4">
          <label className="text-sm">{tr("موعد الامتحان", "Exam date")}<input type="date" value={exam} onChange={(e) => setExam(e.target.value)} className="mt-1 block rounded-xl border border-input bg-background px-3 py-2" /></label>
          <label className="text-sm">{tr("ساعات يومياً", "Hours/day")}<input type="number" min={1} max={12} value={hours} onChange={(e) => setHours(+e.target.value)} className="mt-1 block w-24 rounded-xl border border-input bg-background px-3 py-2" /></label>
          <Btn onClick={gen} disabled={!exam || busy}><Sparkles className="h-4 w-4" /> {busy ? t("working") : plan.length ? tr("أعد التكييف", "Re-adapt") : t("generate")}</Btn>
        </div>
        <ErrorNote error={err} />
        <div className="space-y-3">
          {plan.map((d, di) => (
            <div key={di} className={`rounded-2xl border bg-card p-4 ${d.date === today ? "border-primary" : "border-border"}`}>
              <div className="mb-2 font-semibold">{new Date(d.date).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-US", { weekday: "long", day: "numeric", month: "short" })}</div>
              {d.tasks.map((x, ti) => (
                <label key={ti} className="flex cursor-pointer items-start gap-3 py-1.5">
                  <input type="checkbox" checked={!!x.done} onChange={() => toggle(di, ti)} className="mt-1 h-4 w-4 accent-[var(--primary)]" />
                  <span className={x.done ? "text-muted-foreground line-through" : ""}>{x.text} <span className="text-xs text-muted-foreground">· {x.minutes} {tr("د", "min")}</span></span>
                </label>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="lg:sticky lg:top-20 lg:self-start"><Pomodoro /></div>
    </div>
  );
}
