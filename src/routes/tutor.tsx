import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { GraduationCap, Send, Trash2 } from "lucide-react";
import { Btn, DocPicker, ErrorNote, PageTitle, SpeakButton } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { KEYS, docContext, useDocs, useLocal, type ChatMsg } from "@/lib/store";
import { gemini, langHint } from "@/lib/gemini";
import { meta } from "@/lib/meta";

export const Route = createFileRoute("/tutor")({
  head: () => meta("المدرس الذكي — Studley AI", "دردش مع محتوى محاضراتك واحصل على شروحات تدريجية مع أرقام الصفحات."),
  component: Tutor,
});

function Tutor() {
  const { t, tr, lang } = useI18n();
  const [docId, setDocId] = useState("");
  const [docs] = useDocs();
  const doc = docs.find((d) => d.id === docId);
  const [msgs, setMsgs] = useLocal<ChatMsg[]>(KEYS.chat(docId || "none"), []);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, busy]);
  useEffect(() => { taRef.current?.focus(); }, [docId, busy]);

  const send = async () => {
    if (!doc || !input.trim()) return;
    const next: ChatMsg[] = [...msgs, { role: "user", text: input.trim() }];
    setMsgs(next);
    setInput("");
    setBusy(true);
    setErr(null);
    try {
      const reply = await gemini({
        system: `You are Studley, a patient Socratic tutor. Answer ONLY from the provided document. Explain step by step, from simple to deeper. Cite sources as (${doc.type === "youtube" ? "section" : "p."} N) using the [Page N] markers. If the answer isn't in the document, say so. End with one short check-for-understanding question. ${langHint(lang)}\n\nDOCUMENT "${doc.title}":\n${docContext(doc)}`,
        contents: next.map((m) => ({ role: m.role, parts: [{ text: m.text }] })),
      });
      setMsgs([...next, { role: "model", text: reply }]);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-[calc(100vh-11rem)] flex-col lg:h-[calc(100vh-8rem)]">
      <PageTitle title={t("tutor")}>
        <div className="flex gap-2">
          <DocPicker value={docId} onChange={setDocId} />
          {msgs.length ? <Btn variant="ghost" onClick={() => setMsgs([])}><Trash2 className="h-4 w-4" /></Btn> : null}
        </div>
      </PageTitle>
      <div className="flex-1 space-y-4 overflow-y-auto rounded-3xl border border-border bg-card p-4">
        {!msgs.length ? (
          <div className="grid h-full place-items-center text-center text-muted-foreground">
            <div>
              <GraduationCap className="mx-auto mb-3 h-10 w-10 text-primary" />
              {tr("اسأل أي سؤال عن المستند وسأشرحه لك خطوة بخطوة.", "Ask anything about the document and I'll explain step by step.")}
            </div>
          </div>
        ) : null}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : ""}>
            {m.role === "user" ? (
              <div className="max-w-[85%] rounded-2xl bg-primary px-4 py-2.5 text-primary-foreground">{m.text}</div>
            ) : (
              <div className="max-w-[95%]">
                <div className="whitespace-pre-wrap leading-relaxed">{m.text}</div>
                <div className="mt-2"><SpeakButton text={m.text} /></div>
              </div>
            )}
          </div>
        ))}
        {busy ? <div className="animate-pulse text-muted-foreground">{t("working")}</div> : null}
        <div ref={endRef} />
      </div>
      <ErrorNote error={err} />
      <div className="mt-3 flex gap-2">
        <textarea
          ref={taRef}
          rows={2}
          value={input}
          disabled={!doc || busy}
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
        <Btn onClick={send} disabled={!doc || busy || !input.trim()} className="h-auto px-5"><Send className="h-5 w-5 rtl:-scale-x-100" /></Btn>
      </div>
    </div>
  );
}
