import { useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Sparkles, X, Send } from "lucide-react";
import { bankKey, docContext, handRoute, KEYS, readLocal, uid, useDocs, writeLocal, type Card, type Doc } from "@/lib/store";
import { geminiJSON, langHint } from "@/lib/gemini";
import { newCard } from "@/lib/srs";
import { runJob } from "@/lib/jobs";
import { useI18n } from "@/lib/i18n";
import { logForPrompt, trimmed, turnsForPrompt, useAssistantThread, type Logged } from "@/lib/assistant-thread";
import { clarifyQuestion, isQuestionAboutWork, resolvedLine, resolveMessage, type Resolution } from "@/lib/resolve";
import { importYouTube, ytUrlIn } from "@/lib/youtube";
import { humanFail } from "@/lib/fail";
import { docLabel, docsForSection, groupDocs } from "@/lib/classify";
import { editPlan, type PlanDay } from "@/lib/plan-edit";

/**
 * The in-app assistant: one button on every page, sees the app's own state, and does the work
 * instead of describing it. The intent is decided here, in code, so "اعملي امتحان" can never
 * turn into "open the exam page": the artifact is built first, and only then does he get moved
 * to it. The whole conversation and a record of what it actually did are kept, so it can answer
 * "ليه ماعملتش الكروت" from that record and never claim work it did not do.
 */
type Intent = "exam" | "cards" | "summary" | "lecture" | "plan" | "open" | "none" | "continue";

type Q = { type: "mcq" | "fill" | "essay"; question: string; options?: string[]; answer: string | number; explanation?: string; rubric?: string; page?: number };

/** Intent names are internal; never show the raw English word to a student. */
const intentLabel = (i: string, tr: (ar: string, en: string) => string): string => {
  if (i === "exam") return tr("امتحان", "exam");
  if (i === "cards") return tr("كروت", "flashcards");
  if (i === "summary") return tr("ملخص", "summary");
  if (i === "lecture") return tr("تفريغ محاضرة", "lecture transcript");
  if (i === "plan") return tr("خطة", "plan");
  return i;
};

const detect = (q: string): Intent => {
  const t = q.toLowerCase();
  if (/كمّل|كمل|اللي بدأته|اللي بدأنا|continue|finish what/.test(t)) return "continue";
  if (/امتحان|امتحانات|كويز|اختبار|quiz|exam/.test(t)) return "exam";
  if (/فلاش|كارت|كروت|بطاق|flash/.test(t)) return "cards";
  if (/لخص|ملخص|تلخيص|summary/.test(t)) return "summary";
  if (/فرّغ|فرغ|تفريغ|محاضرة|تسجيل|transcri|lecture/.test(t)) return "lecture";
  if (/خطة|خطه|جدول|plan/.test(t)) return "plan";
  // "شيل يوم الجمعة" / "أجّل يومين" are plan changes even without the word خطة.
  if (/أجّل|اجل|أخّر|أخر|قدّم يوم|زوّد يوم|shift/.test(t)) return "plan";
  if (/شيل|امسح|احذف|الغى|ألغى/.test(t) && /السبت|الأحد|الاحد|الاتنين|الاثنين|الثلاثاء|الأربعاء|الخميس|الجمعة/.test(t)) return "plan";
  if (/افتح|روح|وديني|open|go to/.test(t)) return "open";
  return "none";
};

