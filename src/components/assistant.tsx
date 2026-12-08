import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Sparkles, X, Send } from "lucide-react";
import { docContext, KEYS, readLocal, uid, useDocs, writeLocal, type Card, type Doc } from "@/lib/store";
import { geminiJSON, langHint } from "@/lib/gemini";
import { runJob } from "@/lib/jobs";
import { newCard } from "@/lib/srs";
import { useI18n } from "@/lib/i18n";

/**
 * The in-app assistant: one button on every page, sees the app's own state, and does the work
 * instead of describing it. It answers in Egyptian Arabic, says what it is doing while it works,
 * and lands on the finished thing.
 */
type Action =
  | { type: "cards"; docId?: string; count?: number }
  | { type: "summary"; docId?: string }
  | { type: "open"; page?: string }
  | { type: "none"; why?: string };

type Turn = { role: "user" | "assistant"; text: string };

const PAGES = ["/", "/library", "/tutor", "/exam", "/flashcards", "/lecture", "/plan", "/progress", "/drill", "/mindmap", "/quiz"];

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
      files: docs.map((d) => ({ id: d.id, title: d.title, subject: d.subject ?? "", pages: d.pages.length, summary: d.summary ? "yes" : "no" })),
      cards: cards.length,
      planDays: plan.length,
      subjects,
    };
  }, [docs]);

  const run = async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    setBusy(true);
    setErr(null);
    setTurns((p) => [...p, { role: "user", text: q }]);
    setInput("");
    try {
      setStatus(tr("بيفكر…", "Thinking…"));
      const plan = await geminiJSON<{ say: string; action: Action }>({
        contents: `You are the assistant inside the student's study app. You can ACT, not just talk.
The app's current state:
${JSON.stringify(inventory)}

What he asked: "${q}"

Pick exactly one action:
- {"type":"cards","docId":"<id from files>","count":10} — build flashcards from one of his files.
- {"type":"summary","docId":"<id from files>"} — write a short summary of one of his files and save it on it.
- {"type":"open","page":"<one of ${PAGES.join(", ")}>"} — just take him to a page.
- {"type":"none","why":"..."} — when nothing you can do matches (say what he would need to do himself).
Return JSON {"say":"one or two lines in Egyptian Arabic saying what you are doing","action":{...}}.
RULES: choose a docId that exists in the files list; if he named a subject or file, match it by title or subject. Never invent an id. ${langHint(lang)}`,
      });
      const action = plan.action ?? { type: "none" as const };
      const wantedId = action.type !== "none" && "docId" in action ? action.docId : undefined;
      const pick = (wantedId ? docs.find((d) => d.id === wantedId) : undefined) ?? docs[0];

      if (action.type === "cards") {
        if (!pick) throw new Error(tr("مفيش ملفات في المكتبة لسه.", "There are no files in the library yet."));
        // Runs in the job runner, so leaving the page does not stop it; the pill shows it everywhere.
        const r = await runJob({
          title: tr("كروت من ", "Cards from ") + pick.title,
          to: "/flashcards",
          run: async (progress) => {
            progress(tr("بجهّز الكروت…", "Building cards…"));
            setStatus(tr(`بجهّز كروت من «${pick.title}»…`, `Building cards from "${pick.title}"…`));
            return geminiJSON<{ cards: { front: string; back: string; page?: number }[] }>({
              contents: `Write ${Math.min(20, Math.max(5, action.count ?? 10))} exam-focused flashcards from this material, one idea each, short question on the front, exact answer on the back, page from the [Page N] markers. Return JSON {"cards":[{"front","back","page"}]}. ${langHint(lang)}\n\n${docContext(pick, 120000)}`,
            });
          },
        });
        const fresh = (r.cards ?? []).filter((c) => c && c.front && c.back);
        if (!fresh.length) throw new Error(tr("مقدرتش أطلع كروت من الملف ده.", "Could not build cards from that file."));
        const all = readLocal<Card[]>(KEYS.cards, []);
        writeLocal(KEYS.cards, [...all, ...fresh.map((c) => newCard({ id: uid(), docId: pick.id, front: c.front, back: c.back, page: c.page }))]);
        setTurns((p) => [...p, { role: "assistant", text: `${plan.say}\n\n${tr(`جهزت ${fresh.length} كارت من «${pick.title}». فتحتلك صفحة الفلاش كاردز.`, `Made ${fresh.length} cards from "${pick.title}". Opening flashcards.`)}` }]);
        nav({ to: "/flashcards" });
      } else if (action.type === "summary") {
        if (!pick) throw new Error(tr("مفيش ملفات في المكتبة لسه.", "There are no files in the library yet."));
        const r = await runJob({
          title: tr("ملخص ", "Summary of ") + pick.title,
          to: "/tutor",
          run: async (progress) => {
            progress(tr("بيكتب الملخص…", "Writing the summary…"));
            setStatus(tr(`بيكتب ملخص «${pick.title}»…`, `Summarising "${pick.title}"…`));
            return geminiJSON<{ summary: string }>({
              contents: `Summarise this material for exam revision in 5-8 lines, with page numbers where it matters. Return JSON {"summary":"..."}. ${langHint(lang)}\n\n${docContext(pick, 140000)}`,
            });
          },
        });
        if (!r.summary) throw new Error(tr("مقدرتش ألخص الملف ده.", "Could not summarise that file."));
        const all = readLocal<Doc[]>(KEYS.docs, []);
        writeLocal(KEYS.docs, all.map((d) => (d.id === pick.id ? { ...d, summary: r.summary } : d)));
        writeLocal("studley.multiDocs", [pick.id]);
        setTurns((p) => [...p, { role: "assistant", text: `${plan.say}\n\n${tr(`الملخص اتحفظ على «${pick.title}». فتحتلك المدرّس عليه.`, `Summary saved on "${pick.title}". Opening the tutor with it.`)}` }]);
        nav({ to: "/tutor" });
      } else if (action.type === "open" && action.page && PAGES.includes(action.page)) {
        setTurns((p) => [...p, { role: "assistant", text: plan.say }]);
        nav({ to: action.page as "/" });
      } else {
        setTurns((p) => [...p, { role: "assistant", text: `${plan.say}${action.type === "none" && action.why ? `\n\n${action.why}` : ""}` }]);
      }
    } catch (e) {
      setErr((e as Error).message);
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
                {tr("قولي عايز إيه: «اعملي فلاش كاردز من محاضرة ٣»، «لخص الملف ده»، «افتحلي الامتحان».", 'Say what you want: "make flashcards from lecture 3", "summarise this file", "open the exam".')}
              </p>
            ) : null}
            {turns.map((t, i) => (
              <div key={i} className={t.role === "user" ? "text-end" : ""}>
                <div className={`inline-block max-w-[92%] whitespace-pre-wrap rounded-xl px-3 py-2 ${t.role === "user" ? "bg-primary text-primary-foreground" : "bg-muted"}`}>{t.text}</div>
              </div>
            ))}
            {status ? <p className="text-xs text-primary">{status}</p> : null}
            {err ? <p className="text-xs text-destructive">{err}</p> : null}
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
