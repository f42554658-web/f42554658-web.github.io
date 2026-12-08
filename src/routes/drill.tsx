import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, BookX, Brain, Check, Mic, PenLine, Scale, Target, Trash2, X, Zap } from "lucide-react";
import { Btn, DocPicker, ErrorNote, Md, MicButton, PageTitle, SpeakButton } from "@/components/studley";
import { Compare, EssayBank, Reverse, Stylist } from "@/components/drill-tools";
import { Spotter } from "@/components/spotter";
import { useI18n } from "@/lib/i18n";
import { bankKey, docContext, logActivity, logAnswer, logMistake, MISTAKES_KEY, readLocal, saneBank, uid, useDocs, useLocal, type Mistake } from "@/lib/store";
import { geminiJSON, langHint } from "@/lib/gemini";
import { meta } from "@/lib/meta";

export const Route = createFileRoute("/drill")({
  head: () => meta("التدريب الذكي — Studley AI", "كشكول الأخطاء، تحدي الدقيقتين، فخاخ الامتحان، المقارنات، فكّر كواضع الامتحان، ودكتور الإجابات."),
  component: Drill,
});

type Tab = "spotter" | "essay" | "mistakes" | "blitz" | "traps" | "oral" | "compare" | "reverse" | "stylist";
type QItem = Mistake & { trap?: string };

