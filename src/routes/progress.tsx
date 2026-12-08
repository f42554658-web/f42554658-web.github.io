import { createFileRoute, Link } from "@tanstack/react-router";
import { AnswersBoard } from "@/components/progress-trends";
import { Award, Clock, Layers, ListChecks, Timer, TrendingUp } from "lucide-react";
import { PageTitle } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { ACTIVITY_KEY, ANSWERS_KEY, KEYS, MISTAKES_KEY, WEAK_KEY, type AnswerLog, type Mistake, type Weakness, useDocs, useLocal, type Card, type DayActivity, type QuizResult } from "@/lib/store";
import { meta } from "@/lib/meta";

export const Route = createFileRoute("/progress")({
  head: () => meta("تقدّمي في المذاكرة — Studley AI", "لوحة تقدمك: البطاقات المتقنة، نتائج الاختبارات، ووقت التركيز."),
  component: Progress,
});

function Stat({ icon: Icon, label, value, sub }: { icon: typeof Clock; label: string; value: string | number; sub?: string }) {
  return (
    <div className="min-w-0 rounded-3xl border border-border bg-card p-5">
      <div className="mb-3 flex items-center gap-2 text-sm text-muted-foreground">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-secondary text-secondary-foreground"><Icon className="h-4 w-4" /></span>
        {label}
      </div>
      <div className="font-display text-3xl font-bold">{value}</div>
      {sub ? <div className="mt-1 text-xs text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

function Progress() {
  const { t, tr, lang } = useI18n();
  const [docs] = useDocs();
  const [cards] = useLocal<Card[]>(KEYS.cards, []);
  const [results] = useLocal<QuizResult[]>(KEYS.quizResults, []);
  const [focus] = useLocal<Record<string, number>>(KEYS.focus, {});
  const [pomos] = useLocal<number>("studley.pomos", 0);
  const [act] = useLocal<Record<string, DayActivity>>(ACTIVITY_KEY, {});
  const sum = (f: keyof DayActivity) => Object.values(act).reduce((s, d) => s + (d[f] ?? 0), 0);
  const studyMin = sum("min"), answered = sum("answered"), correct = sum("correct"), reviewed = sum("cards"), msgs = sum("msgs");
  // Local calendar day, not UTC: after midnight in Cairo the UTC key is still yesterday.
  const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const streak = (() => { let n = 0; for (let i = 0; ; i++) { const k = ymd(new Date(Date.now() - i * 86400000)); const d = act[k]; if (d && (d.min || d.answered || d.cards || d.msgs)) n++; else if (i > 0) break; if (i > 365) break; } return n; })();

  const mastered = cards.filter((c) => (c.interval >= 6 || c.reps >= 2)).length;
  const due = cards.filter((c) => c.due <= Date.now()).length;
  const totalMin = Object.values(focus).reduce((s, m) => s + m, 0) + studyMin;
  const hours = Math.floor(totalMin / 60);
  const avg = results.length ? Math.round((results.reduce((s, r) => s + r.right / Math.max(1, r.total), 0) / results.length) * 100) : 0;

  // last 7 days focus
  const days: { label: string; min: number }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    const key = ymd(d);
    days.push({
      label: d.toLocaleDateString(lang === "ar" ? "ar-EG" : "en-US", { weekday: "short" }),
      min: (focus[key] ?? 0) + (act[key]?.min ?? 0),
    });
  }
  const maxMin = Math.max(25, ...days.map((d) => d.min));

  const masteredPct = cards.length ? Math.round((mastered / cards.length) * 100) : 0;
  const recent = [...results].sort((a, b) => b.date - a.date).slice(0, 8);

  const [mistakes] = useLocal<Mistake[]>(MISTAKES_KEY, []);
  const [answers] = useLocal<AnswerLog[]>(ANSWERS_KEY, []);
  const [weak] = useLocal<Weakness[]>(WEAK_KEY, []);
  const readiness = docs.map((d) => {
    const dc = cards.filter((c) => c.docId === d.id);
    const cardPct = dc.length ? dc.filter((c) => c.interval >= 6 || c.reps >= 2).length / dc.length : null;
    const rs = results.filter((r) => r.docId === d.id || r.docTitle.includes(d.title));
    const quizPct = rs.length ? rs.slice(-5).reduce((s, r) => s + r.right / Math.max(1, r.total), 0) / Math.min(5, rs.length) : null;
    const parts = [cardPct, quizPct].filter((x): x is number => x !== null);
    const base = parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : 0;
    const miss = mistakes.filter((m) => m.docId === d.id).length;
    const pct = Math.max(0, Math.min(100, Math.round(base * 100 - Math.min(20, miss * 2))));
    const pages = [...new Set([...mistakes.filter((m) => m.docId === d.id), ...weak.filter((w) => w.docId === d.id)].map((x) => x.page).filter(Boolean))].slice(0, 8);
    return { d, pct, miss, pages, has: parts.length > 0 };
  });

  // Everything grouped by the subject the user files his documents under.
  const bySubject = (() => {
    const map = new Map<string, { name: string; kind: "sec" | "lec" | "none"; docs: number; pages: number; cards: number; mastered: number; quiz: number[]; miss: number; ready: number[] }>();
    for (const r of readiness) {
      // A section is its own bucket: Sec 3 and Sec 4 of one subject must not average into each other.
      const name = [(r.d.subject ?? "").trim(), r.d.section?.label].filter(Boolean).join(" · ") || tr("بدون مادة", "No subject");
      const kind = r.d.section?.kind === "sec" ? "sec" : r.d.section?.kind === "lec" ? "lec" : "none";
      const row = map.get(name) ?? { name, kind, docs: 0, pages: 0, cards: 0, mastered: 0, quiz: [], miss: 0, ready: [] };
      const dc = cards.filter((c) => c.docId === r.d.id);
      row.docs += 1;
      row.pages += r.d.pages.length;
      row.cards += dc.length;
      row.mastered += dc.filter((c) => c.interval >= 6 || c.reps >= 2).length;
      row.quiz.push(...results.filter((q) => q.docId === r.d.id).map((q) => q.right / Math.max(1, q.total)));
      row.miss += r.miss;
      if (r.has) row.ready.push(r.pct);
      map.set(name, row);
    }
    return [...map.values()]
      .map((r) => ({
        ...r,
        cardPct: r.cards ? Math.round((r.mastered / r.cards) * 100) : null,
        quizPct: r.quiz.length ? Math.round((r.quiz.reduce((a, b) => a + b, 0) / r.quiz.length) * 100) : null,
        readyPct: r.ready.length ? Math.round(r.ready.reduce((a, b) => a + b, 0) / r.ready.length) : null,
      }))
      // Sections and lectures sit apart: a Sec 3 and a Sec 4 average must never be read as one number.
      .sort((a, b) => (a.kind === b.kind ? (b.readyPct ?? -1) - (a.readyPct ?? -1) : a.kind === "sec" ? -1 : b.kind === "sec" ? 1 : a.kind === "lec" ? -1 : 1));
  })();
  const scored = bySubject.filter((r) => r.readyPct !== null);
  const weakest = scored.length ? scored[scored.length - 1] : undefined;
  const strongest = scored.length > 1 ? scored[0] : undefined;

  return (
    <div>
      <PageTitle title={t("progress")} sub={tr("نظرة شاملة على رحلة مذاكرتك.", "A full view of your study journey.")} />

      <AnswersBoard docs={docs} answers={answers} results={results} mistakes={mistakes} tr={tr} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={Layers} label={tr("بطاقات أتقنتها", "Cards mastered")} value={`${mastered}/${cards.length}`} sub={cards.length ? `${masteredPct}% · ${due} ${tr("مستحقة للمراجعة", "due for review")}` : tr("لا بطاقات بعد", "No cards yet")} />
        <Stat icon={ListChecks} label={tr("متوسط الاختبارات", "Quiz average")} value={results.length ? `${avg}%` : "—"} sub={`${results.length} ${tr("اختباراً مكتملاً", "quizzes completed")}`} />
        <Stat icon={Clock} label={tr("وقت التركيز", "Focus time")} value={hours ? `${hours}${tr("س", "h")} ${totalMin % 60}${tr("د", "m")}` : `${totalMin}${tr("د", "m")}`} sub={tr("مذاكرة داخل التطبيق + بومودورو", "In-app study + pomodoro")} />
        <Stat icon={Award} label={tr("أسئلة أجبتها", "Questions answered")} value={answered} sub={answered ? `${Math.round((correct / answered) * 100)}% ${tr("صحيحة", "correct")}` : tr("ابدأ من بنك الأسئلة", "Start from the question bank")} />
        <Stat icon={Layers} label={tr("مراجعات البطاقات", "Card reviews")} value={reviewed} />
        <Stat icon={TrendingUp} label={tr("أيام متتالية", "Day streak")} value={streak} sub={`${msgs} ${tr("سؤالاً للمدرس", "tutor questions")}`} />
        <Stat icon={Timer} label={tr("جلسات التركيز", "Focus sessions")} value={pomos} sub={tr("جلسة مكتملة (25 دقيقة)", "completed 25-min sessions")} />
      </div>

      <div className="mt-6 min-w-0 max-w-full overflow-hidden rounded-3xl border border-border bg-card p-5">
        <h2 className="mb-1 flex items-center gap-2 font-display text-lg font-bold"><Layers className="h-5 w-5 text-primary" /> {tr("تقدّمك حسب المادة", "Progress by subject")}</h2>
        <p className="mb-4 text-xs text-muted-foreground">
          {bySubject.length
            ? tr("كل مادة لوحدها: مستنداتها، بطاقاتها، اختباراتها وجاهزيتها.", "Each subject on its own: documents, cards, quizzes and readiness.")
            : tr("ملفاتك بتتجمع هنا حسب المادة اللي تحطها في المكتبة.", "Your files group here by the subject you set in the Library.")}
        </p>
        {bySubject.length ? (
          <>
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
              {bySubject.map((r) => {
                const pct = r.readyPct ?? r.cardPct ?? 0;
                const tone = r.readyPct === null ? "bg-primary/50" : pct >= 75 ? "bg-success" : pct >= 45 ? "bg-accent-strong" : "bg-destructive";
                return (
                  <div key={r.name} className="min-w-0 rounded-2xl border border-border p-4">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate font-display text-base font-bold">
                        {r.name}
                        <span className={`ms-2 rounded-full px-2 py-0.5 text-[11px] font-normal ${r.kind === "sec" ? "bg-primary/10 text-primary" : r.kind === "lec" ? "bg-accent text-accent-foreground" : "bg-muted text-muted-foreground"}`}>
                          {r.kind === "sec" ? tr("سكشن", "section") : r.kind === "lec" ? tr("محاضرة", "lecture") : tr("غير محدد", "not marked")}
                        </span>
                      </span>
                      <span className="shrink-0 font-display text-2xl font-bold">{r.readyPct !== null ? `${r.readyPct}%` : r.cardPct !== null ? `${r.cardPct}%` : "—"}</span>
                    </div>
                    <div className="h-2.5 w-full max-w-full overflow-hidden rounded-full bg-muted"><div className={`h-full max-w-full rounded-full ${tone}`} style={{ width: `${pct}%` }} /></div>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                      <span>{r.docs} {tr("مستند", "docs")} · {r.pages} {tr("صفحة", "pages")}</span>
                      <span>{tr("بطاقات:", "Cards:")} {r.mastered}/{r.cards}</span>
                      <span>{tr("اختبار:", "Quiz:")} {r.quizPct !== null ? `${r.quizPct}%` : "—"}</span>
                      <span>{tr("أخطاء:", "Mistakes:")} {r.miss}</span>
                    </div>
                  </div>
                );
              })}
            </div>
            {weakest && strongest ? (
              <div className="mt-4 rounded-2xl border border-accent-strong/40 bg-accent p-4 text-sm text-accent-foreground">
                {tr("أولوية النهاردة:", "Today's priority:")} <b>{weakest.name}</b> ({weakest.readyPct}%) — {tr("أقوى مادة عندك", "your strongest is")} <b>{strongest.name}</b> ({strongest.readyPct}%).
              </div>
            ) : null}
          </>
        ) : null}
      </div>

      <div className="mt-6 min-w-0 max-w-full overflow-hidden rounded-3xl border border-border bg-card p-5">
        <h2 className="mb-4 flex items-center gap-2 font-display text-lg font-bold"><Award className="h-5 w-5 text-primary" /> {tr("جاهزيتك للامتحان", "Exam readiness")}</h2>
        {readiness.length ? (
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
            {readiness.map(({ d, pct, miss, pages, has }) => (
              <div key={d.id} className="min-w-0 rounded-2xl border border-border p-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate font-semibold">{d.title}{d.section ? <span className="ms-2 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-normal text-secondary-foreground">{d.section.label}</span> : null}</span>
                  <span className={`font-display text-2xl font-bold ${pct >= 75 ? "text-success" : pct >= 45 ? "text-accent-strong" : "text-destructive"}`}>{has ? `${pct}%` : "—"}</span>
                </div>
                <div className="h-2.5 w-full max-w-full overflow-hidden rounded-full bg-muted"><div className={`h-full max-w-full rounded-full ${pct >= 75 ? "bg-success" : pct >= 45 ? "bg-accent-strong" : "bg-destructive"}`} style={{ width: `${pct}%` }} /></div>
                <div className="mt-2 break-words text-xs text-muted-foreground">
                  {has ? `${miss} ${tr("خطأ في الكشكول", "mistakes in notebook")}` : tr("راجع بطاقات أو حل اختباراً لحساب الجاهزية", "Review cards or take a quiz to measure readiness")}
                  {pages.length ? ` · ${tr("راجع صفحات:", "Review pages:")} ${pages.join("، ")}` : ""}
                </div>
              </div>
            ))}
          </div>
        ) : <p className="text-sm text-muted-foreground">{tr("أضف مستندات من المكتبة أولاً.", "Add documents from the Library first.")}</p>}
        <Link to="/drill" className="mt-4 inline-block text-sm font-semibold text-primary underline">{tr("افتح التدريب الذكي وكشكول الأخطاء", "Open Smart Drill & mistake notebook")}</Link>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="min-w-0 rounded-3xl border border-border bg-card p-5">
          <h2 className="mb-4 flex items-center gap-2 font-display text-lg font-bold"><TrendingUp className="h-5 w-5 text-primary" /> {tr("وقت التركيز — آخر 7 أيام", "Focus time — last 7 days")}</h2>
          <div className="flex h-40 min-w-0 max-w-full items-end gap-2 overflow-hidden" dir="ltr">
            {days.map((d, i) => (
              <div key={i} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                <span className="text-[10px] text-muted-foreground">{d.min || ""}</span>
                <div className="w-full max-w-full rounded-t-lg bg-primary/80" style={{ height: `${Math.max(3, (d.min / maxMin) * 100)}%` }} />
                <span className="text-[10px] text-muted-foreground">{d.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="min-w-0 rounded-3xl border border-border bg-card p-5">
          <h2 className="mb-4 flex items-center gap-2 font-display text-lg font-bold"><Award className="h-5 w-5 text-primary" /> {tr("إتقان البطاقات حسب المستند", "Card mastery by document")}</h2>
          {docs.length ? (
            <div className="min-w-0 max-w-full space-y-3">
              {docs.map((d) => {
                const dc = cards.filter((c) => c.docId === d.id);
                const m = dc.filter((c) => (c.interval >= 6 || c.reps >= 2)).length;
                const pct = dc.length ? Math.round((m / dc.length) * 100) : 0;
                return (
                  <div key={d.id} className="min-w-0 max-w-full">
                    <div className="mb-1 flex justify-between gap-2 text-sm">
                      <span className="min-w-0 truncate">{d.title}</span>
                      <span className="shrink-0 text-muted-foreground">{m}/{dc.length}</span>
                    </div>
                    <div className="h-2.5 w-full max-w-full overflow-hidden rounded-full bg-muted">
                      <div className="h-full max-w-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{tr("أضف مستندات من المكتبة أولاً.", "Add documents from the Library first.")}</p>
          )}
        </div>
      </div>

      <div className="mt-4 min-w-0 max-w-full overflow-hidden rounded-3xl border border-border bg-card p-5">
        <h2 className="mb-4 flex items-center gap-2 font-display text-lg font-bold"><ListChecks className="h-5 w-5 text-primary" /> {tr("سجل الاختبارات", "Quiz history")}</h2>
        {recent.length ? (
          <div className="divide-y divide-border">
            {recent.map((r) => {
              const pct = Math.round((r.right / Math.max(1, r.total)) * 100);
              return (
                <div key={r.id} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{r.docTitle}</div>
                    <div className="text-xs text-muted-foreground">{new Date(r.date).toLocaleString(lang === "ar" ? "ar-EG" : "en-US", { dateStyle: "medium", timeStyle: "short" })}</div>
                  </div>
                  <div className="h-2.5 w-28 max-w-full shrink-0 overflow-hidden rounded-full bg-muted">
                    <div className={`h-full rounded-full ${pct >= 70 ? "bg-success" : pct >= 40 ? "bg-accent-strong" : "bg-destructive"}`} style={{ width: `${pct}%` }} />
                  </div>
                  <span className="w-16 text-end text-sm font-bold">{r.right}/{r.total} · {pct}%</span>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {tr("لم تكمل أي اختبار بعد. جرّب صفحة", "No completed quizzes yet. Try the")}{" "}
            <Link to="/quiz" className="font-semibold text-primary underline">{t("quiz")}</Link>.
          </p>
        )}
      </div>
    </div>
  );
}
