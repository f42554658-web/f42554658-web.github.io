import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlarmClock, ClipboardList, Printer, Sparkles, Timer, Trophy } from "lucide-react";
import { Btn, DocMultiPicker, ErrorNote, Md, MicButton, PageTitle, printHtml } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { bankKey, docContext, KEYS, logActivity, logMistake, logWeakness, readLocal, saneBank, takeRouteDoc, uid, useDocs, useLocal, writeLocal, type Doc, type QuizResult } from "@/lib/store";
import { gemini, geminiJSON, langHint } from "@/lib/gemini";
import { runJob } from "@/lib/jobs";

import { meta } from "@/lib/meta";
import { BlueprintPicker, bpPrompt, BP_KEY, DEFAULT_BP, setJob, type Blueprint } from "@/lib/examstyle";
import { ExamRefBox, examRefPrompt } from "@/lib/examref";

export const Route = createFileRoute("/exam")({
  head: () => meta("محاكي الامتحان — Studley AI", "امتحان كامل حتى 50 سؤالاً مع قسم مقالي يصححه الذكاء الاصطناعي وتقرير نقاط ضعف."),
  component: Exam,
});

type Q =
  | { type: "mcq"; question: string; options: string[]; answer: number; explanation: string; page?: number }
  | { type: "fill"; question: string; answer: string; explanation: string; page?: number }
  | { type: "essay"; question: string; rubric: string; page?: number };

type Tag = { docId?: string; docTitle?: string };
type Item = Q & Tag;
type Obj = Extract<Q, { type: "mcq" | "fill" }> & Tag;
type Essay = Extract<Q, { type: "essay" }> & Tag;

const isObj = (q: Item): q is Obj => q.type === "mcq" || q.type === "fill";
const isEssay = (q: Item): q is Essay => q.type === "essay";

