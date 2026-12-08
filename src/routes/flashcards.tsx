import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ClipboardList, Download, RotateCcw, Sparkles } from "lucide-react";
import { Btn, DocPicker, ErrorNote, Md, PageTitle, SpeakButton } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { KEYS, logActivity, logWeakness, docContext, readLocal, takeRouteDoc, uid, useDocs, useLocal, writeLocal, type Card } from "@/lib/store";
import { runJob } from "@/lib/jobs";
import { gemini, geminiJSON, langHint } from "@/lib/gemini";
import { exportAnki, newCard, review } from "@/lib/srs";
import { meta } from "@/lib/meta";

export const Route = createFileRoute("/flashcards")({
  head: () => meta("البطاقات الذكية — Studley AI", "بطاقات تعليمية مولّدة تلقائياً مع التكرار المتباعد وعدادات الصعب والسهل وتقرير مستوى بعد كل جلسة."),
  component: Flashcards,
});

type Session = { again: number; hard: number; good: number; easy: number; weak: { front: string; back: string; page?: number | undefined }[] };
const EMPTY: Session = { again: 0, hard: 0, good: 0, easy: 0, weak: [] };

function Flashcards() {
  const { t, tr, lang } = useI18n();
  const [docId, setDocId] = useState("");
  useEffect(() => {
    const d = takeRouteDoc("/flashcards");
    if (d) setDocId(d);
  }, []);
  const [docs] = useDocs();
  const [cards, setCards] = useLocal<Card[]>(KEYS.cards, []);
  const [flip, setFlip] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [ses, setSes] = useState<Session>(EMPTY);
  const [report, setReport] = useState<string | null>(null);

  const doc = docs.find((d) => d.id === docId);
  const deck = cards.filter((c) => c.docId === docId);
  const due = useMemo(() => deck.filter((c) => c.due <= now).sort((a, b) => a.due - b.due), [deck, now]);
  const cur = due[0];
  const reviewed = ses.again + ses.hard + ses.good + ses.easy;

  const gen = async () => {
    if (!doc) return;
    setBusy(true);
    setErr(null);
    try {
      const fresh = await runJob({
        title: tr("كروت من ", "Cards from ") + doc.title,
        to: "/flashcards",
        run: async (progress) => {
          progress(tr("بيكتب الكروت", "writing the cards"));
          const r = await geminiJSON<{ cards: { front: string; back: string; page?: number }[] }>({
        contents: `Create 15 exam-level flashcards from the material. Each card must test understanding, never a single word: about half ask why, how, or what happens if, or give a short case and ask for the reasoning; a quarter compare two look-alike concepts and ask for the difference; a quarter target the traps, exceptions and qualifiers students get wrong. The front is one clear question. The back starts with the direct answer and adds the reasoning in at most three lines. No yes/no cards, nothing answerable by guessing, no duplicates of: ${deck.map((c) => c.front).join(" | ").slice(0, 3000)}. Return JSON {"cards":[{"front":string,"back":string,"page":number}]} where page is the [Page N] source. ${langHint(lang)}\n\n${docContext(doc)}`,
          });
          const raw = (r.cards ?? []).filter((c) => c && String(c.front ?? "").trim() && String(c.back ?? "").trim());
          if (!raw.length) throw new Error(tr("الموديل رجّع صفر كروت من الملف ده — جرّب تاني.", "The model returned no cards for this file — try again."));
          const made = raw.map((c) => newCard({ id: uid(), docId, front: c.front, back: c.back, page: c.page }));
          // Saved by the job itself, so leaving the page mid-way cannot lose the cards.
          writeLocal(KEYS.cards, [...readLocal<Card[]>(KEYS.cards, []), ...made]);
          return made;
        },
      });
      setCards(readLocal<Card[]>(KEYS.cards, []));
      setNow(Date.now());
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // A fast double tap must not grade the same card twice (reps and session counts would both double).
  const lastGrade = useRef<{ id: string; at: number }>({ id: "", at: 0 });
  const grade = (g: 0 | 3 | 4 | 5) => {
    if (!cur) return;
    const nowMs = Date.now();
    if (lastGrade.current.id === cur.id && nowMs - lastGrade.current.at < 600) return;
    lastGrade.current = { id: cur.id, at: nowMs };
    const field = g === 0 ? "again" : g === 3 ? "hard" : g === 4 ? "good" : "easy";
    setCards((p) =>
      p.map((c) => (c.id === cur.id ? { ...review(c, g), [field]: ((c as Record<string, unknown>)[field] as number | undefined ?? 0) + 1 } : c)),
    );
    setSes((s) => ({
      ...s,
      [field]: s[field] + 1,
      weak: g <= 3 ? [...s.weak, { front: cur.front, back: cur.back, page: cur.page }] : s.weak,
    }));
    logActivity("cards");
    setFlip(false);
    setNow(Date.now());
  };

  const makeReport = async () => {
    if (!reviewed) return;
    setBusy(true);
    setErr(null);
    try {
      const acc = Math.round(((ses.good + ses.easy) / reviewed) * 100);
      const txt = await gemini({
        contents: `A student just finished a flashcard review session on "${doc?.title ?? ""}".
Cards reviewed: ${reviewed}. Again: ${ses.again}, Hard: ${ses.hard}, Good: ${ses.good}, Easy: ${ses.easy}. Success rate: ${acc}%.
Cards they struggled with:\n${ses.weak.map((w) => `- ${w.front} => ${w.back}${w.page ? ` (p. ${w.page})` : ""}`).join("\n") || "(none)"}

Write a short markdown report: (1) "## مستواك" / "## Your level" one honest sentence plus a level label (ممتاز/جيد/يحتاج مراجعة), (2) "## نقاط الضعف" a bullet list of the exact weak topics with their page numbers, (3) "## خطة التطوير" 3-5 concrete next steps (what to re-read, how many minutes, when to review again). Be brief and practical. ${langHint(lang)}`,
      });
      setReport(txt);
      logWeakness(
        ses.weak.slice(0, 12).map((w) => ({ docId, docTitle: doc?.title ?? "", topic: w.front, page: w.page, date: Date.now() })),
      );
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const learned = deck.filter((c) => c.interval >= 6 || c.reps >= 2).length;

  return (
    <div>
      <PageTitle title={t("flashcards")} sub={tr("مراجعة بالتكرار المتباعد (SM-2) — الجدولة تتغير حسب مستواك.", "Spaced repetition review (SM-2) — scheduling adapts to your level.")}>
        <div className="flex flex-wrap gap-2">
          <DocPicker value={docId} onChange={(id) => { setDocId(id); setSes(EMPTY); setReport(null); }} />
          <Btn onClick={gen} disabled={!docId || busy}><Sparkles className="h-4 w-4" /> {busy ? tr("بيكتب الكروت…", "Writing the cards…") : t("generate")}</Btn>
          <Btn variant="outline" disabled={!deck.length} onClick={() => exportAnki(deck, doc?.title)}><Download className="h-4 w-4" /> Anki</Btn>
        </div>
      </PageTitle>
      <ErrorNote error={err} />
      <div className="mb-4 grid grid-cols-3 gap-3">
        {[
          [tr("الإجمالي", "Total"), deck.length],
          [tr("مستحقة الآن", "Due now"), due.length],
          [tr("متقنة", "Mastered"), learned],
        ].map(([l, v]) => (
          <div key={l as string} className="rounded-2xl border border-border bg-card p-4 text-center">
            <div className="text-2xl font-bold text-primary">{v}</div>
            <div className="text-xs text-muted-foreground">{l}</div>
          </div>
        ))}
      </div>
      <div className="mb-6 grid grid-cols-4 gap-2 text-center">
        {([
          [tr("مجدداً", "Again"), ses.again, "text-destructive"],
          [tr("صعب", "Hard"), ses.hard, "text-foreground"],
          [tr("جيد", "Good"), ses.good, "text-success"],
          [tr("سهل", "Easy"), ses.easy, "text-primary"],
        ] as const).map(([l, v, c]) => (
          <div key={l} className="rounded-xl border border-border bg-card px-2 py-2">
            <div className={`text-lg font-bold ${c}`}>{v}</div>
            <div className="text-[11px] text-muted-foreground">{l}</div>
          </div>
        ))}
      </div>
      {cur ? (
        <div className="mx-auto max-w-2xl">
          <button onClick={() => setFlip(!flip)} className="block min-h-64 w-full rounded-3xl border border-border bg-card p-8 text-center shadow-sm transition hover:shadow-md">
            <div className="mb-4 text-xs uppercase tracking-widest text-muted-foreground">{flip ? tr("الإجابة", "Answer") : tr("السؤال", "Question")}{cur.page ? ` · ${t("page")} ${cur.page}` : ""}</div>
            <div className="text-xl font-semibold leading-relaxed md:text-2xl">{flip ? cur.back : cur.front}</div>
            {!flip ? <div className="mt-6 text-sm text-muted-foreground">{tr("اضغط لإظهار الإجابة", "Tap to reveal")}</div> : null}
          </button>
          <div className="mt-3 flex justify-center"><SpeakButton text={flip ? cur.back : cur.front} /></div>
          {flip ? (
            <div className="mt-4 grid grid-cols-4 gap-2">
              <Btn variant="outline" className="!text-destructive" onClick={() => grade(0)}>{tr("مجدداً", "Again")}</Btn>
              <Btn variant="outline" onClick={() => grade(3)}>{tr("صعب", "Hard")}</Btn>
              <Btn variant="outline" className="!text-success" onClick={() => grade(4)}>{tr("جيد", "Good")}</Btn>
              <Btn onClick={() => grade(5)}>{tr("سهل", "Easy")}</Btn>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="rounded-3xl border border-dashed border-border p-10 text-center text-muted-foreground">
          {deck.length ? (
            <>
              {tr("أحسنت! لا توجد بطاقات مستحقة الآن.", "Great job! No cards due right now.")}
              <div className="mt-3"><Btn variant="outline" onClick={() => setNow(Date.now())}><RotateCcw className="h-4 w-4" /> {tr("تحديث", "Refresh")}</Btn></div>
            </>
          ) : (
            tr("ولّد بطاقات من المستند للبدء.", "Generate cards from the document to begin.")
          )}
        </div>
      )}
      {reviewed ? (
        <div className="mt-6 text-center">
          <Btn variant="outline" onClick={makeReport} disabled={busy}><ClipboardList className="h-4 w-4" /> {busy ? t("working") : tr("تقرير مستواي ومقترحات التطوير", "My level report & suggestions")}</Btn>
        </div>
      ) : null}
      {report ? (
        <div className="mt-4 rounded-3xl border border-border bg-card p-5">
          <Md text={report} />
          <div className="mt-3 flex flex-wrap gap-2">
            <SpeakButton text={report} />
            <Btn variant="ghost" onClick={() => { setReport(null); setSes(EMPTY); }}>{tr("ابدأ جلسة جديدة", "Start a new session")}</Btn>
          </div>
        </div>
      ) : null}
    </div>
  );
}
