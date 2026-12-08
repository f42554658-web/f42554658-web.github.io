import { Link } from "@tanstack/react-router";
import { ArrowLeft, Flame, TrendingDown, TrendingUp } from "lucide-react";
import { handRoute, type AnswerLog, type Doc, type Mistake, type QuizResult } from "@/lib/store";

/** A tiny line of accuracy per week, 0..1, oldest on the right (Arabic reads right to left). */
function Spark({ points, hue }: { points: number[]; hue: string }) {
  const w = 116;
  const h = 32;
  const at = (i: number) => (points.length === 1 ? w / 2 : (i / (points.length - 1)) * w);
  const xy = points.map((v, i) => `${at(i).toFixed(1)},${(h - 2 - Math.max(0, Math.min(1, v)) * (h - 6)).toFixed(1)}`).join(" ");
  return (
    <svg width={w} height={h} className="overflow-visible" aria-hidden>
      <polyline points={xy} fill="none" stroke={hue} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
      {points.map((v, i) => (
        <circle key={i} cx={at(i)} cy={h - 2 - Math.max(0, Math.min(1, v)) * (h - 6)} r={2.2} fill={hue} />
      ))}
    </svg>
  );
}

const WEEK = 7 * 86400000;
const WEEKS = 6;

/**
 * What he is actually getting wrong, by subject and over time, and the one thing to do next.
 * Built from every answer logged in quizzes, the simulator and the drill tools, and from the
 * mistake notebook for anything answered before that log existed.
 */
