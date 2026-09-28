import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Download, RotateCcw, Sparkles } from "lucide-react";
import { Btn, DocPicker, ErrorNote, PageTitle, SpeakButton } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { KEYS, logActivity, docContext, uid, useDocs, useLocal, type Card } from "@/lib/store";
import { geminiJSON, langHint } from "@/lib/gemini";
import { exportAnki, newCard, review } from "@/lib/srs";
import { meta } from "@/lib/meta";

export const Route = createFileRoute("/flashcards")({
  head: () => meta("البطاقات الذكية — Studley AI", "بطاقات تعليمية مولّدة تلقائياً مع التكرار المتباعد وتصدير إلى Anki."),
  component: Flashcards,
});

function Flashcards() {
  const { t, tr, lang } = useI18n();
  const [docId, setDocId] = useState("");
  const [docs] = useDocs();
  const [cards, setCards] = useLocal<Card[]>(KEYS.cards, []);
  const [flip, setFlip] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const deck = cards.filter((c) => c.docId === docId);
  const due = useMemo(() => deck.filter((c) => c.due <= now).sort((a, b) => a.due - b.due), [deck, now]);
  const cur = due[0];

  const gen = async () => {
    const doc = docs.find((d) => d.id === docId);
    if (!doc) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await geminiJSON<{ cards: { front: string; back: string; page?: number }[] }>({
        contents: `Create 15 high-quality flashcards testing the key concepts, definitions and facts. Avoid duplicates of: ${deck.map((c) => c.front).join(" | ").slice(0, 3000)}. Return JSON {"cards":[{"front":string,"back":string,"page":number}]} where page is the [Page N] source. ${langHint(lang)}\n\n${docContext(doc)}`,
      });
      setCards((p) => [...p, ...r.cards.map((c) => newCard({ id: uid(), docId, front: c.front, back: c.back, page: c.page }))]);
      setNow(Date.now());
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const grade = (g: 0 | 3 | 4 | 5) => {
    if (!cur) return;
    setCards((p) => p.map((c) => (c.id === cur.id ? review(c, g) : c)));
    logActivity("cards");
    setFlip(false);
    setNow(Date.now());
  };

  const learned = deck.filter((c) => (c.interval >= 6 || c.reps >= 2)).length;

  return (
    <div>
      <PageTitle title={t("flashcards")} sub={tr("مراجعة بالتكرار المتباعد (SM-2)", "Spaced repetition review (SM-2)")}>
        <div className="flex flex-wrap gap-2">
          <DocPicker value={docId} onChange={setDocId} />
          <Btn onClick={gen} disabled={!docId || busy}><Sparkles className="h-4 w-4" /> {busy ? t("working") : t("generate")}</Btn>
          <Btn variant="outline" disabled={!deck.length} onClick={() => exportAnki(deck, docs.find((d) => d.id === docId)?.title)}><Download className="h-4 w-4" /> Anki</Btn>
        </div>
      </PageTitle>
      <ErrorNote error={err} />
      <div className="mb-6 grid grid-cols-3 gap-3">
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
    </div>
  );
}