const norm = (s: string) =>
  s.toLowerCase().replace(/[\s.,،؛:!?"'«»]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه");

const shuffle = <T,>(a: T[]) => [...a].sort(() => Math.random() - 0.5);

/** An exam in progress, so leaving the page or a reload does not throw his answers away. */
const RUN_KEY = "studley.exam.running";
type SavedExam = { ids: string[]; qs: Item[]; ans: Record<number, string>; marks: Record<number, { score: number; feedback: string }>; left: number; at: number };

function Exam() {
  const { t, tr, lang } = useI18n();
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    const d = takeRouteDoc("/exam");
    if (d) setIds([d]);
  }, []);
  const [docs] = useDocs();
  const sel = useMemo(() => docs.filter((d) => ids.includes(d.id)), [docs, ids]);
  const [mins, setMins] = useState(20);
  const [count, setCount] = useState(20);
  const [essayPct, setEssayPct] = useState(50);
  const [pressure, setPressure] = useState(false);
  const [qs, setQs] = useState<Item[]>([]);
  const [ans, setAns] = useState<Record<number, string>>({});
  const [marks, setMarks] = useState<Record<number, { score: number; feedback: string }>>({});
  const [left, setLeft] = useState(0);
  const [phase, setPhase] = useState<"setup" | "running" | "done">("setup");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [report, setReport] = useState<string | null>(null);
  const [resume, setResume] = useState<SavedExam | null>(() => {
    const v = readLocal<SavedExam | null>(RUN_KEY, null);
    // A saved exam written by an older build, or half-written, must never blank this page.
    if (!v || !Array.isArray(v.qs)) return null;
    const qs = v.qs.filter((q) => q && String((q as Item).question ?? "").trim());
    const at = Number(v.at) || 0;
    if (!qs.length || Date.now() - at > 12 * 3600_000) return null;
    return {
      ids: Array.isArray(v.ids) ? v.ids : [],
      qs,
      ans: v.ans && typeof v.ans === "object" ? v.ans : {},
      marks: v.marks && typeof v.marks === "object" ? v.marks : {},
      left: Number(v.left) > 0 ? Number(v.left) : 0,
      at,
    };
  });
  const [, setResults] = useLocal<QuizResult[]>(KEYS.quizResults, []);
  const savedRef = useRef(false);
  const leftRef = useRef(0);
  leftRef.current = left;
  const [bankVer, setBankVer] = useState(0);

  const bank = useMemo(
    () =>
      sel.flatMap((d) =>
        saneBank<Q>(readLocal<unknown>(bankKey(d.id), [])).map((q) => ({ ...q, docId: d.id, docTitle: d.title }) as Item),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ids.join("+"), phase, bankVer],
  );

  const bankObj = bank.filter(isObj);
  const bankEssay = bank.filter(isEssay);
  const wantEssay = Math.round((count * essayPct) / 100);
  const wantObj = count - wantEssay;
  const examMins = pressure ? Math.max(5, Math.ceil((count * 45) / 60)) : mins;

  /** Ask Gemini for the questions the bank is still missing, and keep them. */
  const genMissing = async (needObj: number, needEssay: number): Promise<Item[]> =>
    runJob({
      title: sel.map((x) => x.title).join("، "),
      to: "/exam",
      run: async (progress) => {
    const out: Item[] = [];
    const perObj = Math.ceil(needObj / sel.length);
    const perEssay = Math.ceil(needEssay / sel.length);
    const style = bpPrompt(readLocal<Blueprint>(BP_KEY, DEFAULT_BP));
    for (let i = 0; i < sel.length; i++) {
      const d = sel[i] as Doc;
      const ref = examRefPrompt(d.subject || d.id);
      setBusy(`gen:${i + 1}/${sel.length}`); progress(`${i + 1}/${sel.length} — ${d.title}`);
      const r = await geminiJSON<{ questions: Q[] }>({
        contents: `You are an expert exam writer. Read the material below line by line and write NEW exam questions: exactly ${perObj} objective questions (about 70% "mcq" with 4 plausible options and answer as a 0-based index, 30% "fill" whose question contains "____" and a short answer) and exactly ${perEssay} "essay" questions with a detailed grading rubric. Deep, exam-style, no trivia repeats. ${style} Each question needs "explanation" (for objective) and "page" taken from the [Page N] markers. Return JSON {"questions":[{"type","question","options","answer","explanation","rubric","page"}]}. ${langHint(lang)}${ref ? `\n\n${ref}` : ""}\n\n${docContext(d, 140000)}`,
      });
      const fresh = (r.questions ?? []).filter((q) => q && q.type && q.question);
      writeLocal(bankKey(d.id), [...readLocal<Q[]>(bankKey(d.id), []), ...fresh]);
      out.push(...fresh.map((q) => ({ ...q, docId: d.id, docTitle: d.title }) as Item));
    }
    setBankVer((v) => v + 1);
    return out;
      },
    });

  const start = async () => {
    if (!sel.length) return;
    setErr(null);
    try {
      let objPool = bankObj;
      let essayPool = bankEssay;
      const needObj = Math.max(0, wantObj - objPool.length);
      const needEssay = Math.max(0, wantEssay - essayPool.length);
      if (needObj || needEssay) {
        const fresh = await genMissing(needObj, needEssay);
        objPool = [...objPool, ...fresh.filter(isObj)];
        essayPool = [...essayPool, ...fresh.filter(isEssay)];
      }
      const picked = [...shuffle(objPool).slice(0, wantObj), ...shuffle(essayPool).slice(0, wantEssay)];
      if (picked.length < 3) {
        setErr(tr("لم نتمكن من تجهيز أسئلة كافية. جرّب مرة أخرى أو ابنِ بنك الأسئلة من صفحة الاختبارات.", "We could not prepare enough questions. Try again or build the bank from the Quizzes page."));
        return;
      }
      setQs(picked);
      setAns({});
      setMarks({});
      setReport(null);
      setLeft(examMins * 60);
      savedRef.current = false;
      setPhase("running");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const gradeObj = (q: Obj, a: string) =>
    q.type === "mcq"
      ? Number(a) === q.answer
      : !!a && (norm(a) === norm(q.answer) || (norm(a).length > 2 && norm(q.answer).includes(norm(a))));

  const objIdx = qs.map((q, i) => ({ q, i })).filter((x) => isObj(x.q));
  const essayIdx = qs.map((q, i) => ({ q, i })).filter((x) => isEssay(x.q));
  const right = objIdx.filter((x) => gradeObj(x.q as Obj, ans[x.i] ?? "")).length;
  const essayPoints = essayIdx.reduce((s, x) => s + (marks[x.i]?.score ?? 0) / 10, 0);
  const pct = qs.length ? Math.round(((right + essayPoints) / qs.length) * 100) : 0;

  const submit = async () => {
    if (savedRef.current) return;
    savedRef.current = true;
    setPhase("done");
    try { localStorage.removeItem(RUN_KEY); } catch { /* ignore */ }

    // Essays go to Gemini in a single batch so the wait stays short.
    let got: Record<number, { score: number; feedback: string }> = {};
    const toGrade = essayIdx.filter((x) => (ans[x.i] ?? "").trim().length > 2);
    if (toGrade.length) {
      setBusy("grade");
      try {
        const body = toGrade
          .map((x) => `#${x.i}\nQUESTION: ${x.q.question}\nRUBRIC: ${(x.q as Essay).rubric ?? "-"}\nSTUDENT ANSWER: ${ans[x.i]}`)
          .join("\n\n");
        const r = await geminiJSON<{ items: { index: number; score: number; feedback: string }[] }>({
          contents: `Grade each student essay answer from 0 to 10 against its rubric. For each, give feedback with: what they stated correctly, what they missed, and a short model answer outline. "index" must be the number after # for that answer. Return JSON {"items":[{"index":number,"score":number,"feedback":string}]}. ${langHint(lang)}\n\n${body}`,
        });
        got = Object.fromEntries((r.items ?? []).map((it) => [it.index, { score: Math.max(0, Math.min(10, it.score)), feedback: it.feedback }]));
        setMarks(got);
      } catch (e) {
        setErr((e as Error).message);
      } finally {
        setBusy(null);
      }
    }

    const wrong: Item[] = [];
    objIdx.forEach((x) => {
      logActivity("answered");
      if (gradeObj(x.q as Obj, ans[x.i] ?? "")) logActivity("correct");
      else {
        wrong.push(x.q);
        const d = sel.find((d) => d.id === x.q.docId) ?? sel[0];
        if (d) logMistake(x.q as never, d, ans[x.i]);
      }
    });
    essayIdx.forEach((x) => {
      logActivity("answered");
      const s = got[x.i]?.score ?? 0;
      if (s >= 6) logActivity("correct");
      else wrong.push(x.q);
    });

    if (sel.length) {
      const points = objIdx.filter((x) => gradeObj(x.q as Obj, ans[x.i] ?? "")).length
        + essayIdx.reduce((s, x) => s + (got[x.i]?.score ?? 0) / 10, 0);
      const first = sel[0] as Doc;
      const title = sel.length > 1
        ? `${tr("امتحان شامل", "Full exam")}: ${sel.map((d) => d.title).join(" + ").slice(0, 60)}`
        : `${tr("امتحان", "Exam")}: ${first.title}`;
      setResults((p) => [...p, { id: uid(), docId: first.id, docTitle: title, date: Date.now(), right: Math.round(points), total: qs.length }]);
      logWeakness(
        wrong.slice(0, 20).map((q) => ({ docId: q.docId ?? first.id, docTitle: q.docTitle ?? first.title, topic: q.question, page: q.page, date: Date.now() })),
      );
    }
  };

  // Keep the running exam on the device: answers, marks and the time left.
  useEffect(() => {
    if (phase !== "running" || !qs.length) return;
    const save = () => writeLocal(RUN_KEY, { ids, qs, ans, marks, left: leftRef.current, at: Date.now() } satisfies SavedExam);
    save();
    const id = setInterval(save, 20000);
    return () => clearInterval(id);
  }, [phase, qs, ans, marks, ids]);

  useEffect(() => {
    if (phase !== "running") return;
    const id = setInterval(() => {
      setLeft((s) => {
        if (s <= 1) {
          clearInterval(id);
          void submit();
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, qs.length]);

  const makeReport = async () => {
    setBusy("report");
    setErr(null);
    try {
      const wrongTxt = [
        ...objIdx.filter((x) => !gradeObj(x.q as Obj, ans[x.i] ?? "")).map((x) => `- ${x.q.question}${x.q.page ? ` (p. ${x.q.page})` : ""}`),
        ...essayIdx.filter((x) => (marks[x.i]?.score ?? 0) < 6).map((x) => `- (essay) ${x.q.question}${x.q.page ? ` (p. ${x.q.page})` : ""}`),
      ].join("\n") || "(none)";
      const txt = await gemini({
        contents: `A student sat a ${qs.length}-question exam (${objIdx.length} objective, ${essayIdx.length} essay) and scored ${pct}%.
Questions they lost marks on:\n${wrongTxt}

Write a short markdown report: (1) "## مستواك" / "## Your level" one honest sentence with a level label, (2) "## نقاط الضعف" the exact weak topics with page numbers, (3) "## خطة التطوير" 3-5 concrete next steps with pages and minutes. Be brief and practical. ${langHint(lang)}`,
      });
      setReport(txt);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const printPaper = () => {
    const paper = qs
      .map((q, i) => {
        const head = `${i + 1}. ${q.question}`;
        if (q.type === "mcq") return `${head}\n${q.options.map((o, j) => `   ${String.fromCharCode(65 + j)}) ${o}`).join("\n")}`;
        if (q.type === "fill") return head;
        return `${head}\n   ....................................................\n   ....................................................`;
      })
      .join("\n\n");
    const keyTxt = qs
      .map((q, i) => (q.type === "mcq" ? `${i + 1}. ${String.fromCharCode(65 + q.answer)}) ${q.options[q.answer]}` : q.type === "fill" ? `${i + 1}. ${q.answer}` : `${i + 1}. ${tr("مقالي — حسب المعيار", "Essay — per rubric")}`))
      .join("\n");
    printHtml(
      `${tr("ورقة امتحان", "Exam paper")} — ${sel.map((d) => d.title).join(" + ")}`,
      `${paper}\n\n\n=== ${tr("نموذج الإجابة", "Answer key")} ===\n${keyTxt}`,
      lang === "ar" ? "rtl" : "ltr",
    );
  };

  const mmss = `${String(Math.floor(left / 60)).padStart(2, "0")}:${String(left % 60).padStart(2, "0")}`;
  const weakPages = [...new Set(objIdx.filter((x) => !gradeObj(x.q as Obj, ans[x.i] ?? "")).map((x) => x.q.page).filter(Boolean))].sort((a, b) => (a as number) - (b as number));

  if (phase === "setup")
    return (
      <div>
        <PageTitle title={t("exam")} sub={tr("امتحان كامل: موضوعي ومقالي، حتى 50 سؤالاً، من ملف واحد أو عدة ملفات.", "A full exam: objective and essay, up to 50 questions, from one file or several.")} />
        {resume ? (
          <div className="mb-4 max-w-xl rounded-2xl border border-primary/40 bg-primary/5 p-4 text-sm">
            <p className="font-semibold">
              {tr(
                `فيه امتحان بدأته وفاضل ${Math.floor(resume.left / 60)}:${String(resume.left % 60).padStart(2, "0")} وإجاباته محفوظة.`,
                `You have an exam in progress with ${Math.floor(resume.left / 60)}:${String(resume.left % 60).padStart(2, "0")} left and your answers saved.`,
              )}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Btn
                onClick={() => {
                  setIds(resume.ids);
                  setQs(resume.qs);
                  setAns(resume.ans);
                  setMarks(resume.marks);
                  setLeft(resume.left);
                  savedRef.current = false;
                  setResume(null);
                  setPhase("running");
                }}
              >
                {tr("كمّل من حيث وقفت", "Pick it up")}
              </Btn>
              <Btn
                variant="outline"
                onClick={() => {
                  try { localStorage.removeItem(RUN_KEY); } catch { /* ignore */ }
                  setResume(null);
                }}
              >
                {tr("امسحه وابدأ من جديد", "Discard it")}
              </Btn>
            </div>
          </div>
        ) : null}
        <div className="max-w-xl space-y-4 rounded-3xl border border-border bg-card p-6">
          <DocMultiPicker value={ids} onChange={setIds} />
          {sel.length ? <BlueprintPicker /> : null}
          {sel.length ? <div className="mt-3"><ExamRefBox subject={(sel[0] as Doc).subject || (sel[0] as Doc).id} ar={lang !== "en"} /></div> : null}
          {sel.length ? (
            <div className="rounded-2xl bg-secondary p-3 text-sm text-secondary-foreground">
              {tr("متاح في بنكك:", "Available in your bank:")} {bankObj.filter((q) => q.type === "mcq").length} {tr("اختيار من متعدد", "multiple choice")} · {bankObj.filter((q) => q.type === "fill").length} {tr("ملء فراغ", "fill in the blank")} · {bankEssay.length} {tr("مقالي", "essay")}
              <div className="mt-1 text-xs">
                {wantObj > bankObj.length || wantEssay > bankEssay.length
                  ? tr(`سنولّد الناقص تلقائياً عند البدء (${Math.max(0, wantObj - bankObj.length)} موضوعي، ${Math.max(0, wantEssay - bankEssay.length)} مقالي).`, `Missing questions will be generated when you start (${Math.max(0, wantObj - bankObj.length)} objective, ${Math.max(0, wantEssay - bankEssay.length)} essay).`)
                  : tr("بنكك يكفي هذا الامتحان بالكامل.", "Your bank fully covers this exam.")}
              </div>
            </div>
          ) : null}

          <div>
            <div className="mb-2 font-semibold">{tr("عدد الأسئلة", "Number of questions")}</div>
            <div className="flex flex-wrap gap-2">
              {[10, 20, 30, 50].map((c) => (
                <button key={c} onClick={() => setCount(c)} className={`rounded-full border px-4 py-1.5 text-sm ${count === c ? "border-primary bg-primary text-primary-foreground" : "border-border"}`}>{c}</button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-2 font-semibold">{tr("نسبة الأسئلة المقالية", "Essay share")}</div>
            <div className="flex flex-wrap gap-2">
              {[0, 25, 50, 75].map((p) => (
                <button key={p} onClick={() => setEssayPct(p)} className={`rounded-full border px-4 py-1.5 text-sm ${essayPct === p ? "border-primary bg-primary text-primary-foreground" : "border-border"}`}>{p}%</button>
              ))}
            </div>
            <div className="mt-2 text-sm text-muted-foreground">{wantObj} {tr("سؤال موضوعي", "objective")} + {wantEssay} {tr("سؤال مقالي", "essay")}</div>
          </div>

          <div>
            <div className="mb-2 font-semibold">{tr("مدة الامتحان", "Exam length")}</div>
            <div className="flex flex-wrap gap-2">
              {[10, 20, 30, 45, 60, 90].map((m) => (
                <button key={m} disabled={pressure} onClick={() => setMins(m)} className={`rounded-full border px-4 py-1.5 text-sm disabled:opacity-40 ${mins === m ? "border-primary bg-primary text-primary-foreground" : "border-border"}`}>{m} {tr("دقيقة", "min")}</button>
              ))}
            </div>
            <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" checked={pressure} onChange={(e) => setPressure(e.target.checked)} className="h-4 w-4 accent-[var(--primary)]" />
              {tr("وضع ضغط الوقت (45 ثانية لكل سؤال)", "Time-pressure mode (45 seconds per question)")}
              <span className="text-muted-foreground">· {examMins} {tr("دقيقة", "min")}</span>
            </label>
          </div>

          <ErrorNote error={err} />
          <Btn onClick={() => void start()} disabled={!sel.length || !!busy}>
            {busy?.startsWith("gen") ? <><Sparkles className="h-4 w-4" /> {tr("جارٍ تجهيز الأسئلة", "Preparing questions")} {busy.slice(4)}</> : <><Timer className="h-4 w-4" /> {tr("ابدأ الامتحان", "Start exam")}</>}
          </Btn>
          {sel.length && bank.length < 3 ? (
            <p className="text-sm text-muted-foreground">{tr("لا يوجد بنك أسئلة لهذه الملفات بعد — سنولّدها الآن، أو ", "No question bank for these files yet — we will generate it now, or ")}<Link to="/quiz" className="font-semibold text-primary underline">{tr("ابنِه من هنا", "build it here")}</Link></p>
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
            <div className="mt-1 text-muted-foreground">
              {right} / {objIdx.length} {tr("في الموضوعي", "on objective")}
              {essayIdx.length ? ` · ${essayPoints.toFixed(1)} / ${essayIdx.length} ${tr("في المقالي", "on essay")}` : ""}
            </div>
            {busy === "grade" ? <div className="mt-3 text-sm text-primary">{tr("جارٍ تصحيح الأسئلة المقالية…", "Grading your essay answers…")}</div> : null}
            {weakPages.length ? (
              <div className="mt-4 rounded-2xl bg-secondary p-3 text-sm text-secondary-foreground">
                {tr("راجع هذه الصفحات: ", "Review these pages: ")}{weakPages.join(", ")}
              </div>
            ) : null}
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Btn onClick={() => { setPhase("setup"); setReport(null); }}>{tr("امتحان جديد", "New exam")}</Btn>
              <Btn variant="outline" onClick={() => void makeReport()} disabled={!!busy}><ClipboardList className="h-4 w-4" /> {busy === "report" ? t("working") : tr("تقرير مستواي", "My level report")}</Btn>
              <Btn variant="outline" onClick={printPaper}><Printer className="h-4 w-4" /> {tr("اطبع الامتحان", "Print the paper")}</Btn>
              <Link to="/progress"><Btn variant="outline">{t("progress")}</Btn></Link>
            </div>
          </div>
          <ErrorNote error={err} />
          {report ? <div className="rounded-3xl border border-border bg-card p-5"><Md text={report} /></div> : null}

          {qs.map((q, i) => {
            if (isEssay(q)) {
              const m = marks[i];
              return (
                <div key={i} className={`rounded-2xl border p-4 ${!m ? "border-border" : m.score >= 6 ? "border-success/40 bg-success/5" : "border-destructive/40 bg-destructive/5"}`}>
                  <div className="mb-2 font-semibold">{i + 1}. {q.question} <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] text-secondary-foreground">{tr("مقالي", "Essay")}</span></div>
                  <div className="whitespace-pre-wrap text-sm text-muted-foreground">{ans[i] || tr("لم تُجب", "no answer")}</div>
                  {m ? (
                    <div className="mt-3 rounded-xl bg-muted p-3 text-sm">
                      <b>{m.score}/10 — </b>
                      <span className="whitespace-pre-wrap">{m.feedback}</span>
                    </div>
                  ) : null}
                </div>
              );
            }
            const ok = gradeObj(q, ans[i] ?? "");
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

  const answered = Object.values(ans).filter((v) => v.trim() !== "").length;
  return (
    <div>
      <div className="sticky top-16 z-20 mb-4 space-y-2 rounded-2xl border border-border bg-background/95 p-3 backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className={`flex items-center gap-2 font-display text-2xl font-bold ${left < 60 ? "text-destructive" : ""}`}>
            <AlarmClock className="h-5 w-5" /> {mmss}
          </div>
          <div className="text-sm text-muted-foreground">{answered} / {qs.length} {tr("مُجاب", "answered")}</div>
          <Btn onClick={() => void submit()}>{tr("سلّم الامتحان", "Submit exam")}</Btn>
        </div>
        <div className="flex flex-wrap gap-1">
          {qs.map((q, i) => (
            <a
              key={i}
              href={`#q${i}`}
              className={`grid h-7 w-7 place-items-center rounded-lg border text-xs ${(ans[i] ?? "").trim() ? "border-primary bg-primary text-primary-foreground" : "border-border"} ${isEssay(q) ? "rounded-full" : ""}`}
            >
              {i + 1}
            </a>
          ))}
        </div>
      </div>

      {essayIdx.length ? (
        <p className="mb-4 text-sm text-muted-foreground">{tr(`ورقتك: ${objIdx.length} سؤال موضوعي ثم ${essayIdx.length} سؤال مقالي (الدوائر في الشريط أعلاه).`, `Your paper: ${objIdx.length} objective then ${essayIdx.length} essay questions (the circles above).`)}</p>
      ) : null}

      <div className="space-y-4">
        {qs.map((q, i) => (
          <div key={i} id={`q${i}`} className="scroll-mt-40 rounded-3xl border border-border bg-card p-5">
            <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="rounded-full bg-secondary px-2 py-0.5 text-secondary-foreground">
                {q.type === "mcq" ? tr("اختيار من متعدد", "Multiple choice") : q.type === "fill" ? tr("ملء الفراغ", "Fill in the blank") : tr("مقالي", "Essay")}
              </span>
              {q.docTitle && sel.length > 1 ? <span>{q.docTitle}</span> : null}
            </div>
            <div className="mb-3 font-semibold">{i + 1}. {q.question}</div>
            {q.type === "mcq" ? (
              <div className="grid gap-2">
                {q.options.map((o, j) => (
                  <button key={j} onClick={() => setAns((p) => ({ ...p, [i]: String(j) }))} className={`rounded-xl border px-4 py-2.5 text-start ${ans[i] === String(j) ? "border-primary bg-secondary" : "border-border hover:bg-muted"}`}>{o}</button>
                ))}
              </div>
            ) : q.type === "fill" ? (
              <input value={ans[i] ?? ""} onChange={(e) => setAns((p) => ({ ...p, [i]: e.target.value }))} className="w-full rounded-xl border border-input bg-background px-3 py-2.5" />
            ) : (
              <div className="space-y-2">
                <textarea
                  rows={7}
                  value={ans[i] ?? ""}
                  onChange={(e) => setAns((p) => ({ ...p, [i]: e.target.value }))}
                  placeholder={tr("اكتب إجابتك المقالية، أو استخدم المايك لإملائها…", "Write your essay answer, or dictate it with the mic…")}
                  className="w-full rounded-xl border border-input bg-background px-3 py-2.5"
                />
                <div className="flex items-center gap-2">
                  <MicButton onText={(txt) => setAns((p) => ({ ...p, [i]: txt }))} />
                  <span className="text-xs text-muted-foreground">{(ans[i] ?? "").trim().split(/\s+/).filter(Boolean).length} {tr("كلمة", "words")}</span>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="mt-6"><Btn className="w-full" onClick={() => void submit()}>{tr("سلّم الامتحان", "Submit exam")}</Btn></div>
    </div>
  );
}