export function AnswersBoard({
  docs,
  answers,
  results,
  mistakes,
  tr,
}: {
  docs: Doc[];
  answers: AnswerLog[];
  results: QuizResult[];
  mistakes: Mistake[];
  tr: (ar: string, en: string) => string;
}) {
  const NONE = tr("بدون مادة", "No subject");
  const subjectOf = (docId: string, title?: string, own?: string) =>
    own ?? docs.find((d) => d.id === docId)?.subject ?? (title ? docs.find((d) => d.title === title)?.subject : undefined) ?? "";
  const bucket = (at: number) => Math.floor((at - (Date.now() - WEEKS * WEEK)) / WEEK);

  // Per subject: how many answers, how many right, and the trend week by week.
  const perSubject = new Map<string, { name: string; right: number; total: number; weeks: number[][] }>();
  const add = (name: string, at: number, ok: boolean | null) => {
    const key = name || NONE;
    const cur = perSubject.get(key) ?? { name: key, right: 0, total: 0, weeks: Array.from({ length: WEEKS }, () => [0, 0]) };
    if (ok !== null) {
      cur.total += 1;
      if (ok) cur.right += 1;
      const b = bucket(at);
      if (b >= 0 && b < WEEKS) {
        const cell = cur.weeks[b]!;
        cell[0] = (cell[0] ?? 0) + (ok ? 1 : 0);
        cell[1] = (cell[1] ?? 0) + 1;
      }
    }
    perSubject.set(key, cur);
  };
  for (const a of answers) add(subjectOf(a.docId, undefined, a.subject), a.at, a.ok);
  // Older work: quiz and exam attempts only recorded the score, not each question.
  for (const r of results) {
    const cur = perSubject.get(subjectOf(r.docId, r.docTitle) || NONE);
    if (!cur) add(subjectOf(r.docId, r.docTitle), r.date, null);
    const bucketRow = perSubject.get(subjectOf(r.docId, r.docTitle) || NONE)!;
    bucketRow.total += r.total;
    bucketRow.right += r.right;
    const b = bucket(r.date);
    if (b >= 0 && b < WEEKS) {
      const cell = bucketRow.weeks[b]!;
      cell[0] = (cell[0] ?? 0) + r.right;
      cell[1] = (cell[1] ?? 0) + Math.max(1, r.total);
    }
  }
  const subjects = [...perSubject.values()]
    .filter((s) => s.total > 0)
    .map((s) => ({
      ...s,
      pct: Math.round((s.right / Math.max(1, s.total)) * 100),
      trend: s.weeks.map(([r, t]) => (t ? r! / t : NaN)).filter((v) => !Number.isNaN(v)),
    }))
    .sort((a, b) => a.pct - b.pct);

  // The topics he actually misses, named the way the question was asked.
  const topics = new Map<string, { topic: string; docId: string; right: number; total: number; page?: number }>();
  for (const a of answers) {
    const key = a.topic.trim().toLowerCase();
    if (!key) continue;
    const cur = topics.get(key) ?? { topic: a.topic.trim(), docId: a.docId, right: 0, total: 0, ...(a.page ? { page: a.page } : {}) };
    cur.total += 1;
    if (a.ok) cur.right += 1;
    topics.set(key, cur);
  }
  const weakest = [...topics.values()]
    .filter((t) => t.total - t.right > 0)
    .map((t) => ({ ...t, pct: Math.round((t.right / t.total) * 100) }))
    .sort((a, b) => a.pct - b.pct || b.total - a.total)
    .slice(0, 6);

  // Nothing logged yet: fall back to the notebook so the page is never empty.
  const fallback = !weakest.length && mistakes.length
    ? [...mistakes].sort((a, b) => b.misses - a.misses).slice(0, 6).map((m) => ({ topic: m.question, docId: m.docId, right: 0, total: m.misses, pct: 0, page: m.page }))
    : [];

  const next = weakest[0] ?? fallback[0] ?? null;
  const nextDoc = next ? docs.find((d) => d.id === next.docId) : undefined;

  if (!subjects.length && !weakest.length && !fallback.length) {
    return (
      <div className="mb-4 rounded-3xl border border-border bg-card p-5 text-sm text-muted-foreground">
        {tr("لسه مفيش إجابات متسجلة. حل اختبار أو استخدم كشكول الأخطاء، وبعدها الصفحة دي هتقولك أنت ضعيف في إيه بالظبط.", "No answers logged yet. Take a quiz or use the mistake notebook, then this page will tell you exactly what you are weak in.")}
      </div>
    );
  }

  return (
    <div className="mb-4 space-y-4">
      {next ? (
        <div className="rounded-3xl border-2 p-5" style={{ borderColor: "var(--accent-strong)", backgroundColor: "var(--card)" }}>
          <div className="mb-1 flex items-center gap-2 text-xs font-bold text-muted-foreground">
            <Flame className="h-4 w-4" /> {tr("اللي بعده", "Do this next")}
          </div>
          <p className="text-base font-bold leading-relaxed" dir="auto">
            {tr("أنت ضعيف في", "You are weak in")} «{next.topic}»{nextDoc ? ` — ${nextDoc.title}` : ""}{next.page ? ` · ${tr("صفحة", "page")} ${next.page}` : ""}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link
              to="/quiz"
              onClick={() => next && handRoute("/quiz", next.docId)}
              className="rounded-xl bg-primary px-3 py-2 text-sm font-bold text-primary-foreground"
            >
              {tr("اختبرني في النقطة دي", "Quiz me on this")}
            </Link>
            <Link to="/drill" className="rounded-xl border border-border px-3 py-2 text-sm font-bold">
              {tr("افتح كشكول الأخطاء", "Open the mistake notebook")}
            </Link>
          </div>
        </div>
      ) : null}

      {subjects.length ? (
        <div className="rounded-3xl border border-border bg-card p-5">
          <div className="mb-3 flex items-center gap-2 text-sm font-bold">
            <TrendingUp className="h-4 w-4" /> {tr("دقتك في كل مادة", "Your accuracy per subject")}
            <span className="text-xs font-normal text-muted-foreground">{tr("آخر ٦ أسابيع", "last 6 weeks")}</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {subjects.map((s) => (
              <div key={s.name} className="min-w-0 rounded-2xl border border-border p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 break-words text-sm font-bold" dir="auto">{s.name}</span>
                  <span className="shrink-0 font-display text-xl font-bold tabular-nums">{s.pct}%</span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">{s.right}/{s.total} {tr("إجابة", "answers")}</span>
                  {s.trend.length > 1 ? <Spark points={s.trend} hue={`hsl(${s.pct >= 70 ? 150 : s.pct >= 45 ? 42 : 8} 65% 45%)`} /> : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {(weakest.length ? weakest : fallback).length ? (
        <div className="rounded-3xl border border-border bg-card p-5">
          <div className="mb-3 flex items-center gap-2 text-sm font-bold">
            <TrendingDown className="h-4 w-4" /> {tr("أضعف النقاط", "Weakest topics")}
          </div>
          <ul className="space-y-2">
            {(weakest.length ? weakest : fallback).map((t, i) => (
              <li key={i} className="flex items-start gap-2 rounded-2xl border border-border p-3 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold" dir="auto">{t.topic}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground" dir="auto">
                    {docs.find((d) => d.id === t.docId)?.title ?? ""}{t.page ? ` · ${tr("صفحة", "p.")} ${t.page}` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-xs font-bold tabular-nums">{t.pct}%</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
