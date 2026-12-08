import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Sparkles, X, Send } from "lucide-react";
import { bankKey, docContext, handRoute, KEYS, readLocal, uid, useDocs, writeLocal, type Card, type Doc } from "@/lib/store";
import { geminiJSON, langHint } from "@/lib/gemini";
import { newCard } from "@/lib/srs";
import { runJob } from "@/lib/jobs";
import { useI18n } from "@/lib/i18n";

/**
 * The in-app assistant: one button on every page, sees the app's own state, and does the work
 * instead of describing it. The intent is decided here, in code, so "اعملي امتحان" can never
 * turn into "open the exam page": the artifact is built first, and only then does he get moved
 * to it. If the work fails, it says why and stays where he is.
 */
type Turn = { role: "user" | "assistant"; text: string };
type Intent = "exam" | "cards" | "summary" | "lecture" | "plan" | "open" | "none";

type Q = { type: "mcq" | "fill" | "essay"; question: string; options?: string[]; answer: string | number; explanation?: string; rubric?: string; page?: number };

const detect = (q: string): Intent => {
  const t = q.toLowerCase();
  if (/امتحان|امتحانات|كويز|اختبار|quiz|exam/.test(t)) return "exam";
  if (/فلاش|كارت|كروت|بطاق|flash/.test(t)) return "cards";
  if (/لخص|ملخص|تلخيص|summary/.test(t)) return "summary";
  if (/فرّغ|فرغ|تفريغ|محاضرة|تسجيل|transcri|lecture/.test(t)) return "lecture";
  if (/خطة|خطه|جدول|plan/.test(t)) return "plan";
  if (/افتح|روح|وديني|open|go to/.test(t)) return "open";
  return "none";
};

