import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ClipboardList, Sparkles, XCircle } from "lucide-react";
import { Btn, DocPicker, ErrorNote, Md, PageTitle, SpeakButton } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { bankKey, KEYS, logActivity, logAnswer, logMistake, logWeakness, readLocal, saneBank, takeRouteDoc, uid, useDocs, useLocal, writeLocal, docContext, type Doc, type QuizResult } from "@/lib/store";
import { gemini, geminiJSON, langHint } from "@/lib/gemini";

import { meta } from "@/lib/meta";
import { BlueprintPicker, bpPrompt, BP_KEY, DEFAULT_BP, setJob, type Blueprint } from "@/lib/examstyle";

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
  useEffect(() => {
    const d = takeRouteDoc("/quiz");
    if (d) setDocId(d);
  }, []);
  const [docs] = useDocs();
  const [qs, setQs] = useState<Q[]>([]);
  const [ans, setAns] = useState<Record<number, string>>({});
  const [fb, setFb] = useState<Record<number, Feedback>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const doc = docs.find((d) => d.id === docId);

  const [prog, setProg] = useState("");
  const [filter, setFilter] = useState<"all" | Q["type"]>("all");
  useEffect(() => {
    if (doc) { setQs(saneBank<Q>(readLocal<unknown>(bankKey(doc.id), []))); setAns({}); setFb({}); }
  }, [doc?.id]);

  const chunks = (d: Doc) => {
    const out: { from: number; text: string }[] = [];
    let cur = "", from = 1;
    d.pages.forEach((p, i) => {
      if (cur.length > 14000) { out.push({ from, text: cur }); cur = ""; from = i + 1; }
      cur += `[Page ${i + 1}]\n${p}\n\n`;
    });
    if (cur.trim()) out.push({ from, text: cur });
    return out;
  };

  const gen = async () => {
    if (!doc) return;
    setBusy("gen");
    setErr(null);
    const all: Q[] = [];
    const style = bpPrompt(readLocal<Blueprint>(BP_KEY, DEFAULT_BP));
    const d0 = doc;
    setJob({ title: d0.title, prog: "", to: "/quiz" });
    try {
      const cs = chunks(doc);
      for (let c = 0; c < cs.length; c++) {
        setProg(`${c + 1}/${cs.length}`); setJob({ title: d0.title, prog: `${c + 1}/${cs.length}`, to: "/quiz" });
        const r = await geminiJSON<{ questions: Q[] }>({
          contents: `You are an expert exam writer. Analyze the following text LINE BY LINE and build an exhaustive question bank: every definition, fact, number, rule, cause/effect, comparison, example and process must be covered by at least one question. Mix recall, understanding, application and analysis levels (deep, exam-style, not superficial). Use types: "mcq" (4 plausible options, answer = 0-based index, tricky distractors), "fill" (question contains "____", answer is a short word/phrase), "essay" (analytical question with a grading rubric). Aim for roughly 60% mcq, 25% fill, 15% essay, and as many questions as the content supports (typically 15-30 for this part). Each question needs a detailed explanation and page (from [Page N]). ${style} Return JSON {"questions":[...]} with fields exactly: type, question, options, answer, explanation, rubric, page. ${langHint(lang)}\n\n${cs[c]!.text}`,
        });
        all.push(...(Array.isArray(r.questions) ? r.questions.filter((q) => q && String((q as Q).question ?? "").trim()) : []));
        // Never blank the on-screen bank with an empty partial result.
        if (all.length) setQs([...all]);
      }
      // An empty answer must never wipe a bank that already works.
      if (!all.length) throw new Error(tr("الموديل رجّع صفر أسئلة من الملف ده، فالبنك القديم زي ما هو. جرّب تاني.", "The model returned no questions for this file, so the existing bank is untouched. Try again."));
      writeLocal(bankKey(d0.id), all);
      setJob({ title: d0.title, prog: "", to: "/quiz", done: true });
      setAns({});
      setFb({});
      saved.current = false;
    } catch (e) {
      if (all.length) writeLocal(bankKey(d0.id), all);
      setJob({ title: d0.title, prog: "", to: "/quiz", error: "1" });
      setErr((e as Error).message);
    } finally {
      setBusy(null);
      setProg("");
    }
  };

  const record = (ok: boolean, q?: Q, yours?: string) => {
    logActivity("answered");
    if (ok) logActivity("correct");
    if (q && doc) logAnswer({ docId: doc.id, subject: doc.subject, topic: q.question, page: q.page, ok });
    else if (q && doc) logMistake(q as never, doc, yours);
    if (!ok && q && doc) logWeakness([{ docId: doc.id, docTitle: doc.title, topic: q.question, page: q.page, date: Date.now() }]);
  };


  const norm = (v: unknown) => String(v ?? "").toLowerCase().replace(/[\s.,،؛:!?"'«»]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه");

  const check = async (i: number) => {
    const q = qs[i];
    if (!q) return;
    const a = ans[i] ?? "";
    if (q.type === "mcq") {
      const ok = Number(a) === q.answer;
      setFb((p) => ({ ...p, [i]: { correct: ok, text: q.explanation } }));
      record(ok, q, a);
    } else if (q.type === "fill") {
      const ok = norm(a) === norm(q.answer) || (norm(a).length > 2 && norm(q.answer).includes(norm(a)));
      setFb((p) => ({ ...p, [i]: { correct: ok, text: `${tr("الإجابة:", "Answer:")} ${q.answer}. ${q.explanation}` } }));
      record(ok, q, a);
    } else if (doc) {
      setBusy(String(i));
      try {
        const r = await geminiJSON<{ score: number; feedback: string }>({
          contents: `Grade this student essay answer from 0-10 using the rubric and document. Give constructive feedback: strengths, what's missing, and a model answer outline. Return JSON {"score":number,"feedback":string}. ${langHint(lang)}\n\nQUESTION: ${q.question}\nRUBRIC: ${q.rubric}\nSTUDENT ANSWER: ${a}\n\nDOCUMENT:\n${docContext(doc, 150000)}`,
        });
        setFb((p) => ({ ...p, [i]: { correct: r.score >= 6, text: r.feedback, score: r.score } }));
        record(r.score >= 6, q);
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
  const [report, setReport] = useState<string | null>(null);
  const saved = useRef(false);
  const finish = () => {
    if (!doc || !done || saved.current) return;
    saved.current = true;
    setResults((p) => [...p, { id: uid(), docId: doc.id, docTitle: doc.title, date: Date.now(), right, total: done }]);
  };
  useEffect(() => {
    if (qs.length && done === qs.length) finish();
    if (done === 0) saved.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, qs.length]);
  const retry = () => { finish(); setAns({}); setFb({}); setReport(null); saved.current = false; };

  const makeReport = async () => {
    if (!done) return;
    setBusy("report");
    setErr(null);
    try {
      const wrong = Object.entries(fb)
        .filter(([, f]) => !f.correct)
        .map(([i]) => qs[Number(i)])
        .filter(Boolean) as Q[];
      const txt = await gemini({
        contents: `A student answered ${done} questions on "${doc?.title ?? ""}" and got ${right} right (${Math.round((right / done) * 100)}%).
Questions they got wrong:\n${wrong.map((q) => `- ${q.question}${q.page ? ` (p. ${q.page})` : ""}`).join("\n") || "(none)"}

Write a short markdown report: (1) "## مستواك" / "## Your level" one honest sentence with a level label, (2) "## نقاط الضعف" the exact weak topics with page numbers, (3) "## خطة التطوير" 3-5 concrete next steps (pages to re-read, minutes, when to re-test). Be brief and practical. ${langHint(lang)}`,
      });
      setReport(txt);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };


  return (
    <div>
      <PageTitle title={t("quiz")} sub={qs.length ? `${qs.length} ${tr("سؤال في البنك", "questions in bank")}${done ? ` · ${tr("النتيجة", "Score")}: ${right}/${done}` : ""}` : undefined}>
        <div className="flex flex-wrap gap-2">
          <DocPicker value={docId} onChange={setDocId} />
          {doc ? <BlueprintPicker /> : null}
          <Btn onClick={gen} disabled={!doc || !!busy}><Sparkles className="h-4 w-4" /> {busy === "gen" ? `${t("working")} ${prog}` : qs.length ? tr("إعادة بناء البنك", "Rebuild bank") : tr("ابنِ بنك الأسئلة", "Build question bank")}</Btn>
          {done ? <Btn variant="outline" onClick={retry}>{tr("احفظ وابدأ من جديد", "Save & restart")}</Btn> : null}
          {done ? <Btn variant="outline" onClick={makeReport} disabled={!!busy}><ClipboardList className="h-4 w-4" /> {busy === "report" ? t("working") : tr("تقرير مستواي", "My level report")}</Btn> : null}
        </div>
      </PageTitle>
      <ErrorNote error={err} />
      {report ? (
        <div className="mb-4 rounded-3xl border border-border bg-card p-5">
          <Md text={report} />
          <div className="mt-3"><SpeakButton text={report} /></div>
        </div>
      ) : null}

      {qs.length ? (
        <div className="mb-4 flex flex-wrap gap-2">
          {(["all", "mcq", "fill", "essay"] as const).map((f) => (
            <button key={f} onClick={() => setFilter(f)} className={`rounded-full border px-3 py-1 text-sm ${filter === f ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"}`}>
              {f === "all" ? tr("الكل", "All") : f === "mcq" ? tr("اختيار من متعدد", "MCQ") : f === "fill" ? tr("ملء الفراغ", "Fill") : tr("مقالي", "Essay")} ({f === "all" ? qs.length : qs.filter((q) => q.type === f).length})
            </button>
          ))}
        </div>
      ) : null}
      <div className="space-y-4">
        {qs.map((q, i) => filter !== "all" && q.type !== filter ? null : (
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
