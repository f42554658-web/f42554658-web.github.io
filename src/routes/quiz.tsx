import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Sparkles, XCircle } from "lucide-react";
import { Btn, DocPicker, ErrorNote, PageTitle } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { docContext, KEYS, uid, useDocs, useLocal, type QuizResult } from "@/lib/store";
import { geminiJSON, langHint } from "@/lib/gemini";
import { meta } from "@/lib/meta";

export const Route = createFileRoute("/quiz")({
  head: () => meta("الاختبارات التدريبية — Studley AI", "اختبارات اختيار من متعدد وملء فراغات وأسئلة مقالية يصححها الذكاء الاصطناعي."),
  component: Quiz,
});

type Q =
  | { type: "mcq"; question: string; options: string[]; answer: number; explanation: string; page?: number }
  | { type: "fill"; question: string; answer: string; explanation: string; page?: number }
  | { type: "essay"; question: string; rubric: string; page?: number };

type Feedback = { correct: boolean; text: string; score?: number };

function Quiz() {
  const { t, tr, lang } = useI18n();
  const [docId, setDocId] = useState("");
  const [docs] = useDocs();
  const [qs, setQs] = useState<Q[]>([]);
  const [ans, setAns] = useState<Record<number, string>>({});
  const [fb, setFb] = useState<Record<number, Feedback>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const doc = docs.find((d) => d.id === docId);

  const gen = async () => {
    if (!doc) return;
    setBusy("gen");
    setErr(null);
    try {
      const r = await geminiJSON<{ questions: Q[] }>({
        contents: `Create a comprehensive quiz with EVERY possible question from the document — cover every sentence, fact and concept, do not limit the count: mostly "mcq" (4 options, answer = 0-based index), plus "fill" (question contains "____", answer is a short word/phrase) and some "essay" (with a grading rubric). Include explanation and page (from [Page N]). Return JSON {"questions":[...]} with fields exactly: type, question, options, answer, explanation, rubric, page. ${langHint(lang)}\n\n${docContext(doc)}`,
      });
      setQs(r.questions);
      setAns({});
      setFb({});
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const norm = (s: string) => s.toLowerCase().replace(/[\s.,،؛:!?"'«»]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه");

  const check = async (i: number) => {
    const q = qs[i];
    if (!q) return;
    const a = ans[i] ?? "";
    if (q.type === "mcq") {
      const ok = Number(a) === q.answer;
      setFb((p) => ({ ...p, [i]: { correct: ok, text: q.explanation } }));
    } else if (q.type === "fill") {
      const ok = norm(a) === norm(q.answer) || (norm(a).length > 2 && norm(q.answer).includes(norm(a)));
      setFb((p) => ({ ...p, [i]: { correct: ok, text: `${tr("الإجابة:", "Answer:")} ${q.answer}. ${q.explanation}` } }));
    } else if (doc) {
      setBusy(String(i));
      try {
        const r = await geminiJSON<{ score: number; feedback: string }>({
          contents: `Grade this student essay answer from 0-10 using the rubric and document. Give constructive feedback: strengths, what's missing, and a model answer outline. Return JSON {"score":number,"feedback":string}. ${langHint(lang)}\n\nQUESTION: ${q.question}\nRUBRIC: ${q.rubric}\nSTUDENT ANSWER: ${a}\n\nDOCUMENT:\n${docContext(doc, 150000)}`,
        });
        setFb((p) => ({ ...p, [i]: { correct: r.score >= 6, text: r.feedback, score: r.score } }));
      } catch (e) {
        setErr((e as Error).message);
      } finally {
        setBusy(null);
      }
    }
  };

  const done = Object.keys(fb).length;
  const right = Object.values(fb).filter((f) => f.correct).length;
  const [, setResults] = useLocal<QuizResult[]>(KEYS.quizResults, []);
  const saved = useRef(false);
  useEffect(() => {
    if (qs.length && done === qs.length && !saved.current && doc) {
      saved.current = true;
      setResults((p) => [...p, { id: uid(), docId: doc.id, docTitle: doc.title, date: Date.now(), right, total: qs.length }]);
    }
    if (done === 0) saved.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, qs.length]);

  return (
    <div>
      <PageTitle title={t("quiz")} sub={done ? `${tr("النتيجة", "Score")}: ${right}/${done}` : undefined}>
        <div className="flex flex-wrap gap-2">
          <DocPicker value={docId} onChange={setDocId} />
          <Btn onClick={gen} disabled={!doc || !!busy}><Sparkles className="h-4 w-4" /> {busy === "gen" ? t("working") : tr("اختبار جديد", "New quiz")}</Btn>
        </div>
      </PageTitle>
      <ErrorNote error={err} />
      <div className="space-y-4">
        {qs.map((q, i) => (
          <div key={i} className="rounded-3xl border border-border bg-card p-5">
            <div className="mb-3 flex items-center gap-2 text-xs text-muted-foreground">
              <span className="rounded-full bg-secondary px-2 py-0.5 text-secondary-foreground">
                {q.type === "mcq" ? tr("اختيار من متعدد", "Multiple choice") : q.type === "fill" ? tr("ملء الفراغ", "Fill in the blank") : tr("مقالي", "Essay")}
              </span>
              {q.page ? <span>{t("page")} {q.page}</span> : null}
            </div>
            <div className="mb-4 font-semibold">{i + 1}. {q.question}</div>
            {q.type === "mcq" ? (
              <div className="grid gap-2">
                {q.options.map((o, j) => {
                  const f = fb[i];
                  const sel = ans[i] === String(j);
                  const cls = f ? (j === q.answer ? "border-success bg-success/10" : sel ? "border-destructive bg-destructive/10" : "border-border") : sel ? "border-primary bg-secondary" : "border-border hover:bg-muted";
                  return (
                    <button key={j} disabled={!!f} onClick={() => setAns((p) => ({ ...p, [i]: String(j) }))} className={`rounded-xl border px-4 py-2.5 text-start ${cls}`}>{o}</button>
                  );
                })}
              </div>
            ) : q.type === "fill" ? (
              <input value={ans[i] ?? ""} disabled={!!fb[i]} onChange={(e) => setAns((p) => ({ ...p, [i]: e.target.value }))} className="w-full rounded-xl border border-input bg-background px-3 py-2.5" />
            ) : (
              <textarea rows={5} value={ans[i] ?? ""} disabled={!!fb[i]} onChange={(e) => setAns((p) => ({ ...p, [i]: e.target.value }))} className="w-full rounded-xl border border-input bg-background px-3 py-2.5" />
            )}
            {fb[i] ? (
              <div className={`mt-3 flex gap-2 rounded-xl p-3 text-sm ${fb[i].correct ? "bg-success/10" : "bg-destructive/10"}`}>
                {fb[i].correct ? <CheckCircle2 className="h-5 w-5 shrink-0 text-success" /> : <XCircle className="h-5 w-5 shrink-0 text-destructive" />}
                <div className="whitespace-pre-wrap">{fb[i].score !== undefined ? <b>{fb[i].score}/10 — </b> : null}{fb[i].text}</div>
              </div>
            ) : (
              <Btn className="mt-3" variant="outline" disabled={!ans[i] || !!busy} onClick={() => check(i)}>{busy === String(i) ? t("working") : q.type === "essay" ? tr("صحّح بالذكاء الاصطناعي", "Grade with AI") : tr("تحقق", "Check")}</Btn>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