export function Assistant() {
  const { tr, lang } = useI18n();
  const nav = useNavigate();
  const [docs] = useDocs();
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const inventory = useMemo(() => {
    const cards = readLocal<Card[]>(KEYS.cards, []);
    const plan = readLocal<unknown[]>(KEYS.plan, []);
    const subjects = [...new Set(docs.map((d) => d.subject ?? "").filter(Boolean))];
    return {
      files: docs.map((d) => ({ id: d.id, title: d.title, subject: d.subject ?? "", pages: d.pages.length, hasSummary: Boolean(d.summary) })),
      cards: cards.length,
      planDays: plan.length,
      subjects,
    };
  }, [docs]);

  const say = (text: string) => setTurns((p) => [...p, { role: "assistant", text }]);

  /** Ask the model only for the parameters of an intent we already decided on. */
  const params = async (q: string, intent: Intent) => {
    const r = await geminiJSON<{ say: string; docId?: string; count?: number }>({
      contents: `The student asked: "${q}". The app will run this action: ${intent}.
His files: ${JSON.stringify(inventory.files)}
Subjects: ${JSON.stringify(inventory.subjects)}
Return JSON {"say":"one short line in Egyptian Arabic describing what will be done","docId":"<one id from the files list, or \\"all\\" for every file>","count":<number of items, 10 if unsure>}.
Rules: docId must be one of the ids above or the string "all". If he named a subject, pick the files of that subject by matching titles/subjects. Never invent an id. ${langHint(lang)}`,
    });
    const wanted = r.docId && r.docId !== "all" ? docs.find((d) => d.id === r.docId) : undefined;
    const chosen = wanted ? [wanted] : docs;
    return { say: r.say || "", chosen, count: Math.min(30, Math.max(5, r.count ?? 10)) };
  };

  const makeCards = async (q: string) => {
    const { say: line, chosen, count } = await params(q, "cards");
    if (!chosen.length) throw new Error(tr("مفيش ملفات في المكتبة لسه، ارفع ملف الأول.", "No files in the library yet — add one first."));
    const per = Math.max(4, Math.round(count / chosen.length));
    let made = 0;
    for (const d of chosen) {
      const r = await runJob({
        title: tr("كروت من ", "Cards from ") + d.title,
        to: "/flashcards",
        run: async (progress) => {
          progress(`${d.title} — ${tr("بجهّز الكروت", "building cards")}`);
          setStatus(tr(`بجهّز كروت من «${d.title}»…`, `Building cards from "${d.title}"…`));
          return geminiJSON<{ cards: { front: string; back: string; page?: number }[] }>({
            contents: `Write ${per} exam-focused flashcards from this material, one idea each, short question on the front, exact answer on the back, page from the [Page N] markers. Return JSON {"cards":[{"front","back","page"}]}. ${langHint(lang)}\n\n${docContext(d, 120000)}`,
          });
        },
      });
      const fresh = (r.cards ?? []).filter((c) => c && c.front && c.back);
      if (!fresh.length) throw new Error(tr(`مقدرتش أطلع كروت من «${d.title}».`, `Could not build cards from "${d.title}".`));
      const all = readLocal<Card[]>(KEYS.cards, []);
      writeLocal(KEYS.cards, [...all, ...fresh.map((c) => newCard({ id: uid(), docId: d.id, front: c.front, back: c.back, page: c.page }))]);
      made += fresh.length;
    }
    handRoute("/flashcards", chosen[0]!.id);
    say(`${line}\n\n${tr(`جهزت ${made} كارت. فتحتلك صفحة الفلاش كاردز.`, `Made ${made} cards. Opening flashcards.`)}`);
    nav({ to: "/flashcards" });
  };

  const makeExam = async (q: string) => {
    const { say: line, chosen, count } = await params(q, "exam");
    if (!chosen.length) throw new Error(tr("مفيش ملفات في المكتبة لسه، ارفع ملف الأول.", "No files in the library yet — add one first."));
    const perDoc = Math.max(10, Math.round(count / chosen.length));
    let made = 0;
    for (const d of chosen) {
      const r = await runJob({
        title: tr("امتحان من ", "Exam from ") + d.title,
        to: "/exam",
        run: async (progress) => {
          progress(`${d.title} — ${tr("بيكتب الأسئلة", "writing questions")}`);
          setStatus(tr(`بجهّز امتحان من «${d.title}»…`, `Building the exam from "${d.title}"…`));
          return geminiJSON<{ questions: Q[] }>({
            contents: `You are an expert exam writer. Read the material below line by line and write NEW exam questions: ${Math.round(perDoc * 0.7)} objective questions (about 70% "mcq" with 4 plausible options and answer as a 0-based index, 30% "fill" whose question contains "____" and a short answer) and ${Math.round(perDoc * 0.3)} "essay" questions with a detailed grading rubric. Deep, exam-style. Each question needs "explanation" (for objective) and "page" taken from the [Page N] markers. Return JSON {"questions":[{"type","question","options","answer","explanation","rubric","page"}]}. ${langHint(lang)}\n\n${docContext(d, 140000)}`,
          });
        },
      });
      const fresh = (r.questions ?? []).filter((x) => x && x.type && x.question);
      if (!fresh.length) throw new Error(tr(`مقدرتش أطلع أسئلة من «${d.title}».`, `Could not write questions from "${d.title}".`));
      writeLocal(bankKey(d.id), [...readLocal<Q[]>(bankKey(d.id), []), ...fresh]);
      made += fresh.length;
    }
    // The bank exists now; hand the first file to the exam page and only then move him there.
    handRoute("/exam", chosen[0]!.id);
    say(`${line}\n\n${tr(`جهزت ${made} سؤال. فتحتلك صفحة الامتحان عليهم.`, `Wrote ${made} questions. Opening the exam page with them.`)}`);
    nav({ to: "/exam" });
  };

  const makeSummary = async (q: string) => {
    const { say: line, chosen } = await params(q, "summary");
    if (!chosen.length) throw new Error(tr("مفيش ملفات في المكتبة لسه، ارفع ملف الأول.", "No files in the library yet — add one first."));
    const d = chosen[0]!;
    const r = await runJob({
      title: tr("ملخص ", "Summary of ") + d.title,
      to: "/tutor",
      run: async (progress) => {
        progress(tr("بيكتب الملخص", "writing the summary"));
        setStatus(tr(`بيكتب ملخص «${d.title}»…`, `Summarising "${d.title}"…`));
        return geminiJSON<{ summary: string }>({
          contents: `Summarise this material for exam revision in 5-8 lines, with page numbers where it matters. Return JSON {"summary":"..."}. ${langHint(lang)}\n\n${docContext(d, 140000)}`,
        });
      },
    });
    if (!r.summary) throw new Error(tr("مقدرتش ألخص الملف ده.", "Could not summarise that file."));
    const all = readLocal<Doc[]>(KEYS.docs, []);
    writeLocal(KEYS.docs, all.map((x) => (x.id === d.id ? { ...x, summary: r.summary } : x)));
    writeLocal("studley.multiDocs", [d.id]);
    say(`${line}\n\n${tr(`الملخص اتحفظ على «${d.title}». فتحتلك المدرّس عليه.`, `Summary saved on "${d.title}". Opening the tutor with it.`)}`);
    nav({ to: "/tutor" });
  };

  const run = async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    setBusy(true);
    setErr(null);
    setTurns((p) => [...p, { role: "user", text: q }]);
    setInput("");
    const intent = detect(q);
    try {
      setStatus(tr("بيفكر…", "Thinking…"));
      if (intent === "exam") await makeExam(q);
      else if (intent === "cards") await makeCards(q);
      else if (intent === "summary") await makeSummary(q);
      else if (intent === "lecture") say(tr("التفريغ لسه مش موصول بالمساعد. افتح صفحة المحاضرة الذكية وارفع التسجيل، وهوصله في المرحلة الجاية.", "Starting a transcription from here is not wired yet. Open the smart lecture page and upload the recording; I will connect it next."));
      else if (intent === "plan") say(tr("تعديل الخطة من هنا لسه مش موصول. افتح صفحة الخطة وأنا بوصله في المرحلة الجاية.", "Changing the plan from here is not wired yet. Open the plan page; I will connect it next."));
      else {
        // Pure navigation, or nothing we can do: the model only phrases the answer.
        const r = await geminiJSON<{ say: string; page?: string }>({
          contents: `The student said: "${q}". Available pages: / (home), /library, /tutor, /exam, /flashcards, /lecture, /plan, /progress, /drill, /mindmap, /quiz. His files: ${JSON.stringify(inventory.files)}.
If he is asking to open a page, return {"say":"short line in Egyptian Arabic","page":"<page>"}. Otherwise return {"say":"one short honest line saying you cannot do that from here and what he can do himself"} with no page. ${langHint(lang)}`,
        });
        if (r.page) {
          say(r.say || "");
          nav({ to: r.page as "/" });
        } else say(r.say || tr("مش قادر أعمل ده من هنا.", "I cannot do that from here."));
      }
    } catch (e) {
      const message = (e as Error).message;
      setErr(message);
      say(tr(`مش حصلت. ${message}`, `It did not work. ${message}`));
    } finally {
      setBusy(false);
      setStatus("");
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={tr("المساعد", "Assistant")}
        className="fixed bottom-20 end-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform hover:scale-105"
      >
        {open ? <X className="h-6 w-6" /> : <Sparkles className="h-6 w-6" />}
      </button>

      {open ? (
        <div className="fixed inset-x-3 bottom-36 z-40 max-h-[70vh] overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
          <div className="flex items-center gap-2 border-b border-border px-3 py-2">
            <Sparkles className="h-4 w-4 text-primary" />
            <span className="text-sm font-bold">{tr("مساعد ستادي", "Studley assistant")}</span>
            <span className="ms-auto text-[11px] text-muted-foreground">{tr("بيعمل الحاجة وينقلك عليها", "Does it, then takes you there")}</span>
          </div>
          <div className="max-h-[42vh] space-y-2 overflow-y-auto px-3 py-2 text-sm">
            {!turns.length ? (
              <p className="text-muted-foreground">
                {tr("قولي عايز إيه: «اعملي امتحان من محاضرة ٣»، «اعملي فلاش كاردز»، «لخص الملف ده».", 'Say what you want: "make an exam from lecture 3", "make flashcards", "summarise this file".')}
              </p>
            ) : null}
            {turns.map((t, i) => (
              <div key={i} className={t.role === "user" ? "text-end" : ""}>
                <div className={`inline-block max-w-[92%] whitespace-pre-wrap rounded-xl px-3 py-2 ${t.role === "user" ? "bg-primary text-primary-foreground" : "bg-muted"}`}>{t.text}</div>
              </div>
            ))}
            {status ? <p className="text-xs text-primary">{status}</p> : null}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(input);
            }}
            className="flex items-center gap-2 border-t border-border p-2"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={tr("اكتب طلبك…", "Ask for something…")}
              className="min-w-0 flex-1 rounded-xl border border-border bg-background px-3 py-2 text-sm"
            />
            <button type="submit" disabled={busy || !input.trim()} className="rounded-xl bg-primary px-3 py-2 text-primary-foreground disabled:opacity-50">
              <Send className="h-4 w-4 rtl:-scale-x-100" />
            </button>
          </form>
        </div>
      ) : null}
    </>
  );
}