const norm = (s: string) => s.toLowerCase().replace(/[\s.,،؛:!?"'«»]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه");
const isRight = (q: QItem, a: string) =>
  q.type === "mcq" ? Number(a) === q.answer : norm(a) === norm(String(q.answer)) || (norm(a).length > 2 && norm(String(q.answer)).includes(norm(a)));
const shuffle = <T,>(a: T[]) => [...a].sort(() => Math.random() - 0.5);

function Drill() {
  const { t, tr } = useI18n();
  const [tab, setTab] = useState<Tab>("mistakes");
  const tabs: { k: Tab; label: string; icon: typeof Zap }[] = [
    { k: "mistakes", label: tr("كشكول الأخطاء", "Mistake notebook"), icon: BookX },
    { k: "blitz", label: tr("تحدي الدقيقتين", "2-min Blitz"), icon: Zap },
    { k: "traps", label: tr("فخاخ الامتحان", "Exam traps"), icon: AlertTriangle },
    { k: "oral", label: tr("الامتحان الشفوي", "Oral exam"), icon: Mic },
    { k: "compare", label: tr("مولّد المقارنات", "Compare"), icon: Scale },
    { k: "reverse", label: tr("فكّر كواضع الامتحان", "Think like the examiner"), icon: Brain },
    { k: "stylist", label: tr("دكتور الإجابات", "Answer doctor"), icon: PenLine },
    { k: "essay", label: tr("بنك المقالي النموذجي", "Essay bank"), icon: BookX },
    { k: "spotter", label: tr("محاكي العملي", "Lab spotter"), icon: Target },
  ];
  return (
    <div>
      <PageTitle title={t("drill")} sub={tr("حوّل نقاط ضعفك إلى نقاط قوة.", "Turn weak spots into strengths.")} />
      <div className="mb-5 flex flex-wrap gap-2">
        {tabs.map((x) => (
          <button key={x.k} onClick={() => setTab(x.k)} className={`flex items-center gap-2 rounded-xl border px-4 py-2 text-sm ${tab === x.k ? "border-primary bg-secondary font-semibold text-secondary-foreground" : "border-border hover:bg-muted"}`}>
            <x.icon className="h-4 w-4" /> {x.label}
          </button>
        ))}
      </div>
      {tab === "mistakes" ? <Mistakes /> : tab === "blitz" ? <Blitz /> : tab === "traps" ? <Traps /> : tab === "oral" ? <Oral /> : tab === "compare" ? <Compare /> : tab === "reverse" ? <Reverse /> : tab === "essay" ? <EssayBank /> : tab === "spotter" ? <Spotter /> : <Stylist />}
    </div>
  );
}

/** One question card used by every drill mode. */
function Ask({ q, onDone }: { q: QItem; onDone: (ok: boolean, a: string) => void }) {
  const { tr } = useI18n();
  const [a, setA] = useState("");
  const [res, setRes] = useState<boolean | null>(null);
  useEffect(() => { setA(""); setRes(null); }, [q.id]);
  const check = (v: string) => {
    if (res !== null) return;
    const ok = isRight(q, v);
    setRes(ok);
    logAnswer({ docId: q.docId, topic: q.question, page: q.page, ok });
    logActivity("answered");
    if (ok) logActivity("correct");
    onDone(ok, v);
  };
  return (
    <div className="rounded-3xl border border-border bg-card p-5">
      <div className="mb-1 text-xs text-muted-foreground">{q.docTitle}{q.page ? ` · ${tr("صفحة", "p.")} ${q.page}` : ""}</div>
      <div className="mb-4 font-semibold"><Md text={q.question} /></div>
      {q.type === "mcq" ? (
        <div className="grid gap-2">
          {(q.options ?? []).map((o, i) => {
            const cls = res === null ? "hover:bg-muted" : i === q.answer ? "border-success bg-success/10" : String(i) === a ? "border-destructive bg-destructive/10" : "opacity-60";
            return <button key={i} onClick={() => { setA(String(i)); check(String(i)); }} className={`rounded-xl border border-border p-3 text-start text-sm ${cls}`}>{o}</button>;
          })}
        </div>
      ) : (
        <div className="flex gap-2">
          <input value={a} onChange={(e) => setA(e.target.value)} onKeyDown={(e) => e.key === "Enter" && check(a)} className="flex-1 rounded-xl border border-border bg-background px-3 py-2" placeholder={tr("إجابتك…", "Your answer…")} />
          <Btn onClick={() => check(a)} disabled={res !== null || !a.trim()}>{tr("تحقق", "Check")}</Btn>
        </div>
      )}
      {res !== null ? (
        <div className={`mt-4 rounded-xl p-3 text-sm ${res ? "bg-success/10" : "bg-destructive/10"}`}>
          <div className="mb-1 flex items-center gap-1 font-bold">{res ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />} {res ? tr("صح!", "Correct!") : `${tr("الإجابة:", "Answer:")} ${q.type === "mcq" ? q.options?.[q.answer as number] : q.answer}`}</div>
          {q.trap ? <div className="mb-1"><b>{tr("الفخ:", "The trap:")}</b> {q.trap}</div> : null}
          {q.explanation ? <Md text={q.explanation} /> : null}
        </div>
      ) : null}
    </div>
  );
}

function Mistakes() {
  const { tr } = useI18n();
  const [list, setList] = useLocal<Mistake[]>(MISTAKES_KEY, []);
  const [docs] = useDocs();
  const [pickSubject, setPickSubject] = useState("");
  const [run, setRun] = useState<Mistake[] | null>(null);
  const [i, setI] = useState(0);
  const [score, setScore] = useState(0);
  const onDone = (ok: boolean) => {
    const q = run?.[i];
    if (!q) return;
    if (ok) setScore((s) => s + 1);
    // Two correct answers in a row = mastered, removed from the notebook.
    setList((p) => p.flatMap((m) => (m.id !== q.id ? [m] : ok ? (m.streak + 1 >= 2 ? [] : [{ ...m, streak: m.streak + 1 }]) : [{ ...m, streak: 0, misses: m.misses + 1 }])));
  };
  // A mistake belongs to the subject of the file it came from. Older records were saved before
  // the subject was stored, so it is read back from the file itself rather than piled into "other".
  const subjectOf = (m: Mistake) =>
    m.subject ?? docs.find((d) => d.id === m.docId)?.subject ?? docs.find((d) => d.title === m.docTitle)?.subject ?? "";
  const NONE = tr("بدون مادة", "No subject");
  const groups = useMemo(() => {
    const map = new Map<string, Mistake[]>();
    for (const m of list) {
      const k = subjectOf(m) || NONE;
      const bucket = map.get(k);
      if (bucket) bucket.push(m);
      else map.set(k, [m]);
    }
    return [...map.entries()].sort((a, b) => b[1].length - a[1].length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, docs]);
  const shown = pickSubject ? groups.find(([k]) => k === pickSubject)?.[1] ?? [] : list;
  if (run) {
    const q = run[i];
    return (
      <div className="space-y-4">
        <div className="text-sm text-muted-foreground">{tr("سؤال", "Question")} {Math.min(i + 1, run.length)}/{run.length} · {tr("صح:", "Right:")} {score}</div>
        {q ? <Ask q={q} onDone={onDone} /> : <div className="rounded-3xl border border-border bg-card p-6 text-center font-display text-xl font-bold">{tr("انتهت الجولة!", "Round done!")} {score}/{run.length}</div>}
        <div className="flex gap-2">
          {q ? <Btn onClick={() => setI(i + 1)}>{tr("التالي", "Next")}</Btn> : null}
          <Btn variant="outline" onClick={() => setRun(null)}>{tr("رجوع للكشكول", "Back to notebook")}</Btn>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-3xl border border-border bg-card p-5">
        <div className="min-w-0 flex-1">
          <div className="font-display text-2xl font-bold">{list.length} {tr("خطأ محفوظ", "saved mistakes")}</div>
          <div className="text-sm text-muted-foreground">{tr("كل سؤال تخطئ فيه في الاختبارات أو المحاكي يُحفظ هنا، مقسوم على المواد. أجب صح مرتين متتاليتين ليختفي.", "Every question you miss in quizzes or the exam lands here, split by subject. Answer right twice in a row to clear it.")}</div>
        </div>
        <Btn disabled={!shown.length} onClick={() => { setRun(shuffle(shown).slice(0, 20)); setI(0); setScore(0); }}>
          {pickSubject ? tr("اختبرني في المادة دي", "Quiz me on this subject") : tr("اختبرني في أخطائي فقط", "Quiz me on my mistakes")}
        </Btn>
      </div>
      {groups.length ? (
        <div className="flex flex-wrap gap-1.5">
          <button
            onClick={() => setPickSubject("")}
            className={`flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${pickSubject === "" ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"}`}
          >
            <span className="min-w-0 break-words">{tr("كل المواد", "All subjects")}</span>
            <span className="shrink-0 opacity-80">{list.length}</span>
          </button>
          {groups.map(([name, items]) => (
            <button
              key={name}
              onClick={() => setPickSubject(name === pickSubject ? "" : name)}
              className={`flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${pickSubject === name ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"}`}
            >
              <span className="min-w-0 break-words" dir="auto">{name}</span>
              <span className="shrink-0 opacity-80">{items.length}</span>
            </button>
          ))}
        </div>
      ) : null}
      {!list.length ? (
        <div className="rounded-3xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">{tr("مفيش أخطاء محفوظة لحد دلوقتي.", "No saved mistakes yet.")}</div>
      ) : null}
      {shown.map((m) => (
        <div key={m.id} className="flex items-start gap-3 rounded-2xl border border-border bg-card p-4 text-sm">
          <div className="min-w-0 flex-1">
            <div className="font-semibold">{m.question}</div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span className="rounded-full border border-border px-2 py-0.5 font-bold" dir="auto">{subjectOf(m) || NONE}</span>
              <span dir="auto">{m.docTitle}</span>
              {m.page ? <span dir="ltr">· p.{m.page}</span> : null}
              <span>· {tr("أخطأت", "missed")} ×{m.misses}</span>
              <span>· {tr("الصحيح:", "Correct:")} {m.type === "mcq" ? m.options?.[m.answer as number] : m.answer}</span>
            </div>
          </div>
          <button onClick={() => setList((p) => p.filter((x) => x.id !== m.id))} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"><Trash2 className="h-4 w-4" /></button>
        </div>
      ))}
    </div>
  );
}

function Blitz() {
  const { tr } = useI18n();
  const [docs] = useDocs();
  const [qs, setQs] = useState<QItem[] | null>(null);
  const [i, setI] = useState(0);
  const [score, setScore] = useState(0);
  const [left, setLeft] = useState(120);
  const start = () => {
    const mistakes = readLocal<Mistake[]>(MISTAKES_KEY, []).sort((a, b) => b.misses - a.misses);
    const bank: QItem[] = docs.flatMap((d) =>
      saneBank<{ type: string; question: string; options?: string[]; answer: number | string; explanation?: string; page?: number }>(readLocal<unknown>(bankKey(d.id), []))
        .filter((q) => q.type === "mcq" || q.type === "fill")
        .map((q) => ({ ...q, type: q.type as "mcq" | "fill", id: uid(), docId: d.id, docTitle: d.title, streak: 0, misses: 0, date: 0 })),
    );
    setQs([...mistakes.slice(0, 5), ...shuffle(bank)].slice(0, 5));
    setI(0); setScore(0); setLeft(120);
  };
  const over = qs !== null && (left <= 0 || i >= qs.length);
  useEffect(() => {
    if (!qs || over) return;
    const id = setInterval(() => setLeft((s) => s - 1), 1000);
    return () => clearInterval(id);
  }, [qs, over]);
  if (!qs || !qs.length)
    return (
      <div className="rounded-3xl border border-border bg-card p-6">
        <p className="mb-4 text-sm text-muted-foreground">{tr("5 أسئلة في 120 ثانية من أصعب ما أخطأت فيه، ثم من بنوك أسئلتك.", "5 questions in 120 seconds — your hardest mistakes first, then your question banks.")}</p>
        {qs && !qs.length ? <p className="mb-3 text-sm text-destructive">{tr("ابنِ بنك أسئلة من صفحة الاختبارات أولاً.", "Build a question bank in Quizzes first.")}</p> : null}
        <Btn onClick={start}><Zap className="h-4 w-4" /> {tr("ابدأ التحدي", "Start blitz")}</Btn>
      </div>
    );
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between rounded-2xl bg-secondary p-3 text-secondary-foreground">
        <span className="font-display text-2xl font-bold tabular-nums">{Math.max(0, left)}s</span>
        <span className="text-sm">{tr("صح:", "Right:")} {score}/{qs.length}</span>
      </div>
      {over ? (
        <div className="rounded-3xl border border-border bg-card p-6 text-center">
          <div className="font-display text-3xl font-bold">{score}/{qs.length}</div>
          <Btn className="mt-4" onClick={start}>{tr("تحدي جديد", "New blitz")}</Btn>
        </div>
      ) : (
        <>
          <Ask q={qs[i]!} onDone={(ok, a) => { if (ok) setScore((s) => s + 1); else { const q = qs[i]!; logMistake(q, { id: q.docId, title: q.docTitle }, a); } setTimeout(() => setI((x) => x + 1), ok ? 600 : 1800); }} />
        </>
      )}
    </div>
  );
}

function Traps() {
  const { lang, tr, t } = useI18n();
  const [docs] = useDocs();
  const [docId, setDocId] = useState("");
  const doc = docs.find((d) => d.id === docId);
  const [qs, setQs] = useState<QItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const gen = async () => {
    if (!doc) return;
    setBusy(true); setErr(null);
    try {
      const r = await geminiJSON<{ questions: { question: string; options: string[]; answer: number; trap: string; explanation: string; page?: number }[] }>({
        contents: `You are a cunning exam setter. From the document, find the spots where students typically fall into traps: tricky qualifiers (always, never, except, only, mostly, not), look-alike terms, swapped causes/effects, near-miss numbers, and common misconceptions. Write 10 deliberately tricky multiple-choice questions (4 options, answer = 0-based index) with a very attractive distractor. For each give "trap" (one sentence: what the trap is and why examiners use it), "explanation", and "page" (from [Page N]). Return JSON {"questions":[...]}. ${langHint(lang)}\n\n${docContext(doc, 200000)}`,
      });
      const made = (Array.isArray(r.questions) ? r.questions : []).filter((q) => q && String(q.question ?? "").trim() && Array.isArray(q.options) && q.options.length >= 2);
      if (!made.length) throw new Error(tr("الموديل مرجّعش فخاخ من الملف ده. جرّب تاني.", "The model returned no traps for this file. Try again."));
      setQs(made.map((q) => ({ ...q, type: "mcq" as const, id: uid(), docId: doc.id, docTitle: doc.title, streak: 0, misses: 0, date: 0 })));
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-3xl border border-border bg-card p-5">
        <div className="min-w-56 flex-1"><DocPicker value={docId} onChange={setDocId} /></div>
        <Btn disabled={!doc || busy} onClick={gen}><AlertTriangle className="h-4 w-4" /> {busy ? t("working") : tr("اكشف الفخاخ", "Reveal traps")}</Btn>
      </div>
      <ErrorNote error={err} />
      {qs.map((q) => (
        <Ask key={q.id} q={q} onDone={(ok, a) => { if (!ok) logMistake(q, { id: q.docId, title: q.docTitle }, a); }} />
      ))}
    </div>
  );
}

function Oral() {
  const { lang, tr, t } = useI18n();
  const [docs] = useDocs();
  const [docId, setDocId] = useState("");
  const doc = docs.find((d) => d.id === docId);
  const [q, setQ] = useState<{ question: string; page?: number } | null>(null);
  const [a, setA] = useState("");
  const [fb, setFb] = useState<{ score: number; feedback: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [asked, setAsked] = useState<string[]>([]);
  const next = async () => {
    if (!doc) return;
    setBusy(true); setErr(null); setFb(null); setA("");
    try {
      const r = await geminiJSON<{ question: string; page?: number }>({
        contents: `You are a professor running an oral exam. Ask ONE short, clear spoken-style question that requires explanation (not yes/no), from the document. Avoid these already asked: ${asked.join(" | ") || "none"}. Return JSON {"question":string,"page":number}. ${langHint(lang)}\n\n${docContext(doc, 200000)}`,
      });
      if (!r || !String(r.question ?? "").trim()) throw new Error(tr("الموديل مرجّعش سؤال. جرّب تاني.", "The model returned no question. Try again."));
      setQ(r); setAsked((p) => [...p, r.question]);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const grade = async () => {
    if (!doc || !q) return;
    setBusy(true); setErr(null);
    try {
      const r = await geminiJSON<{ score: number; feedback: string }>({
        contents: `You are an oral examiner. The student answered out loud (speech-to-text, ignore transcription noise). Grade 0-10 for accuracy, completeness and clarity. Feedback in markdown: what was right, what was missing, how a top student would answer briefly. Return JSON {"score":number,"feedback":string}. ${langHint(lang)}\n\nQUESTION: ${q.question}\nANSWER: ${a}\n\nDOCUMENT:\n${docContext(doc, 150000)}`,
      });
      if (!r || !Number.isFinite(Number(r.score))) throw new Error(tr("التصحيح مرجعش درجة. جرّب تصحح تاني.", "The grading came back without a score. Try again."));
      setFb(r);
      logActivity("answered");
      if (Number(r.score) >= 6) logActivity("correct");
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-3xl border border-border bg-card p-5">
        <div className="min-w-56 flex-1"><DocPicker value={docId} onChange={(v) => { setDocId(v); setQ(null); setAsked([]); }} /></div>
        <Btn disabled={!doc || busy} onClick={next}><Mic className="h-4 w-4" /> {busy && !q ? t("working") : q ? tr("سؤال جديد", "Next question") : tr("ابدأ الامتحان الشفوي", "Start oral exam")}</Btn>
      </div>
      <ErrorNote error={err} />
      {q ? (
        <div className="rounded-3xl border border-border bg-card p-5">
          <div className="mb-3 flex items-start gap-3">
            <div className="flex-1 text-lg font-semibold">{q.question}</div>
            <SpeakButton text={q.question} />
          </div>
          <div className="flex gap-2">
            <textarea value={a} onChange={(e) => setA(e.target.value)} rows={4} className="flex-1 rounded-xl border border-border bg-background p-3" placeholder={tr("اضغط المايك وأجب بصوتك…", "Tap the mic and answer out loud…")} />
            <MicButton onText={setA} disabled={busy} />
          </div>
          <Btn className="mt-3" disabled={!a.trim() || busy} onClick={grade}>{busy ? t("working") : tr("قيّم إجابتي", "Grade my answer")}</Btn>
          {fb ? (
            <div className="mt-4 rounded-2xl bg-muted p-4">
              <div className="mb-2 font-display text-2xl font-bold">{fb.score}/10</div>
              <Md text={fb.feedback} />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
