import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { GraduationCap, Send, Trash2 } from "lucide-react";
import { Btn, DocMultiPicker, ErrorNote, Md, MicButton, PageTitle, SpeakButton } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { ASK_KEY, AUTO_EXPLAIN_KEY, KEYS, MULTI_KEY, docContext, logActivity, multiContext, readLocal, useDocs, useLocal, writeLocal, type ChatMsg } from "@/lib/store";
import { geminiStream, langHint } from "@/lib/gemini";
import { meta } from "@/lib/meta";

export const Route = createFileRoute("/tutor")({
  head: () => meta("المدرس الذكي — Studley AI", "دردش مع محتوى محاضراتك (ملف واحد أو عدة ملفات معاً) واحصل على شروحات مع أرقام الصفحات."),
  component: Tutor,
});

function Tutor() {
  const { t, tr, lang } = useI18n();
  const [ids, setIds] = useState<string[]>([]);
  const [docs] = useDocs();
  const sel = useMemo(() => docs.filter((d) => ids.includes(d.id)), [docs, ids]);
  const key = useMemo(() => [...ids].sort().join("+") || "none", [ids]);
  const [msgs, setMsgs] = useLocal<ChatMsg[]>(KEYS.chat(key), []);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, busy]);
  useEffect(() => { taRef.current?.focus(); }, [key, busy]);

  const [pending, setPending] = useState<string | null>(null);
  useEffect(() => {
    const auto = readLocal<string>(AUTO_EXPLAIN_KEY, "");
    const multi = readLocal<string[]>(MULTI_KEY, []);
    const ask = readLocal<string>(ASK_KEY, "");
    if (auto) {
      writeLocal(AUTO_EXPLAIN_KEY, "");
      setIds([auto]);
      setPending(auto);
    } else if (multi.length) {
      writeLocal(MULTI_KEY, []);
      setIds(multi);
    }
    if (ask) {
      writeLocal(ASK_KEY, "");
      setInput(ask);
    }
  }, []);
  useEffect(() => {
    if (pending && sel.length === 1 && sel[0]?.id === pending && !busy) {
      setPending(null);
      if (!readLocal<ChatMsg[]>(KEYS.chat(pending), []).length)
        send(tr("اشرح لي هذا الملف كاملاً جزءاً جزءاً.", "Explain this whole file to me section by section."));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, sel]);

  const send = async (override?: string) => {
    const q = (override ?? input).trim();
    if (!sel.length || !q) return;
    const base = readLocal<ChatMsg[]>(KEYS.chat(key), []);
    const next: ChatMsg[] = [...base, { role: "user", text: q }];
    setMsgs([...next, { role: "model", text: "" }]);
    setInput("");
    logActivity("msgs");
    setBusy(true);
    setErr(null);
    const many = sel.length > 1;
    const body = many ? multiContext(sel) : docContext(sel[0]!);
    try {
      let acc = "";
      const push = () =>
        setMsgs((prev: ChatMsg[]) => {
          const copy = prev.slice();
          copy[copy.length - 1] = { role: "model", text: acc };
          return copy;
        });
      await geminiStream({
        system: `You are Studley, a patient Socratic tutor. Answer ONLY from the provided material. Explain step by step, from simple to deeper. ${many ? 'Several files are provided together: treat them as one syllabus, connect and compare ideas across them, point out overlaps and contradictions, and cite every claim as (file title — p. N).' : `Cite sources as (${sel[0]!.type === "youtube" ? "section" : "p."} N) using the [Page N] markers.`} If the answer isn't in the material, say so. When asked to explain: go through it section by section in order, explain every idea simply with examples, mark the most important terms/definitions/rules in **bold** and critical exam points with ==highlight==, use headings (##) and bullets, and cite pages. Always use **bold** for key terms and ==...== for must-remember facts. End with one short check-for-understanding question and invite the student to ask about any part they did not understand. ${langHint(lang)}\n\nMATERIAL:\n${body}`,
        contents: next.map((m) => ({ role: m.role, parts: [{ text: m.text }] })),
        onDelta: (chunk) => {
          acc += chunk;
          push();
        },
      });
    } catch (e) {
      setErr((e as Error).message);
      // Keep any partial reply that streamed in before the error.
      setMsgs((prev: ChatMsg[]) => (prev[prev.length - 1]?.text ? prev : next));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-[calc(100vh-11rem)] flex-col lg:min-h-[calc(100vh-8rem)]">
      <PageTitle title={t("tutor")} sub={sel.length > 1 ? tr(`تذاكر ${sel.length} ملفات معاً في نفس المحادثة.`, `Studying ${sel.length} files together in one chat.`) : undefined}>
        <div className="flex flex-wrap items-start gap-2">
          <DocMultiPicker value={ids} onChange={setIds} />
          {msgs.length ? <Btn variant="ghost" onClick={() => setMsgs([])}><Trash2 className="h-4 w-4" /></Btn> : null}
        </div>
      </PageTitle>
      <div className="flex-1 space-y-4 overflow-y-auto rounded-3xl border border-border bg-card p-4">
        {!msgs.length ? (
          <div className="grid h-full place-items-center text-center text-muted-foreground">
            <div>
              <GraduationCap className="mx-auto mb-3 h-10 w-10 text-primary" />
              {sel.length
                ? tr("اسأل أي سؤال عن ملفاتك المختارة وسأشرحه لك خطوة بخطوة.", "Ask anything about your selected files and I'll explain step by step.")
                : tr("اختر ملفاً أو أكثر من القائمة للبدء.", "Pick one or more files from the list to begin.")}
              {sel.length ? (
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  <Btn onClick={() => send(sel.length > 1 ? tr("اشرح لي كل هذه الملفات معاً بترتيب منطقي.", "Explain all these files together in a logical order.") : tr("اشرح لي هذا الملف كاملاً جزءاً جزءاً.", "Explain this whole file to me section by section."))}>
                    {sel.length > 1 ? tr("اشرح كل الملفات معاً", "Explain all files together") : tr("اشرح الملف كاملاً", "Explain the whole file")}
                  </Btn>
                  {sel.length > 1 ? (
                    <Btn variant="outline" onClick={() => send(tr("اربط بين أفكار هذه الملفات ووضّح التشابه والاختلاف بينها.", "Connect the ideas across these files and highlight similarities and differences."))}>
                      {tr("اربط بين الملفات", "Connect the files")}
                    </Btn>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : ""}>
            {m.role === "user" ? (
              <div className="max-w-[85%] rounded-2xl bg-primary px-4 py-2.5 text-primary-foreground">{m.text}</div>
            ) : (
              <div className="max-w-[95%]">
                <Md text={m.text} />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <SpeakButton text={m.text} />
                  {!busy ? (
                    <>
                      <button onClick={() => send(tr("احكِ لي آخر شرح كقصة ممتعة بشخصيات وأحداث تثبّت المفاهيم في ذهني، واربط كل حدث بالمفهوم العلمي الحقيقي ورقم الصفحة.", "Retell your last explanation as a fun story with characters and events that lock the concepts in my memory; map every event to the real concept and page."))} className="rounded-full border border-border bg-background px-3 py-1 text-sm hover:bg-muted">📖 {tr("احكِها كقصة", "Tell it as a story")}</button>
                      <button onClick={() => send(tr("اشرح آخر فكرة بتشبيه واقعي من الحياة اليومية، ثم وضّح أين ينطبق التشبيه وأين ينكسر.", "Explain the last idea with a real-life analogy, then show where the analogy holds and where it breaks."))} className="rounded-full border border-border bg-background px-3 py-1 text-sm hover:bg-muted">💡 {tr("تشبيه من الواقع", "Real-life analogy")}</button>
                    </>
                  ) : null}
                </div>
              </div>
            )}
          </div>
        ))}
        {msgs.length && !busy ? (
          <div className="flex flex-wrap gap-2">
            {[tr("مش فاهم، اشرح أبسط", "I don't get it, simpler please"), tr("اديني مثال", "Give me an example"), tr("كمّل الشرح", "Continue"), tr("لخّص أهم النقاط", "Summarize key points")].map((c) => (
              <button key={c} onClick={() => send(c)} className="rounded-full border border-border bg-background px-3 py-1 text-sm hover:bg-muted">{c}</button>
            ))}
          </div>
        ) : null}
        {busy ? <div className="animate-pulse text-muted-foreground">{t("working")}</div> : null}
        <div ref={endRef} />
      </div>
      <ErrorNote error={err} />
      <div className="mt-3 flex gap-2">
        <textarea
          ref={taRef}
          rows={2}
          value={input}
          disabled={!sel.length || busy}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          placeholder={tr("اكتب سؤالك…", "Type your question…")}
          className="flex-1 resize-none rounded-2xl border border-input bg-card px-4 py-3"
        />
        <MicButton onText={setInput} disabled={!sel.length || busy} />
        <Btn onClick={() => send()} disabled={!sel.length || busy || !input.trim()} className="h-auto px-5"><Send className="h-5 w-5 rtl:-scale-x-100" /></Btn>
      </div>
    </div>
  );
}
