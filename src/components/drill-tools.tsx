import { useState } from "react";
import { Brain, Check, PenLine, Printer, Scale, Sparkles, X } from "lucide-react";
import { Btn, DocPicker, ErrorNote, Md, MicButton, SpeakButton, printHtml } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { docContext, KEYS, logActivity, readLocal, uid, useDocs, writeLocal, type Card } from "@/lib/store";
import { geminiJSON, langHint } from "@/lib/gemini";
import { newCard } from "@/lib/srs";

type Cmp = { a: string; b: string; rows: { aspect: string; a: string; b: string }[]; similarities: string[]; trap: string; decisive: string; pages?: number[] };

export function Compare() {
  const { lang, tr, t } = useI18n();
  const [docs] = useDocs();
  const [docId, setDocId] = useState("");
  const doc = docs.find((d) => d.id === docId);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [sugg, setSugg] = useState<{ a: string; b: string }[]>([]);
  const [res, setRes] = useState<Cmp | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const suggest = async () => {
    if (!doc) return;
    setBusy(true); setErr(null);
    try {
      const r = await geminiJSON<{ pairs: { a: string; b: string }[] }>({
        contents: `From the document, list 8 pairs of look-alike concepts/terms/laws that students most often confuse in exams. Return JSON {"pairs":[{"a":string,"b":string}]}. ${langHint(lang)}\n\n${docContext(doc, 200000)}`,
      });
      setSugg(r.pairs ?? []);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const run = async (x = a, y = b) => {
    if (!x.trim() || !y.trim()) return;
    setA(x); setB(y);
    setBusy(true); setErr(null); setSaved(false);
    try {
      const r = await geminiJSON<Cmp>({
        contents: `Build an exam-focused comparison between "${x}" and "${y}"${doc ? " based ONLY on the document (cite pages from [Page N])" : ""}. Rows cover: definition, function/role, conditions, laws/formulas, examples, and other key distinguishing aspects (5-8 rows, concise cells). Also "similarities" (2-4), "trap" (most common confusion students make and how to avoid it), "decisive" (one sentence/example that settles the difference instantly), "pages". Return JSON {"a","b","rows":[{"aspect","a","b"}],"similarities":[],"trap","decisive","pages":[]}. ${langHint(lang)}${doc ? `\n\n${docContext(doc, 200000)}` : ""}`,
      });
      setRes({ ...r, rows: r.rows ?? [], similarities: r.similarities ?? [] }); logActivity("answered");
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const save = () => {
    if (!res) return;
    const cards = readLocal<Card[]>(KEYS.cards, []);
    const back = res.rows.map((r) => `${r.aspect}: ${res.a} = ${r.a} | ${res.b} = ${r.b}`).join("\n") + `\n⚠️ ${res.trap}\n✅ ${res.decisive}`;
    writeLocal(KEYS.cards, [...cards, newCard({ id: uid(), docId: doc?.id ?? "", front: tr(`ما الفرق بين ${res.a} و ${res.b}؟`, `Difference between ${res.a} and ${res.b}?`), back, page: res.pages?.[0] })]);
    setSaved(true);
  };
  const print = () => {
    if (!res) return;
    const md = `## ${res.a} vs ${res.b}\n\n| | ${res.a} | ${res.b} |\n|---|---|---|\n${res.rows.map((r) => `| ${r.aspect} | ${r.a} | ${r.b} |`).join("\n")}\n\n**${tr("أوجه الشبه", "Similarities")}:** ${res.similarities.join("، ")}\n\n**⚠️ ${tr("الفخ الشائع", "Common trap")}:** ${res.trap}\n\n**✅ ${tr("المثال الحاسم", "Decisive example")}:** ${res.decisive}`;
    printHtml(`${res.a} vs ${res.b}`, md, lang === "ar" ? "rtl" : "ltr");
  };
  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-3xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-56 flex-1"><DocPicker value={docId} onChange={setDocId} /></div>
          <Btn variant="outline" disabled={!doc || busy} onClick={suggest}><Sparkles className="h-4 w-4" /> {tr("اقترح مقارنات من منهجي", "Suggest from my syllabus")}</Btn>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input value={a} onChange={(e) => setA(e.target.value)} placeholder={tr("المفهوم الأول", "First concept")} className="min-w-40 flex-1 rounded-xl border border-border bg-background px-3 py-2" />
          <span className="font-bold text-muted-foreground">vs</span>
          <input value={b} onChange={(e) => setB(e.target.value)} placeholder={tr("المفهوم الثاني", "Second concept")} className="min-w-40 flex-1 rounded-xl border border-border bg-background px-3 py-2" />
          <Btn disabled={!a.trim() || !b.trim() || busy} onClick={() => run()}><Scale className="h-4 w-4" /> {busy ? t("working") : tr("قارن", "Compare")}</Btn>
        </div>
        {sugg.length ? (
          <div className="flex flex-wrap gap-2">
            {sugg.map((p, i) => <button key={i} onClick={() => run(p.a, p.b)} className="rounded-full border border-border bg-background px-3 py-1 text-sm hover:bg-muted">{p.a} ⇄ {p.b}</button>)}
          </div>
        ) : null}
      </div>
      <ErrorNote error={err} />
      {res ? (
        <div className="space-y-4 rounded-3xl border border-border bg-card p-5">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead><tr className="bg-muted"><th className="p-2 text-start"></th><th className="p-2 text-start font-display">{res.a}</th><th className="p-2 text-start font-display">{res.b}</th></tr></thead>
              <tbody>{res.rows.map((r, i) => <tr key={i} className="border-t border-border align-top"><td className="p-2 font-semibold">{r.aspect}</td><td className="p-2">{r.a}</td><td className="p-2">{r.b}</td></tr>)}</tbody>
            </table>
          </div>
          {res.similarities.length ? <div><span className="font-semibold">{tr("أوجه الشبه:", "Similarities:")}</span> {res.similarities.join(" • ")}</div> : null}
          <div className="rounded-2xl border border-accent bg-accent/15 p-4"><div className="mb-1 font-semibold">⚠️ {tr("فخ الخلط الشائع", "Common confusion trap")}</div>{res.trap}</div>
          <div className="rounded-2xl bg-secondary p-4 text-secondary-foreground"><div className="mb-1 font-semibold">✅ {tr("المثال الحاسم", "Decisive example")}</div>{res.decisive}</div>
          {res.pages?.length ? <div className="text-sm text-muted-foreground">{tr("الصفحات:", "Pages:")} {res.pages.join(", ")}</div> : null}
          <div className="flex flex-wrap gap-2">
            <Btn variant="outline" disabled={saved} onClick={save}>{saved ? <><Check className="h-4 w-4" /> {tr("حُفظت كبطاقة", "Saved as card")}</> : tr("احفظها كبطاقة", "Save as flashcard")}</Btn>
            <Btn variant="outline" onClick={print}><Printer className="h-4 w-4" /> {tr("اطبع", "Print")}</Btn>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function Reverse() {
  const { lang, tr, t } = useI18n();
  const [docs] = useDocs();
  const [docId, setDocId] = useState("");
  const doc = docs.find((d) => d.id === docId);
  const [item, setItem] = useState<{ answer: string; page?: number } | null>(null);
  const [q, setQ] = useState("");
  const [fb, setFb] = useState<{ level: string; score: number; feedback: string; better: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [seen, setSeen] = useState<string[]>([]);
  const next = async () => {
    if (!doc) return;
    setBusy(true); setErr(null); setFb(null); setQ("");
    try {
      const r = await geminiJSON<{ answer: string; page?: number }>({
        contents: `Pick ONE meaningful result, conclusion, phenomenon, or model answer from the document (2-4 sentences). The student must write the exam question that produces it. Avoid: ${seen.join(" | ") || "none"}. Return JSON {"answer":string,"page":number}. ${langHint(lang)}\n\n${docContext(doc, 200000)}`,
      });
      setItem(r); setSeen((p) => [...p, r.answer.slice(0, 60)]);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const grade = async () => {
    if (!doc || !item) return;
    setBusy(true); setErr(null);
    try {
      const r = await geminiJSON<{ level: string; score: number; feedback: string; better: string }>({
        contents: `A student was shown an ANSWER and wrote the exam QUESTION that should produce it. Evaluate like a university professor: does the question uniquely lead to this answer, is it precise, and what thinking level does it test? "level" = one of: ${lang === "ar" ? "سطحي / متوسط / تفكير عليا" : "shallow / medium / higher-order"}. "score" 0-10. "feedback" markdown (strengths, ambiguity, what's missing). "better" = a professor-style rewrite. Return JSON {"level","score","feedback","better"}. ${langHint(lang)}\n\nANSWER: ${item.answer}\nSTUDENT QUESTION: ${q}\n\nDOCUMENT:\n${docContext(doc, 120000)}`,
      });
      setFb(r); logActivity("answered"); if (r.score >= 6) logActivity("correct");
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-3xl border border-border bg-card p-5">
        <div className="min-w-56 flex-1"><DocPicker value={docId} onChange={(v) => { setDocId(v); setItem(null); setSeen([]); }} /></div>
        <Btn disabled={!doc || busy} onClick={next}><Brain className="h-4 w-4" /> {busy && !item ? t("working") : item ? tr("إجابة جديدة", "New answer") : tr("ابدأ", "Start")}</Btn>
      </div>
      <ErrorNote error={err} />
      {item ? (
        <div className="rounded-3xl border border-border bg-card p-5">
          <div className="mb-1 text-sm text-muted-foreground">{tr("هذه هي الإجابة — اكتب السؤال الامتحاني الذي ينتج عنها", "This is the answer — write the exam question that produces it")}{item.page ? ` (${tr("ص", "p.")} ${item.page})` : ""}</div>
          <div className="mb-4 rounded-2xl bg-muted p-4 font-semibold"><Md text={item.answer} /></div>
          <div className="flex gap-2">
            <textarea value={q} onChange={(e) => setQ(e.target.value)} rows={3} className="flex-1 rounded-xl border border-border bg-background p-3" placeholder={tr("صُغ سؤالك هنا…", "Write your question…")} />
            <MicButton onText={setQ} disabled={busy} />
          </div>
          <Btn className="mt-3" disabled={!q.trim() || busy} onClick={grade}>{busy ? t("working") : tr("قيّم سؤالي", "Grade my question")}</Btn>
          {fb ? (
            <div className="mt-4 space-y-3 rounded-2xl bg-muted p-4">
              <div className="flex items-center gap-3"><span className="font-display text-2xl font-bold">{fb.score}/10</span><span className="rounded-full bg-secondary px-3 py-1 text-sm text-secondary-foreground">{fb.level}</span></div>
              <Md text={fb.feedback} />
              <div className="rounded-xl border border-primary p-3"><div className="mb-1 font-semibold">🎓 {tr("صياغة الأستاذ", "Professor's version")}</div>{fb.better}</div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

type StyleFb = { score: number; present: string[]; missing: { term: string; why: string }[]; strengths: string; golden: string };

export function Stylist({ initialQ = "", initialA = "", docId: fixedDoc }: { initialQ?: string; initialA?: string; docId?: string }) {
  const { lang, tr, t } = useI18n();
  const [docs] = useDocs();
  const [docId, setDocId] = useState(fixedDoc ?? "");
  const doc = docs.find((d) => d.id === docId);
  const [q, setQ] = useState(initialQ);
  const [a, setA] = useState(initialA);
  const [fb, setFb] = useState<StyleFb | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const check = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await geminiJSON<StyleFb>({
        contents: `You are a strict exam marker using a model answer key. Build the model answer for the QUESTION${doc ? " from the document" : ""}, extract the keywords/terms a marker looks for, then compare with the STUDENT ANSWER. Return JSON {"score":0-10,"present":[keywords the student used],"missing":[{"term","why":"why the marker expects it"}],"strengths":"markdown","golden":"a concise, direct, top-mark rewrite of the student's answer (markdown)"}. ${langHint(lang)}\n\nQUESTION: ${q}\nSTUDENT ANSWER: ${a}${doc ? `\n\nDOCUMENT:\n${docContext(doc, 150000)}` : ""}`,
      });
      setFb({ ...r, present: r.present ?? [], missing: r.missing ?? [] }); logActivity("answered"); if (r.score >= 6) logActivity("correct");
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-3xl border border-border bg-card p-5">
        <DocPicker value={docId} onChange={setDocId} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("السؤال المقالي", "Essay question")} className="w-full rounded-xl border border-border bg-background px-3 py-2" />
        <div className="flex gap-2">
          <textarea value={a} onChange={(e) => setA(e.target.value)} rows={6} className="flex-1 rounded-xl border border-border bg-background p-3" placeholder={tr("اكتب إجابتك أو أملِها بالمايك…", "Write or dictate your answer…")} />
          <MicButton onText={setA} disabled={busy} />
        </div>
        <Btn disabled={!q.trim() || !a.trim() || busy} onClick={check}><PenLine className="h-4 w-4" /> {busy ? t("working") : tr("افحص إجابتي", "Check my answer")}</Btn>
      </div>
      <ErrorNote error={err} />
      {fb ? (
        <div className="space-y-4 rounded-3xl border border-border bg-card p-5">
          <div className="font-display text-3xl font-bold">{fb.score}/10</div>
          <div>
            <div className="mb-2 font-semibold">🟢 {tr("كلمات مفتاحية ذكرتها", "Keywords you hit")}</div>
            <div className="flex flex-wrap gap-2">{fb.present.map((k, i) => <span key={i} className="rounded-full bg-secondary px-3 py-1 text-sm text-secondary-foreground"><Check className="inline h-3 w-3" /> {k}</span>)}</div>
          </div>
          <div>
            <div className="mb-2 font-semibold">🔴 {tr("كلمات مفتاحية ناقصة", "Missing keywords")}</div>
            <ul className="space-y-2">{fb.missing.map((m, i) => <li key={i} className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm"><X className="inline h-3 w-3" /> <b>{m.term}</b> — {m.why}</li>)}</ul>
          </div>
          <Md text={fb.strengths} />
          <div className="rounded-2xl border border-primary p-4">
            <div className="mb-2 flex items-center justify-between font-semibold">📝 {tr("الصياغة الذهبية", "Golden answer")} <SpeakButton text={fb.golden} /></div>
            <Md text={fb.golden} />
          </div>
        </div>
      ) : null}
    </div>
  );
}

type EssayQ = { id: string; question: string; answer: string; keywords: string[]; marks?: string; kind?: string; page?: number; source: "file" | "generated" };

export function EssayBank() {
  const { lang, tr, t } = useI18n();
  const [docs] = useDocs();
  const [docId, setDocId] = useState("");
  const doc = docs.find((d) => d.id === docId);
  const [store, setStore] = useState<Record<string, EssayQ[]>>(() => readLocal("studley.essays", {}));
  const list = (docId && store[docId]) || [];
  const [count, setCount] = useState(10);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [practice, setPractice] = useState<EssayQ | null>(null);
  const [busy, setBusy] = useState<"" | "extract" | "generate">("");
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const dir = lang === "ar" ? "rtl" : "ltr";

  const save = (next: EssayQ[]) => {
    const all = { ...readLocal<Record<string, EssayQ[]>>("studley.essays", {}), [docId]: next };
    writeLocal("studley.essays", all); setStore(all);
  };
  const shape = `Return JSON {"questions":[{"question":string,"answer":"complete model answer in markdown, organised as clear bullet points with **bold** key terms","keywords":[the terms a marker looks for],"marks":"short mark distribution e.g. definition 2, conditions 2, example 1","kind":"explain|justify|compare|process|effect|define","page":number from [Page N]}]}`;
  const run = async (mode: "extract" | "generate") => {
    if (!doc) return;
    setBusy(mode); setErr(null); setMsg("");
    try {
      const contents = mode === "extract"
        ? `Scan the document and EXTRACT ONLY the essay/open-ended questions that ALREADY EXIST in it (review questions, end-of-chapter questions, exercises, past exam questions, "explain/justify/compare/discuss" prompts). Copy each question text as written. Ignore MCQ, true/false and fill-in-the-blank. Write a complete model answer for each based on the document. If none exist return {"questions":[]}. ${shape}. ${langHint(lang)}\n\n${docContext(doc, 300000)}`
        : `Write exactly ${count} NEW university-style ESSAY exam questions (no MCQ/fill) covering the document: mix justify (علّل), explain mechanisms/processes, compare, what-happens-if/effects, define-with-conditions. Avoid repeating these: ${list.map((q) => q.question).join(" | ").slice(0, 4000)}. ${shape}. ${langHint(lang)}\n\n${docContext(doc, 300000)}`;
      const r = await geminiJSON<{ questions: Omit<EssayQ, "id" | "source">[] }>({ contents });
      const fresh = (r.questions ?? []).filter((q) => q?.question).map((q) => ({ ...q, keywords: q.keywords ?? [], id: uid(), source: mode === "extract" ? "file" as const : "generated" as const }));
      save([...list, ...fresh]);
      setMsg(fresh.length ? tr(`تمت إضافة ${fresh.length} سؤالاً مقالياً.`, `Added ${fresh.length} essay questions.`) : tr("لم أجد أسئلة مقالية مكتوبة داخل الملف — جرّب «ولّد أسئلة جديدة».", "No essay questions found in the file — try “Generate new”."));
      logActivity("answered", 0);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  };
  const print = (withAnswers: boolean) => {
    const body = list.map((q, i) => {
      const head = `<div class="q"><b>${i + 1}. ${q.question.replace(/</g, "&lt;")}</b>${q.page ? ` <span class="muted">(${tr("ص", "p.")} ${q.page})</span>` : ""}</div>`;
      if (!withAnswers) return `${head}\n<div class="lines"></div>`;
      return `${head}\n${q.answer}\n\n| ${tr("الكلمات المفتاحية", "Keywords")} | ${tr("توزيع الدرجات", "Marks")} |\n|---|---|\n| ${q.keywords.join("، ")} | ${q.marks ?? "-"} |\n`;
    }).join("\n\n");
    printHtml(`${withAnswers ? tr("ملزمة المقالي بالإجابات النموذجية", "Essay study sheet") : tr("ورقة امتحان مقالي", "Essay exam paper")} — ${doc?.title ?? ""}`, body, dir);
  };

  if (practice) return (
    <div className="space-y-3">
      <Btn variant="outline" onClick={() => setPractice(null)}>{tr("← رجوع للبنك", "← Back to bank")}</Btn>
      <Stylist key={practice.id} initialQ={practice.question} docId={docId} />
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-3xl border border-border bg-card p-5">
        <DocPicker value={docId} onChange={setDocId} />
        <div className="flex flex-wrap items-center gap-2">
          <Btn disabled={!doc || !!busy} onClick={() => run("extract")}><Sparkles className="h-4 w-4" /> {busy === "extract" ? t("working") : tr("استخرج الأسئلة المقالية من الملف", "Extract essay questions from file")}</Btn>
          <span className="mx-1 text-sm text-muted-foreground">{tr("أو", "or")}</span>
          {[5, 10, 15, 20].map((n) => (
            <button key={n} onClick={() => setCount(n)} className={`rounded-full border px-3 py-1 text-sm ${count === n ? "border-primary bg-primary text-primary-foreground" : "border-border"}`}>{n}</button>
          ))}
          <Btn variant="outline" disabled={!doc || !!busy} onClick={() => run("generate")}><PenLine className="h-4 w-4" /> {busy === "generate" ? t("working") : tr("ولّد أسئلة جديدة", "Generate new")}</Btn>
        </div>
        {msg ? <div className="text-sm text-primary">{msg}</div> : null}
      </div>
      <ErrorNote error={err} />
      {list.length ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{list.length} {tr("سؤال مقالي", "essay questions")}</span>
            <Btn variant="outline" onClick={() => print(true)}><Printer className="h-4 w-4" /> {tr("اطبع الملزمة بالإجابات", "Print with answers")}</Btn>
            <Btn variant="outline" onClick={() => print(false)}><Printer className="h-4 w-4" /> {tr("اطبع ورقة امتحان", "Print exam paper")}</Btn>
            <Btn variant="outline" onClick={() => { if (confirm(tr("مسح بنك المقالي لهذا الملف؟", "Clear this file's essay bank?"))) save([]); }}><X className="h-4 w-4" /> {tr("مسح", "Clear")}</Btn>
          </div>
          {list.map((q, i) => (
            <div key={q.id} className="space-y-3 rounded-2xl border border-border bg-card p-4">
              <div className="flex flex-wrap items-start gap-2">
                <div className="flex-1 font-semibold">{i + 1}. {q.question}</div>
                <span className={`rounded-full px-2 py-0.5 text-xs ${q.source === "file" ? "bg-accent text-accent-foreground" : "bg-secondary text-secondary-foreground"}`}>{q.source === "file" ? tr("من الملف", "From file") : tr("مولّد", "Generated")}</span>
                {q.page ? <span className="text-xs text-muted-foreground">{tr("ص", "p.")} {q.page}</span> : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <Btn variant="outline" onClick={() => setOpen((o) => ({ ...o, [q.id]: !o[q.id] }))}>{open[q.id] ? tr("أخفِ الإجابة", "Hide answer") : tr("أظهر الإجابة النموذجية", "Show model answer")}</Btn>
                <Btn variant="outline" onClick={() => setPractice(q)}><Brain className="h-4 w-4" /> {tr("سمّع بالمايك أو الكتابة", "Recite & check")}</Btn>
              </div>
              {open[q.id] ? (
                <div className="space-y-2 rounded-xl border border-primary/40 p-3">
                  <div className="flex justify-end"><SpeakButton text={q.answer} /></div>
                  <Md text={q.answer} />
                  {q.keywords.length ? <div className="flex flex-wrap gap-2">{q.keywords.map((k, j) => <span key={j} className="rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground"><Check className="inline h-3 w-3" /> {k}</span>)}</div> : null}
                  {q.marks ? <div className="text-xs text-muted-foreground">{tr("توزيع الدرجات:", "Marks:")} {q.marks}</div> : null}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