export function Assistant() {
  const { tr, lang } = useI18n();
  const nav = useNavigate();
  const [docs] = useDocs();
  const [thread, setThread] = useAssistantThread();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [err, setErr] = useState<string | null>(null);
  /** What the current message refers to, worked out from the saved thread before anything runs. */
  const refRef = useRef<Resolution>({ kind: "none" });

  const inventory = useMemo(() => {
    const cards = readLocal<Card[]>(KEYS.cards, []);
    const plan = readLocal<unknown[]>(KEYS.plan, []);
    const subjects = [...new Set(docs.map((d) => d.subject ?? "").filter(Boolean))];
    // The same split he sees in the pickers, so a subject's sections and lectures never read as one pile.
    const groups = groupDocs(docs, tr).map((g) => ({
      subject: g.subject,
      type: g.label,
      count: g.items.length,
      files: g.items.map((d) => d.title),
    }));
    return {
      files: docs.map((d) => ({ id: d.id, title: d.title, subject: d.subject ?? "", section: d.section?.label ?? "", pages: d.pages.length, hasSummary: Boolean(d.summary) })),
      groups,
      cards: cards.length,
      planDays: plan.length,
      subjects,
    };
  }, [docs, tr]);

  const say = (text: string) => setThread((p) => trimmed({ ...p, turns: [...p.turns, { role: "assistant", text, at: Date.now() }] }));
  const hear = (text: string) => setThread((p) => trimmed({ ...p, turns: [...p.turns, { role: "user", text, at: Date.now() }] }));
  const logAction = (entry: Omit<Logged, "at">) => setThread((p) => trimmed({ ...p, log: [...p.log, { ...entry, at: Date.now() }] }));

  /** The model only phrases and picks parameters; it is told exactly what it has already done. */
  const params = async (q: string, intent: Intent) => {
    const r = await geminiJSON<{ say: string; docId?: string; count?: number }>({
      contents: `You are the assistant inside the student's study app. This is one continuous conversation.
CONVERSATION SO FAR:
${turnsForPrompt(thread)}

WHAT YOU HAVE ACTUALLY DONE IN THIS CONVERSATION:
${logForPrompt(thread)}

${resolvedLine(refRef.current) ? `WHAT HE IS REFERRING TO (worked out from the saved conversation — use it, never mention it): ${resolvedLine(refRef.current)}\n` : ""}The student now said: "${q}". The app will run this action: ${intent}.
His files (subject and section are how he tells one sitting of a subject from another): ${JSON.stringify(inventory.files)}
The same files grouped the way he sees them, one group per subject and type (sections, lectures, not marked): ${JSON.stringify(inventory.groups)}
Subjects: ${JSON.stringify(inventory.subjects)}
Return JSON {"say":"one short line in Egyptian Arabic describing what will be done","docId":"<one id from the files list, or \\"all\\" for every file>","count":<number of items, 10 if unsure>}.
Rules: docId must be one of the ids above or the string "all". Resolve references like "الملف اللي فوق" from the conversation and from what you already did. Never claim something was done unless it is in the record above. Never invent an id. ${langHint(lang)}`,
    });
    const wanted = r.docId && r.docId !== "all" ? docs.find((d) => d.id === r.docId) : undefined;
    // A reference resolved from the thread outranks the model's own pick.
    const ref = refRef.current;
    const pinnedTitle = ref.kind === "artifact" || ref.kind === "file" ? ref.docTitle : "";
    const pinned = pinnedTitle ? docs.find((d) => d.title === pinnedTitle) : undefined;
    // "من سكشن 3" names one sitting of a subject; picking by it beats the model's guess.
    const bySection = docsForSection(q, docs);
    const chosen = pinned ? [pinned] : bySection.length ? bySection : wanted ? [wanted] : docs;
    return { say: r.say || "", chosen, count: Math.min(30, Math.max(5, r.count ?? 10)) };
  };

  const makeCards = async (q: string, only?: Doc) => {
    const p = only ? { say: "", chosen: [only], count: 10 } : await params(q, "cards");
    const { say: line, chosen, count } = p;
    if (!chosen.length) throw new Error(tr("مفيش ملفات في المكتبة لسه، ارفع ملف الأول.", "No files in the library yet — add one first."));
    const per = Math.max(4, Math.round(count / chosen.length));
    let made = 0;
    const failed: string[] = [];
    for (const d of chosen) {
      // One file failing must not throw away the files that already worked.
      try {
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
      if (!fresh.length) {
        logAction({ intent: "cards", docTitle: d.title, ok: false, error: "no cards returned" });
        failed.push(tr(`«${d.title}» مرجّعش كروت`, `"${d.title}" returned no cards`));
        continue;
      }
      const all = readLocal<Card[]>(KEYS.cards, []);
      writeLocal(KEYS.cards, [...all, ...fresh.map((c) => newCard({ id: uid(), docId: d.id, front: c.front, back: c.back, page: c.page }))]);
      logAction({ intent: "cards", docTitle: d.title, ok: true, count: fresh.length });
      made += fresh.length;
      } catch (e) {
        failed.push(tr(`«${d.title}» — ${(e as Error).message}`, `"${d.title}" — ${(e as Error).message}`));
      }
    }
    if (!made) throw new Error(tr(`مقدرتش أطلع كروت: ${failed.join(" · ")}`, `Could not build cards: ${failed.join(" · ")}`));
    handRoute("/flashcards", chosen[0]!.id);
    say(`${line}\n\n${tr(`جهزت ${made} كارت. فتحتلك صفحة الفلاش كاردز.`, `Made ${made} cards. Opening flashcards.`)}${failed.length ? `\n\n${tr(`وفضل: ${failed.join(" · ")}`, `Left undone: ${failed.join(" · ")}`)}` : ""}`);
    nav({ to: "/flashcards" });
  };

  const makeExam = async (q: string, only?: Doc) => {
    const p = only ? { say: "", chosen: [only], count: 20 } : await params(q, "exam");
    const { say: line, chosen, count } = p;
    if (!chosen.length) throw new Error(tr("مفيش ملفات في المكتبة لسه، ارفع ملف الأول.", "No files in the library yet — add one first."));
    const perDoc = Math.max(10, Math.round(count / chosen.length));
    let made = 0;
    const failed: string[] = [];
    for (const d of chosen) {
      // Same rule as the cards: keep the files that worked, name the ones that did not.
      try {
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
      if (!fresh.length) {
        logAction({ intent: "exam", docTitle: d.title, ok: false, error: "no questions returned" });
        failed.push(tr(`«${d.title}» مرجّعش أسئلة`, `"${d.title}" returned no questions`));
        continue;
      }
      writeLocal(bankKey(d.id), [...readLocal<Q[]>(bankKey(d.id), []), ...fresh]);
      logAction({ intent: "exam", docTitle: d.title, ok: true, count: fresh.length });
      made += fresh.length;
      } catch (e) {
        failed.push(tr(`«${d.title}» — ${(e as Error).message}`, `"${d.title}" — ${(e as Error).message}`));
      }
    }
    if (!made) throw new Error(tr(`مقدرتش أطلع أسئلة: ${failed.join(" · ")}`, `Could not write questions: ${failed.join(" · ")}`));
    handRoute("/exam", chosen[0]!.id);
    say(`${line}\n\n${tr(`جهزت ${made} سؤال. فتحتلك صفحة الامتحان عليهم.`, `Wrote ${made} questions. Opening the exam page with them.`)}${failed.length ? `\n\n${tr(`وفضل: ${failed.join(" · ")}`, `Left undone: ${failed.join(" · ")}`)}` : ""}`);
    nav({ to: "/exam" });
  };

  const makeSummary = async (q: string, only?: Doc) => {
    const p = only ? { say: "", chosen: [only] } : await params(q, "summary");
    const { say: line, chosen } = p;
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
    if (!r.summary) {
      logAction({ intent: "summary", docTitle: d.title, ok: false, error: "no summary returned" });
      throw new Error(tr("مقدرتش ألخص الملف ده.", "Could not summarise that file."));
    }
    const all = readLocal<Doc[]>(KEYS.docs, []);
    writeLocal(KEYS.docs, all.map((x) => (x.id === d.id ? { ...x, summary: r.summary } : x)));
    writeLocal("studley.multiDocs", [d.id]);
    logAction({ intent: "summary", docTitle: d.title, ok: true });
    say(`${line}\n\n${tr(`الملخص اتحفظ على «${d.title}». فتحتلك المدرّس عليه.`, `Summary saved on "${d.title}". Opening the tutor with it.`)}`);
    nav({ to: "/tutor" });
  };

  const run = async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    setBusy(true);
    setErr(null);
    hear(q);
    setInput("");
    let intent = detect(q);
    // Work out what he is pointing at from the saved thread, before any answer is produced.
    const ref = resolveMessage(q, thread.turns, thread.log);
    refRef.current = ref;
    const clarify = clarifyQuestion(ref);
    try {
      setStatus(tr("بيفكر…", "Thinking…"));
      if (clarify) {
        say(clarify);
        return;
      }
      // "ليه ماعملتش الامتحان" is a question about the record, not an order to build one now.
      if (ref.kind === "record" && intent !== "continue" && intent !== "open" && isQuestionAboutWork(q)) intent = "none";
      if (intent === "continue") {
        // "كمّل اللي بدأته": pick up the last thing that failed, or the last thing it did not finish.
        const last = [...thread.log].reverse().find((l) => !l.ok);
        const doc = last ? docs.find((d) => d.title === last.docTitle) : undefined;
        if (!last || !doc) {
          say(tr("مفيش حاجة ناقصة من شغلي في المحادثة دي. قولي تعمل إيه وأنا أعمله.", "Nothing of mine is unfinished in this conversation. Tell me what to make and I will."));
          return;
        }
        intent = last.intent;
        say(tr(`ماشي، هكمّل اللي وقف: ${intentLabel(last.intent, tr)} من «${doc.title}».`, `Continuing what stopped: ${intentLabel(last.intent, tr)} on "${doc.title}".`));
        if (last.intent === "exam") await makeExam(q, doc);
        else if (last.intent === "cards") await makeCards(q, doc);
        else if (last.intent === "summary") await makeSummary(q, doc);
        return;
      }
      if (intent === "exam") await makeExam(q);
      else if (intent === "cards") await makeCards(q);
      else if (intent === "summary") await makeSummary(q);
      else if (intent === "lecture") {
        const url = ytUrlIn(q);
        if (!url) {
          say(
            tr(
              "ابعتلي لينك يوتيوب للمحاضرة وأنا أفرّغها وأضيفها للمكتبة. ولو التسجيل على تليفونك، ارفعه من صفحة المحاضرة الذكية وأنا أكمّل التحليل عليه.",
              "Send me a YouTube link for the lecture and I will transcribe it into your library. If the recording is on your phone, upload it on the smart lecture page and I will work from it.",
            ),
          );
        } else {
          setStatus(tr("بيفرّغ الفيديو…", "Transcribing the video…"));
          const made = await runJob({
            title: tr("تفريغ محاضرة يوتيوب", "YouTube lecture"),
            to: "/library",
            run: async (progress) => {
              progress(tr("بيقرا الفيديو", "reading the video"));
              const d = await importYouTube(url, lang, progress);
              // Saved inside the job, so the lecture lands even if he moves on.
              writeLocal(KEYS.docs, [d, ...readLocal<Doc[]>(KEYS.docs, [])]);
              return d;
            },
          });
          logAction({ intent: "lecture", docTitle: made.title, ok: true, count: made.pages.length });
          say(
            tr(
              `فرّغت «${made.title}» وحفظتها في المكتبة (${made.pages.length} مقطع).`,
              `Transcribed "${made.title}" into your library (${made.pages.length} sections).`,
            ),
          );
          handRoute("/library", made.id);
          nav({ to: "/library" });
        }
      }
      else if (intent === "plan") {
        const current = readLocal<PlanDay[]>(KEYS.plan, []);
        const edit = editPlan(current, q);
        if (!current.length) {
          say(tr("لسه مفيش خطة محفوظة. افتح صفحة الخطة واعملها مرة واحدة، وبعدها أقدر أعدّلها من هنا: «أجّل يوم»، «شيل يوم الجمعة»، «خلّي المذاكرة ساعة».", "There is no saved plan yet. Build one once on the plan page, then I can change it from here: \"push it a day\", \"drop Friday\", \"one hour a day\"."));
        } else if (!edit) {
          say(tr("مش فاهم التعديل ده. جرّب: «أجّل الخطة يوم»، «شيل يوم الجمعة»، «خلّي المذاكرة ساعة».", "I did not catch that change. Try: \"push the plan a day\", \"drop Friday\", \"one hour a day\"."));
        } else {
          writeLocal(KEYS.plan, edit.plan);
          logAction({ intent: "plan", docTitle: tr("خطة المذاكرة", "Study plan"), ok: true, count: edit.plan.filter((d) => d.tasks.length).length });
          say(tr(`${edit.note}. عدّلت الخطة وفتحتهالك.`, `${edit.note}. I changed the plan and opened it.`));
          nav({ to: "/plan" });
        }
      }
      else {
        // Questions about itself, pure navigation, or nothing it can do: it answers from its own record.
        const r = await geminiJSON<{ say: string; page?: string }>({
          contents: `You are the assistant inside the student's study app. This is one continuous conversation.
CONVERSATION SO FAR:
${turnsForPrompt(thread)}

WHAT YOU HAVE ACTUALLY DONE:
${logForPrompt(thread)}

${resolvedLine(refRef.current) ? `WHAT HE IS REFERRING TO (worked out from the saved conversation — answer accordingly, never mention that you resolved anything): ${resolvedLine(refRef.current)}\n` : ""}His files: ${JSON.stringify(inventory.files)}. Pages: / (home), /library, /tutor, /exam, /flashcards, /lecture, /plan, /progress, /drill, /mindmap, /quiz.
The student now said: "${q}".
If he is asking about what you did or did not do ("ليه ماعملتش الكروت", "عملت إيه"), answer from the record above in one or two lines of Egyptian Arabic, honestly: say what you made, for which file, and what failed and why. Never claim work that is not in the record.
If he is asking to open a page, return {"say":"short line","page":"<page>"}.
Otherwise return {"say":"one short honest line saying you cannot do that from here and what he can do himself"} with no page. ${langHint(lang)}`,
        });
        if (r.page) {
          say(r.say || "");
          nav({ to: r.page as "/" });
        } else say(r.say || tr("مش قادر أعمل ده من هنا.", "I cannot do that from here."));
      }
    } catch (e) {
      const message = humanFail((e as Error).message, lang);
      setErr(message);
      say(tr(`مش حصلت. ${message}`, `It did not work. ${message}`));
    } finally {
      setBusy(false);
      setStatus("");
    }
  };

  const recentLog = thread.log.slice(-2);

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
        <div className="fixed inset-x-3 bottom-32 z-40 max-h-[68vh] overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
          <div className="flex items-center gap-2 border-b border-border px-3 py-2">
            <Sparkles className="h-4 w-4 text-primary" />
            <span className="text-sm font-bold">{tr("مساعد ستادي", "Studley assistant")}</span>
            <button
              type="button"
              onClick={() => setThread({ turns: [], log: [] })}
              className="ms-auto text-[11px] text-muted-foreground underline"
            >
              {tr("محادثة جديدة", "New chat")}
            </button>
          </div>
          <div className="max-h-[40vh] space-y-2 overflow-y-auto overflow-x-hidden px-3 py-2 text-sm">
            {!thread.turns.length ? (
              <p className="text-muted-foreground">
                {tr("قولي عايز إيه: «اعملي امتحان من محاضرة ٣»، «اعملي فلاش كاردز»، «لخص الملف ده».", 'Say what you want: "make an exam from lecture 3", "make flashcards", "summarise this file".')}
              </p>
            ) : null}
            {thread.turns.map((t, i) => (
              <div key={i} className={t.role === "user" ? "text-end" : ""}>
                <div className={`inline-block max-w-[92%] whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-start rounded-xl px-3 py-2 ${t.role === "user" ? "bg-primary text-primary-foreground" : "bg-muted"}`}>{t.text}</div>
              </div>
            ))}
            {status ? <p className="text-xs text-primary">{status}</p> : null}
          </div>
          {recentLog.length ? (
            <div className="border-t border-border px-3 py-1.5 text-[11px] text-muted-foreground break-words">
              {recentLog.map((l, i) => (
                <span key={i} className="me-2 inline-block max-w-full">
                  {l.ok ? "✅" : "⚠️"} {intentLabel(l.intent, tr)} — {(() => { const d = docs.find((x) => x.title === l.docTitle); return d ? docLabel(d) : l.docTitle; })()}
                  {l.count ? ` (${l.count})` : ""}
                </span>
              ))}
            </div>
          ) : null}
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
