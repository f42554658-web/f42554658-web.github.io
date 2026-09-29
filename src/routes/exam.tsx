import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlarmClock, Timer, Trophy } from "lucide-react";
import { Btn, DocMultiPicker, ErrorNote, PageTitle } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { bankKey, KEYS, logActivity, logWeakness, readLocal, uid, useDocs, useLocal, type QuizResult } from "@/lib/store";

import { meta } from "@/lib/meta";

export const Route = createFileRoute("/exam")({
  head: () => meta("محاكي الامتحان — Studley AI", "امتحان تجريبي بمؤقت تنازلي وتقرير نهائي يحدد نقاط ضعفك في المستند."),
  component: Exam,
});

type Q =
  | { type: "mcq"; question: string; options: string[]; answer: number; explanation: string; page?: number }
  | { type: "fill"; question: string; answer: string; explanation: string; page?: number }
  | { type: "essay"; question: string; rubric: string; page?: number };

type Gradable = Extract<Q, { type: "mcq" | "fill" }> & { docId?: string; docTitle?: string };

const norm = (s: string) =>
  s.toLowerCase().replace(/[\s.,،؛:!?"'«»]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه");

function Exam() {
  const { t, tr } = useI18n();
  const [ids, setIds] = useState<string[]>([]);
  const [docs] = useDocs();
  const sel = useMemo(() => docs.filter((d) => ids.includes(d.id)), [docs, ids]);
  const [mins, setMins] = useState(20);
  const [count, setCount] = useState(20);
  const [qs, setQs] = useState<Gradable[]>([]);
  const [ans, setAns] = useState<Record<number, string>>({});
  const [left, setLeft] = useState(0);
  const [phase, setPhase] = useState<"setup" | "running" | "done">("setup");
  const [err, setErr] = useState<string | null>(null);
  const [, setResults] = useLocal<QuizResult[]>(KEYS.quizResults, []);
  const savedRef = useRef(false);

  const bank = useMemo(
    () =>
      sel.flatMap((d) =>
        readLocal<Q[]>(bankKey(d.id), [])
          .filter((q): q is Extract<Q, { type: "mcq" | "fill" }> => q.type === "mcq" || q.type === "fill")
          .map((q) => ({ ...q, docId: d.id, docTitle: d.title })),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ids.join("+"), phase],
  );

  const start = () => {
    if (!sel.length) return;
    if (bank.length < 3) {
      setErr(tr("ابنِ بنك الأسئلة من صفحة الاختبارات أولاً.", "Build the question bank from the Quizzes page first."));
      return;
    }
    setErr(null);
    const shuffled = [...bank].sort(() => Math.random() - 0.5).slice(0, Math.min(count, bank.length));
    setQs(shuffled);
    setAns({});
    setLeft(mins * 60);
    savedRef.current = false;
    setPhase("running");
  };


  const grade = (q: Gradable, a: string) =>
    q.type === "mcq"
      ? Number(a) === q.answer
      : !!a && (norm(a) === norm(q.answer) || (norm(a).length > 2 && norm(q.answer).includes(norm(a))));

  const right = qs.filter((q, i) => grade(q, ans[i] ?? "")).length;
  const pct = qs.length ? Math.round((right / qs.length) * 100) : 0;

  const submit = () => {
    if (savedRef.current) return;
    savedRef.current = true;
    const wrong: Gradable[] = [];
    qs.forEach((q, i) => {
      logActivity("answered");
      if (grade(q, ans[i] ?? "")) logActivity("correct");
      else wrong.push(q);
    });
    if (sel.length) {
      const title = sel.length > 1 ? `${tr("امتحان شامل", "Full exam")}: ${sel.map((d) => d.title).join(" + ").slice(0, 60)}` : `${tr("امتحان", "Exam")}: ${sel[0]!.title}`;
      setResults((p) => [...p, { id: uid(), docId: sel[0]!.id, docTitle: title, date: Date.now(), right, total: qs.length }]);
      logWeakness(
        wrong.slice(0, 15).map((q) => ({ docId: q.docId ?? sel[0]!.id, docTitle: q.docTitle ?? sel[0]!.title, topic: q.question, page: q.page, date: Date.now() })),
      );
    }
    setPhase("done");
  };


  useEffect(() => {
    if (phase !== "running") return;
    const id = setInterval(() => {
      setLeft((s) => {
        if (s <= 1) {
          clearInterval(id);
          submit();
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, qs.length]);

  const mmss = `${String(Math.floor(left / 60)).padStart(2, "0")}:${String(left % 60).padStart(2, "0")}`;
  const weakPages = [...new Set(qs.filter((q, i) => !grade(q, ans[i] ?? "")).map((q) => q.page).filter(Boolean))].sort((a, b) => (a as number) - (b as number));

  if (phase === "setup")
    return (
      <div>
        <PageTitle title={t("exam")} sub={tr("جو امتحان حقيقي: اختر ملفاً أو عدة ملفات من نفس المادة.", "A real exam feel: pick one file or several from the same subject.")} />
        <div className="max-w-xl space-y-4 rounded-3xl border border-border bg-card p-6">
          <DocMultiPicker value={ids} onChange={setIds} />
          <div className="text-sm text-muted-foreground">{sel.length ? `${bank.length} ${tr("سؤال متاح في البنك", "questions available in the bank")}` : ""}</div>

          <div>
            <div className="mb-2 font-semibold">{tr("مدة الامتحان", "Exam length")}</div>
            <div className="flex flex-wrap gap-2">
              {[10, 20, 30, 45, 60].map((m) => (
                <button key={m} onClick={() => setMins(m)} className={`rounded-full border px-4 py-1.5 text-sm ${mins === m ? "border-primary bg-primary text-primary-foreground" : "border-border"}`}>{m} {tr("دقيقة", "min")}</button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-2 font-semibold">{tr("عدد الأسئلة", "Number of questions")}</div>
            <div className="flex flex-wrap gap-2">
              {[10, 20, 30, 50].map((c) => (
                <button key={c} onClick={() => setCount(c)} className={`rounded-full border px-4 py-1.5 text-sm ${count === c ? "border-primary bg-primary text-primary-foreground" : "border-border"}`}>{c}</button>
              ))}
            </div>
          </div>
          <ErrorNote error={err} />
          <Btn onClick={start} disabled={!sel.length}><Timer className="h-4 w-4" /> {tr("ابدأ الامتحان", "Start exam")}</Btn>
          {sel.length && bank.length < 3 ? (
            <p className="text-sm text-muted-foreground">{tr("لا يوجد بنك أسئلة لهذه الملفات بعد — ", "No question bank for these files yet — ")}<Link to="/quiz" className="font-semibold text-primary underline">{tr("ابنِه من هنا", "build it here")}</Link></p>
          ) : null}

        </div>
      </div>
    );

  if (phase === "done")
    return (
      <div>
        <PageTitle title={tr("نتيجة الامتحان", "Exam result")} />
        <div className="space-y-4">
          <div className="rounded-3xl border border-border bg-card p-6 text-center">
            <Trophy className={`mx-auto mb-2 h-10 w-10 ${pct >= 60 ? "text-success" : "text-destructive"}`} />
            <div className="font-display text-5xl font-bold">{pct}%</div>
            <div className="mt-1 text-muted-foreground">{right} / {qs.length} {tr("إجابة صحيحة", "correct")}</div>
            {weakPages.length ? (
              <div className="mt-4 rounded-2xl bg-secondary p-3 text-sm text-secondary-foreground">
                {tr("راجع هذه الصفحات: ", "Review these pages: ")}{weakPages.join(", ")}
              </div>
            ) : null}
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Btn onClick={() => setPhase("setup")}>{tr("امتحان جديد", "New exam")}</Btn>
              <Link to="/progress"><Btn variant="outline">{t("progress")}</Btn></Link>
            </div>
          </div>
          {qs.map((q, i) => {
            const ok = grade(q, ans[i] ?? "");
            return (
              <div key={i} className={`rounded-2xl border p-4 ${ok ? "border-success/40 bg-success/5" : "border-destructive/40 bg-destructive/5"}`}>
                <div className="mb-2 font-semibold">{i + 1}. {q.question}</div>
                <div className="text-sm">
                  <div>{tr("إجابتك:", "Your answer:")} {q.type === "mcq" ? (q.options[Number(ans[i])] ?? tr("لم تُجب", "no answer")) : (ans[i] || tr("لم تُجب", "no answer"))}</div>
                  {!ok ? <div className="mt-1 font-semibold text-success">{tr("الصحيح:", "Correct:")} {q.type === "mcq" ? q.options[q.answer] : q.answer}</div> : null}
                  <div className="mt-2 text-muted-foreground">{q.explanation}{q.page ? ` (${t("page")} ${q.page})` : ""}</div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );

  const answered = Object.values(ans).filter((v) => v !== "").length;
  return (
    <div>
      <div className="sticky top-16 z-20 mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-background/95 p-3 backdrop-blur">
        <div className={`flex items-center gap-2 font-display text-2xl font-bold ${left < 60 ? "text-destructive" : ""}`}>
          <AlarmClock className="h-5 w-5" /> {mmss}
        </div>
        <div className="text-sm text-muted-foreground">{answered} / {qs.length} {tr("مُجاب", "answered")}</div>
        <Btn onClick={submit}>{tr("سلّم الامتحان", "Submit exam")}</Btn>
      </div>
      <div className="space-y-4">
        {qs.map((q, i) => (
          <div key={i} className="rounded-3xl border border-border bg-card p-5">
            <div className="mb-3 font-semibold">{i + 1}. {q.question}</div>
            {q.type === "mcq" ? (
              <div className="grid gap-2">
                {q.options.map((o, j) => (
                  <button key={j} onClick={() => setAns((p) => ({ ...p, [i]: String(j) }))} className={`rounded-xl border px-4 py-2.5 text-start ${ans[i] === String(j) ? "border-primary bg-secondary" : "border-border hover:bg-muted"}`}>{o}</button>
                ))}
              </div>
            ) : (
              <input value={ans[i] ?? ""} onChange={(e) => setAns((p) => ({ ...p, [i]: e.target.value }))} className="w-full rounded-xl border border-input bg-background px-3 py-2.5" />
            )}
          </div>
        ))}
      </div>
      <div className="mt-6"><Btn className="w-full" onClick={submit}>{tr("سلّم الامتحان", "Submit exam")}</Btn></div>
    </div>
  );
}
