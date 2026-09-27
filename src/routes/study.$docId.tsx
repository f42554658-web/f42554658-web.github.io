import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, BookOpen, Check, ChevronLeft, ChevronRight, FilePenLine, Headphones, Layers3, Lightbulb, ListChecks, MessageCircle, Pause, Play, Plus, RotateCcw, Send, SkipBack, SkipForward, Sparkles, Volume2, X } from "lucide-react";
import { Btn, ErrorNote, printHtml } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { docChunks, docContext, KEYS, uid, useDocs, useLocal, type Card, type ChatMsg, type Doc, type QuizResult } from "@/lib/store";
import { gemini, geminiJSON, langHint } from "@/lib/gemini";
import { newCard, review } from "@/lib/srs";
import { meta } from "@/lib/meta";

type Tab = "notes" | "quiz" | "flashcards" | "podcast" | "tutor" | "written" | "fill" | "content";
type Question = { type: "mcq" | "fill" | "essay"; question: string; options?: string[]; answer?: string | number; explanation?: string; hint?: string; rubric?: string; page?: number };
type Line = { speaker: "Hope" | "Corey"; text: string };
const tabs = ["notes", "quiz", "flashcards", "podcast", "tutor", "written", "fill", "content"] as const;
const icons = [BookOpen, ListChecks, Layers3, Headphones, MessageCircle, FilePenLine, Lightbulb, BookOpen];

export const Route = createFileRoute("/study/$docId")({
  validateSearch: (s: Record<string, unknown>): { tab?: Tab } => tabs.includes(s["tab"] as Tab) ? {tab: s["tab"] as Tab} : {},
  head: ({ params }) => meta(`مجموعة مذاكرة — Studley AI`, `ملاحظات واختبارات وبطاقات وبودكاست ومدرس شخصي للمجموعة ${params.docId}.`),
  component: Study,
});

function Study() {
  const { docId } = Route.useParams();
  const { tab = "notes" } = Route.useSearch();
  const { tr, lang } = useI18n();
  const [docs, setDocs] = useDocs();
  const doc = docs.find(d => d.id === docId);
  const [cards, setCards] = useLocal<Card[]>(KEYS.cards, []);
  const [questions, setQuestions] = useLocal<Question[]>(`studley.study.questions.${docId}`, []);
  const [podcast, setPodcast] = useLocal<Line[]>(`studley.study.podcast.${docId}`, []);
  const [msgs, setMsgs] = useLocal<ChatMsg[]>(KEYS.chat(docId), []);
  const [, setResults] = useLocal<QuizResult[]>(KEYS.quizResults, []);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState("");
  const [feedback, setFeedback] = useState<{correct:boolean;text:string}|null>(null);
  const [hint, setHint] = useState(false);
  const [correctCount, setCorrectCount] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState("");
  const [playing, setPlaying] = useState(false);
  const [lineIndex, setLineIndex] = useState(0);
  const [speed, setSpeed] = useState(1);
  const lineRef = useRef(0);
  const sessionRef = useRef(0);
  const [now, setNow] = useState(() => Date.now());
  const deck = cards.filter(c => c.docId === docId);
  const due = deck.filter(c => c.due <= now).sort((a,b) => a.due - b.due);
  const currentCard = due[0];
  const counts = [deck.filter(c => c.reps === 0).length, deck.filter(c => c.reps > 0 && c.interval < 6).length, deck.filter(c => c.interval >= 6 && c.interval < 21).length, deck.filter(c => c.interval >= 21).length];
  const filtered = questions.filter(q => tab === "quiz" ? q.type === "mcq" : tab === "fill" ? q.type === "fill" : q.type === "essay");
  const q = filtered[index];

  useEffect(() => { setIndex(0); setAnswer(""); setFeedback(null); setHint(false); setCorrectCount(0); }, [tab, docId]);
  useEffect(() => () => { sessionRef.current++; window.speechSynthesis?.cancel(); }, [docId]);

  const run = async (name: string, fn: () => Promise<void>) => {
    setBusy(name); setError(null);
    try { await fn(); } catch(e) { setError((e as Error).message); } finally { setBusy(""); }
  };
  const makeSummary = () => doc && run("summary", async () => {
    const summary = await gemini({ contents: `Create detailed study notes with clear headings, short paragraphs, bold key terms, and source citations (p. N). Use markdown. ${langHint(lang)}\n\n${docContext(doc)}` });
    setDocs(p => p.map(d => d.id === docId ? {...d, summary} : d));
  });
  const makeQuestions = () => doc && run("questions", async () => {
    const all: Question[] = [];
    for (const chunk of docChunks(doc)) {
      const result = await geminiJSON<{questions: Question[]}>({ contents: `Extract EVERY possible study question from this part of the lesson — cover every sentence, fact, definition, number and concept; do not limit the count. Mix types: mostly mcq (four options; numeric 0-based answer index, explanation, page), plus fill (short answer, question containing ____ , explanation and hint that does NOT reveal answer) and some essay (rubric and page). Avoid repeating: ${all.map(x => x.question).join(" | ").slice(-1500)}. Return JSON {"questions":[{"type":"mcq|fill|essay","question":"...","options":["..."],"answer":0,"explanation":"...","hint":"...","rubric":"...","page":1}]}. ${langHint(lang)}\n\n${chunk}` });
      if (Array.isArray(result.questions)) { all.push(...result.questions); setQuestions([...all]); }
    }
    if (!all.length) throw new Error(tr("تعذر إنشاء الأسئلة. حاول مرة أخرى.", "Could not create questions. Try again."));
    const result = { questions: all };
    setQuestions(result.questions); setIndex(0); setFeedback(null); setAnswer(""); setCorrectCount(0);
  });
  const makeCards = () => doc && run("cards", async () => {
    const fronts = deck.map(c => c.front);
    let added = 0;
    for (const chunk of docChunks(doc)) {
      const result = await geminiJSON<{cards: {front:string;back:string;page?:number}[]}>({contents: `Create a flashcard for EVERY fact, definition, term, number and concept in this part of the lesson — cover every line; do not limit the count. Return JSON {"cards":[{"front":"...","back":"...","page":1}]}. Avoid duplicate fronts: ${fronts.join(" | ").slice(-2000)}. ${langHint(lang)}\n\n${chunk}`});
      if (!Array.isArray(result.cards)) continue;
      const fresh = result.cards.filter(c => c.front && !fronts.includes(c.front));
      fronts.push(...fresh.map(c => c.front)); added += fresh.length;
      setCards(p => [...p, ...fresh.map(c => newCard({id:uid(),docId,front:c.front,back:c.back,page:c.page}))]); setNow(Date.now());
    }
    if (!added) throw new Error(tr("تعذر إنشاء البطاقات.", "Could not create cards."));
  });
  const makePodcast = () => doc && run("podcast", async () => {
    const result = await geminiJSON<{lines:Line[]}>({contents: `Write a lively but accurate educational podcast dialogue between Hope and Corey about this lesson. 12-18 alternating turns, explaining key concepts and examples from the source only. Each turn should be 1-3 sentences. Return JSON {"lines":[{"speaker":"Hope","text":"..."},{"speaker":"Corey","text":"..."}]}. ${langHint(lang)}\n\n${docContext(doc,180000)}`});
    if (!Array.isArray(result.lines)) throw new Error(tr("تعذر إنشاء الحوار.", "Could not create dialogue."));
    setPodcast(result.lines); setLineIndex(0);
  });
  const announceAudio = (active:boolean) => window.dispatchEvent(new CustomEvent("studley-audio",{detail:{active,title:doc?.title ?? ""}}));
  const stop = () => { sessionRef.current++; if (window.speechSynthesis?.speaking || window.speechSynthesis?.pending) window.speechSynthesis.cancel(); setPlaying(false); announceAudio(false); };
  const speak = (at: number, session: number) => {
    const line = podcast[at];
    if (!line || session !== sessionRef.current) { setPlaying(false); announceAudio(false); return; }
    lineRef.current = at; setLineIndex(at); setPlaying(true); announceAudio(true);
    const synth = window.speechSynthesis;
    if (!synth) { setError(tr("متصفحك لا يدعم القراءة الصوتية.", "Your browser does not support speech.")); return; }
    const u = new SpeechSynthesisUtterance(line.text.replace(/[#*_`>]/g, ""));
    u.lang = /[\u0600-\u06FF]/.test(line.text) ? "ar-SA" : "en-US";
    u.rate = speed;
    const voices = synth.getVoices().filter(v => v.lang.toLowerCase().startsWith(u.lang.slice(0,2)));
    const voice = voices[line.speaker === "Hope" ? 0 : Math.min(1, voices.length - 1)];
    if (voice) u.voice = voice;
    u.onend = () => { if (session === sessionRef.current) speak(at + 1, session); };
    u.onerror = (e) => { if (session === sessionRef.current && e.error !== "interrupted" && e.error !== "canceled") {setPlaying(false); announceAudio(false); setError(tr("تعذر تشغيل الصوت. تأكد من تثبيت صوت عربي/إنجليزي في إعدادات الجهاز (تحويل النص إلى كلام) ورفع مستوى الصوت.", "Could not play audio. Make sure a text-to-speech voice is installed on your device and volume is up."));} };
    synth.resume();
    synth.speak(u);
  };
  const start = (at = lineIndex) => { stop(); if (!podcast.length) return; const session = sessionRef.current; speak(Math.max(0,Math.min(at,podcast.length-1)),session); };
  const track = (good: boolean) => {
    if (!q) return;
    const back = q.type === "mcq" ? (q.options?.[Number(q.answer)] ?? "") : String(q.answer ?? q.rubric ?? "");
    setCards(p => {
      const found = p.find(c => c.docId === docId && c.front === q.question);
      if (found) return p.map(c => c.id === found.id ? review(c, good ? 4 : 0) : c);
      return [...p, review(newCard({id:uid(),docId,front:q.question,back,page:q.page}), good ? 4 : 0)];
    });
  };
  const check = () => {
    if (!q || !answer.trim() || !doc) return;
    if (q.type === "essay") return void run("grading", async () => {
      const r = await geminiJSON<{score:number;feedback:string}>({contents:`Grade the answer 0-10 based on the document and rubric. Return JSON {"score":number,"feedback":string}. ${langHint(lang)}\nQUESTION: ${q.question}\nRUBRIC: ${q.rubric}\nANSWER: ${answer}\nDOCUMENT: ${docContext(doc,150000)}`});
      const good = r.score >= 6; setFeedback({correct:good,text:`${r.score}/10 — ${r.feedback}`}); track(good); if(good) setCorrectCount(p => p+1);
    });
    const normalize = (s:string) => s.toLowerCase().replace(/[\s.,،؛:!?"'«»]/g, "").replace(/[أإآ]/g,"ا").replace(/ة/g,"ه");
    const good = q.type === "mcq" ? Number(answer) === Number(q.answer) : normalize(answer) === normalize(String(q.answer ?? ""));
    setFeedback({correct:good,text: `${q.type === "fill" ? `${tr("الإجابة", "Answer")}: ${q.answer}. ` : ""}${q.explanation ?? ""}`}); track(good); if(good) setCorrectCount(p => p+1);
  };
  const next = () => { if (index < filtered.length-1) { setIndex(index+1); setAnswer(""); setFeedback(null); setHint(false); } else if (filtered.length && index === filtered.length-1) { setResults(p => [...p,{id:uid(),docId,docTitle:doc?.title ?? "",date:Date.now(),right:correctCount,total:filtered.length}]); setIndex(index+1); } };
  const send = () => doc && chatInput.trim() && run("chat", async () => {
    const conversation: ChatMsg[] = [...msgs,{role:"user",text:chatInput.trim()}]; setMsgs(conversation); setChatInput("");
    const reply = await gemini({system:`You are Studley, a patient personal tutor. Answer ONLY from this lesson and cite (p. N). If not in the source, say so. ${langHint(lang)}\n\n${docContext(doc)}`,contents:conversation.map(m => ({role:m.role,parts:[{text:m.text}]}))});
    setMsgs([...conversation,{role:"model",text:reply}]);
  });

  if (!doc) return <div className="py-20 text-center"><p className="mb-5">{tr("لم يُعثر على هذا الدرس.", "This study set was not found.")}</p><Link to="/"><Btn>{tr("العودة للمكتبة", "Back to study sets")}</Btn></Link></div>;
  const label = (t:Tab) => ({notes:tr("ملاحظات", "Notes"),quiz:tr("اختبار", "Quiz"),flashcards:tr("بطاقات", "Flashcards"),podcast:tr("بودكاست", "Podcast"),tutor:tr("المدرس الشخصي", "Personal Tutor"),written:tr("اختبار كتابي", "Written Test"),fill:tr("أكمل الفراغ", "Fill in the Blank"),content:tr("المحتوى", "Content")})[t];
  return <div className="min-h-[75vh] pb-16">
    <div className="mb-4 flex min-w-0 items-center gap-3"><Link to="/" aria-label={tr("العودة", "Back")} className="grid h-9 w-9 shrink-0 place-items-center rounded-md hover:bg-muted"><ArrowLeft className="h-5 w-5 rtl:rotate-180" /></Link><h1 className="min-w-0 flex-1 truncate font-display text-xl font-bold md:text-2xl">{doc.title}</h1><Btn variant="ghost" title={tr("افتح المحادثة", "Open chat")} onClick={() => setChatOpen(true)} className="!p-2"><MessageCircle className="h-5 w-5" /></Btn></div>
    <nav aria-label={tr("أدوات الدرس", "Study tools")} className="mb-5 flex gap-1 overflow-x-auto border-b border-border pb-2 scrollbar-hide">{tabs.map((t,i) => {const Icon = icons[i] ?? BookOpen; return <Link key={t} to="/study/$docId" params={{docId}} search={{tab:t}} className={`flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-sm ${tab === t ? "bg-muted font-semibold text-foreground" : "text-muted-foreground hover:bg-muted"}`}><Icon className="h-4 w-4" />{label(t)}</Link>;})}</nav>
    {!["notes","content","podcast","tutor"].includes(tab) && <div className="mb-8 flex flex-wrap justify-center gap-2 text-[11px]">{[tr("غير مألوف", "Unfamiliar"),tr("قيد التعلم", "Learning"),tr("مألوف", "Familiar"),tr("متقن", "Mastered")].map((s,i) => <span key={i} className={`rounded-full px-2.5 py-1 ${["bg-destructive/10 text-destructive","bg-accent text-accent-foreground","bg-info/10 text-info","bg-success/10 text-success"][i]}`}>{counts[i]} {s}</span>)}</div>}
    <ErrorNote error={error} />
    {(tab === "notes" || tab === "content") && <section className="mx-auto max-w-3xl pt-4"><div className="mb-6 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold">{tab === "notes" ? tr("ملاحظات الدرس", "Lesson notes") : tr("المحتوى الأصلي", "Original content")}</h2><p className="mt-1 text-sm text-muted-foreground">{doc.pages.length} {tr("صفحة / قسم", "pages / sections")}</p></div><div className="flex gap-2">{tab === "notes" && <Btn variant="outline" onClick={makeSummary} disabled={!!busy}><Sparkles className="h-4 w-4" />{busy === "summary" ? tr("جارٍ التلخيص...", "Summarizing...") : doc.summary ? tr("تجديد الملخص", "Regenerate") : tr("إنشاء ملخص", "Generate notes")}</Btn>}{doc.summary && <Btn variant="ghost" onClick={() => printHtml(doc.title,doc.summary ?? "", lang === "ar" ? "rtl":"ltr")}>{tr("طباعة / PDF", "Print / PDF")}</Btn>}</div></div>{tab === "notes" && doc.summary ? <div className="study-prose">{doc.summary.split("\n").map((line,i) => line.trim().startsWith("#") ? <h3 key={i}>{line.replace(/^#+\s*/,"")}</h3> : line.trim().startsWith("-") || line.trim().startsWith("*") ? <p key={i} className="ps-4">• {line.replace(/^[-*]\s*/,"")}</p> : <p key={i}>{line.split(/(\*\*[^*]+\*\*)/g).map((part,j) => part.startsWith("**") ? <strong key={j} className="text-info">{part.slice(2,-2)}</strong> : part)}</p>)}</div> : tab === "notes" ? <div className="py-16 text-center text-muted-foreground"><BookOpen className="mx-auto mb-3 h-9 w-9" />{tr("أنشئ ملاحظات مرتبة من هذا الدرس، أو اقرأ المحتوى الأصلي.", "Generate organized notes from this lesson, or read the original content.")}</div> : <div className="study-prose">{doc.pages.map((page,i) => <section key={i} className="mb-8"><h3>{tr("صفحة", "Page")} {i+1}</h3><p className="whitespace-pre-wrap">{page}</p></section>)}</div>}</section>}
    {(tab === "quiz" || tab === "written" || tab === "fill") && <section className="mx-auto flex min-h-[62vh] max-w-3xl flex-col"><div className="flex-1">{!filtered.length ? <div className="py-20 text-center"><ListChecks className="mx-auto mb-3 h-10 w-10 text-primary" /><h2 className="text-xl font-bold">{label(tab)}</h2><p className="mt-2 text-muted-foreground">{tr("أنشئ أسئلة خاصة بمحتوى هذا الدرس.", "Create questions grounded in this lesson.")}</p><Btn className="mt-5" disabled={!!busy} onClick={makeQuestions}><Sparkles className="h-4 w-4" />{busy === "questions" ? tr("جارٍ التوليد...", "Generating...") : tr("إنشاء الأسئلة", "Generate questions")}</Btn></div> : index >= filtered.length ? <div className="py-20 text-center"><Check className="mx-auto mb-4 h-10 w-10 text-success" /><h2 className="text-2xl font-bold">{tr("اكتمل الاختبار", "Practice complete")}</h2><p className="my-4">{correctCount} / {filtered.length}</p><Btn onClick={() => {setIndex(0);setCorrectCount(0);setFeedback(null);setAnswer("");}}><RotateCcw className="h-4 w-4" />{tr("أعد المحاولة", "Try again")}</Btn></div> : q && <div className="pt-12 md:pt-20"><p className="mb-7 text-center text-lg font-medium leading-relaxed">{q.question}</p>{q.page && <p className="mb-6 text-center text-xs text-muted-foreground">{tr("صفحة", "Page")} {q.page}</p>}{q.type === "mcq" ? <div className="grid gap-3 sm:grid-cols-2">{q.options?.map((o,i) => <Btn key={i} variant="outline" disabled={!!feedback} onClick={() => setAnswer(String(i))} className={`!min-h-16 !justify-start !text-start !font-normal ${answer === String(i) ? "!border-primary !bg-secondary" : ""}`}><span className="grid h-7 w-7 shrink-0 place-items-center rounded bg-accent text-accent-foreground">{i+1}</span>{o}</Btn>)}</div> : q.type === "fill" ? <div className="mx-auto max-w-lg rounded-lg border border-border bg-card p-6 shadow-sm"><input value={answer} disabled={!!feedback} onChange={e => setAnswer(e.target.value)} placeholder={tr("اكتب إجابتك", "Type your answer")} className="w-full border-b border-input bg-transparent py-3 text-center outline-none focus:border-primary" /><Btn variant="ghost" className="mt-4 w-full text-primary" onClick={() => setHint(true)} disabled={hint}><Sparkles className="h-4 w-4" />{tr("تحتاج إلى تلميح؟", "Need a hint?")}</Btn>{hint && <p className="mt-3 text-center text-sm text-muted-foreground">{q.hint || tr("راجع الفقرة المتعلقة بالسؤال في محتوى الدرس.", "Review the relevant passage in the lesson.")}</p>}</div> : <textarea rows={7} value={answer} disabled={!!feedback} onChange={e => setAnswer(e.target.value)} placeholder={tr("اكتب إجابتك هنا...", "Write your answer here...")} className="w-full resize-y rounded-lg border border-input bg-card p-4 outline-none focus:border-primary" />}{feedback && <div className={`mt-5 rounded-md p-4 text-sm ${feedback.correct ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive"}`}><strong>{feedback.correct ? tr("إجابة صحيحة", "Correct") : tr("راجع إجابتك", "Review your answer")}</strong><p className="mt-1 whitespace-pre-wrap text-foreground">{feedback.text}</p></div>}</div>}</div>{filtered.length > 0 && index < filtered.length && <div className="mt-8 border-t border-border pt-4"><Btn className="w-full" disabled={!answer.trim() || !!busy} onClick={feedback ? next : check}>{busy === "grading" ? tr("جارٍ التصحيح...", "Grading...") : feedback ? index === filtered.length - 1 ? tr("عرض النتيجة", "See result") : tr("السؤال التالي", "Next question") : tr("إرسال الإجابة", "Submit answer")}</Btn><div className="mt-3 flex items-center justify-between"><Btn variant="ghost" disabled={index === 0} onClick={() => {setIndex(index-1);setFeedback(null);setAnswer("");}}><ChevronRight className="h-5 w-5 rtl:rotate-180" /></Btn><span className="text-sm text-muted-foreground">{index+1} / {filtered.length}</span><Btn variant="ghost" disabled={!feedback} onClick={next}><ChevronLeft className="h-5 w-5 rtl:rotate-180" /></Btn></div></div>}</section>}
    {tab === "flashcards" && <section className="mx-auto max-w-2xl pt-8"><div className="mb-6 flex items-center justify-between"><h2 className="text-xl font-bold">{tr("البطاقات التعليمية", "Flashcards")}</h2><Btn variant="outline" onClick={makeCards} disabled={!!busy}><Plus className="h-4 w-4" />{busy === "cards" ? tr("جارٍ التوليد...", "Generating...") : tr("إضافة بطاقات", "Add cards")}</Btn></div>{currentCard ? <><Btn variant="outline" className="!flex min-h-64 w-full !flex-col !whitespace-normal !px-8 !py-10 text-center" onClick={() => setFlipped(!flipped)}><span className="mb-5 text-xs uppercase text-muted-foreground">{flipped ? tr("الإجابة", "Answer") : tr("السؤال", "Question")}{currentCard.page ? ` · ${tr("صفحة", "Page")} ${currentCard.page}` : ""}</span><span className="text-xl leading-relaxed">{flipped ? currentCard.back : currentCard.front}</span>{!flipped && <span className="mt-5 text-sm font-normal text-muted-foreground">{tr("اضغط لإظهار الإجابة", "Tap to reveal answer")}</span>}</Btn>{flipped && <div className="mt-4 grid grid-cols-4 gap-2">{([0,3,4,5] as const).map((g,i) => <Btn key={g} variant={i === 3 ? "primary":"outline"} className="!px-1" onClick={() => {setCards(p => p.map(c => c.id === currentCard.id ? review(c,g):c));setFlipped(false);setNow(Date.now());}}>{[tr("مجدداً", "Again"),tr("صعب", "Hard"),tr("جيد", "Good"),tr("سهل", "Easy")][i]}</Btn>)}</div>}</> : <div className="py-20 text-center text-muted-foreground">{deck.length ? tr("رائع! لا توجد بطاقات مستحقة الآن.", "Great work! No cards are due right now.") : tr("أنشئ بطاقات من هذا الدرس لتبدأ المراجعة.", "Generate cards from this lesson to start reviewing.")}</div>}</section>}
    {tab === "podcast" && <section className="mx-auto max-w-3xl"><div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold">{tr("بودكاست الدرس", "Lesson podcast")}</h2><p className="text-sm text-muted-foreground">Hope & Corey</p></div><Btn variant="outline" disabled={!!busy} onClick={() => {stop(); makePodcast();}}><Sparkles className="h-4 w-4" />{busy === "podcast" ? tr("جارٍ التوليد...", "Generating...") : podcast.length ? tr("تجديد الحوار", "Regenerate dialogue") : tr("إنشاء الحوار", "Generate dialogue")}</Btn></div>{podcast.length ? <><div className="max-h-[55vh] space-y-5 overflow-y-auto pb-6">{podcast.map((line,i) => <div key={i} className={`flex items-end gap-2 ${line.speaker === "Corey" ? "flex-row-reverse" : ""}`}><span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full font-bold ${line.speaker === "Hope" ? "bg-accent text-accent-foreground" : "bg-secondary text-secondary-foreground"}`}>{line.speaker[0]}</span><div className="max-w-[85%]"><p className="mb-1 text-xs text-muted-foreground">{line.speaker}</p><div className={`rounded-lg px-4 py-3 text-sm leading-relaxed ${line.speaker === "Hope" ? "bg-muted" : "bg-secondary"} ${playing && i === lineIndex ? "ring-2 ring-primary" : ""}`}>{line.text}</div></div></div>)}</div><div className="sticky bottom-20 z-10 border-t border-border bg-background/95 py-4 backdrop-blur lg:bottom-4"><input aria-label={tr("تقدم التشغيل", "Playback position")} type="range" min="0" max={podcast.length-1} value={lineIndex} onChange={e => {const n=Number(e.target.value); if(playing) start(n); else setLineIndex(n);}} className="w-full accent-primary" /><div className="mt-3 flex items-center justify-between"><select aria-label={tr("سرعة التشغيل", "Playback speed")} value={speed} onChange={e => {setSpeed(Number(e.target.value)); if(playing) start(lineRef.current);}} className="rounded-md bg-muted px-2 py-1 text-sm">{[0.75,1,1.25,1.5,2].map(n => <option key={n} value={n}>{n}×</option>)}</select><div className="flex items-center gap-4"><Btn variant="ghost" title={tr("السابق", "Previous")} onClick={() => playing ? start(lineIndex-1) : setLineIndex(Math.max(0,lineIndex-1))}><SkipBack className="h-5 w-5" /></Btn><Btn title={playing ? tr("إيقاف", "Pause") : tr("تشغيل", "Play")} onClick={() => playing ? stop() : start()} className="!rounded-full !p-3">{playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}</Btn><Btn variant="ghost" title={tr("التالي", "Next")} onClick={() => playing ? start(lineIndex+1) : setLineIndex(Math.min(podcast.length-1,lineIndex+1))}><SkipForward className="h-5 w-5" /></Btn></div><span className="text-xs text-muted-foreground">{lineIndex+1} / {podcast.length}</span></div></div></> : <div className="py-24 text-center text-muted-foreground"><Headphones className="mx-auto mb-3 h-10 w-10" />{tr("حوّل هذا الدرس إلى حوار بين Hope و Corey.", "Turn this lesson into a conversation between Hope and Corey.")}</div>}</section>}
    {tab === "tutor" && <div className="py-20 text-center"><MessageCircle className="mx-auto mb-4 h-10 w-10 text-primary" /><h2 className="text-xl font-bold">{tr("مدرسك الشخصي", "Your personal tutor")}</h2><p className="my-4 text-muted-foreground">{tr("اسأل عن محتوى الدرس واحصل على إجابة مع مصدرها.", "Ask about the lesson and get answers with source references.")}</p><Btn onClick={() => setChatOpen(true)}>{tr("افتح المحادثة", "Open chat")}</Btn></div>}
    <Btn title={tr("اسأل المدرس", "Ask the tutor")} aria-label={tr("اسأل المدرس", "Ask the tutor")} onClick={() => setChatOpen(true)} className="fixed bottom-24 end-5 z-20 !rounded-full !p-3 shadow-lg lg:bottom-6"><MessageCircle className="h-5 w-5" /></Btn>
    {chatOpen && <div className="fixed inset-0 z-50 bg-foreground/30" onClick={() => setChatOpen(false)}><section role="dialog" aria-label={tr("محادثة الدرس", "Lesson chat")} onClick={e => e.stopPropagation()} className="absolute inset-x-0 bottom-0 mx-auto flex h-[75vh] max-w-2xl flex-col rounded-t-lg bg-card shadow-2xl md:bottom-6 md:h-[70vh] md:rounded-lg"><header className="flex items-start justify-between border-b border-border p-4"><div><h2 className="font-bold">{tr("المدرس الشخصي", "Personal Tutor")}</h2><p className="truncate text-xs text-muted-foreground">{doc.title}</p></div><Btn variant="ghost" aria-label={tr("إغلاق", "Close")} className="!p-1" onClick={() => setChatOpen(false)}><X className="h-5 w-5" /></Btn></header><div className="flex-1 space-y-4 overflow-y-auto p-4">{!msgs.length && <p className="grid h-full place-items-center text-center text-sm text-muted-foreground">{tr("اسأل أي سؤال عن هذا الدرس.", "This chat has the context of your study set.")}</p>}{msgs.map((m,i) => <div key={i} className={m.role === "user" ? "flex justify-end" : ""}><p className={`max-w-[85%] whitespace-pre-wrap rounded-lg px-4 py-3 text-sm leading-relaxed ${m.role === "user" ? "bg-secondary" : "bg-muted"}`}>{m.text}</p></div>)}{busy === "chat" && <p className="animate-pulse text-sm text-muted-foreground">{tr("جارٍ الرد...", "Thinking...")}</p>}</div><ErrorNote error={error} /><form onSubmit={e => {e.preventDefault();send();}} className="flex gap-2 border-t border-border p-4"><input autoFocus value={chatInput} onChange={e => setChatInput(e.target.value)} placeholder={tr("اسأل عن هذا الدرس...", "Ask anything about this set...")} className="min-w-0 flex-1 rounded-md border border-input bg-background px-3 py-2 outline-none focus:border-primary" /><Btn type="submit" title={tr("إرسال", "Send")} disabled={!chatInput.trim() || !!busy} className="!p-2.5"><Send className="h-5 w-5" /></Btn></form></section></div>}
  </div>;
}