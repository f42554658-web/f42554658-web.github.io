import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { FileText, Printer, Sparkles, Trash2, Upload, Youtube, Plus } from "lucide-react";
import { Btn, ErrorNote, PageTitle, SpeakButton, printHtml } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { docContext, uid, useDocs, type Doc } from "@/lib/store";
import { extractPdfPages } from "@/lib/pdf";
import { gemini, geminiJSON, langHint } from "@/lib/gemini";
import { meta } from "@/lib/meta";

export const Route = createFileRoute("/library")({
  head: () => meta("المكتبة — Studley AI", "ارفع ملفات PDF وروابط محاضرات يوتيوب ولخّصها واستخرج منها الأسئلة."),
  component: Library,
});

function Library() {
  const { tr, t, lang } = useI18n();
  const [docs, setDocs] = useDocs();
  const [yt, setYt] = useState("");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const addPdf = async (f: File) => {
    setBusy("pdf");
    setErr(null);
    try {
      const pages = await extractPdfPages(f);
      if (!pages.join("").trim()) throw new Error(tr("لا يحتوي الملف على نص قابل للاستخراج.", "The file has no extractable text."));
      const d: Doc = { id: uid(), title: f.name.replace(/\.pdf$/i, ""), type: "pdf", pages, createdAt: Date.now() };
      setDocs((p) => [d, ...p]);
      setOpen(d.id);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const addText = () => {
    if (!title.trim() || !text.trim()) return;
    const d: Doc = { id: uid(), title: title.trim(), type: "text", pages: [text.trim()], createdAt: Date.now() };
    setDocs((p) => [d, ...p]); setOpen(d.id); setTitle(""); setText("");
  };

  const addYt = async () => {
    setBusy("yt");
    setErr(null);
    try {
      const r = await geminiJSON<{ title: string; transcript: string[]; summary: string; questions: string[] }>({
        contents: [
          {
            role: "user",
            parts: [
              { file_data: { file_uri: yt.trim() } },
              {
                text: `Transcribe this lecture video. Return JSON {"title": string, "transcript": string[] (split into sections of roughly 2-3 minutes each, in the video's language), "summary": string (structured markdown summary), "questions": string[] (8 study questions)}. ${langHint(lang)} for summary and questions.`,
              },
            ],
          },
        ],
      });
      const d: Doc = { id: uid(), title: r.title || "YouTube", type: "youtube", url: yt.trim(), pages: r.transcript, summary: r.summary, questions: r.questions, createdAt: Date.now() };
      setDocs((p) => [d, ...p]);
      setYt("");
      setOpen(d.id);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const summarize = async (d: Doc) => {
    setBusy(d.id);
    setErr(null);
    try {
      const summary = await gemini({
        system: `You are an expert study assistant. ${langHint(lang)}`,
        contents: `Write a clear, structured study summary with headings and bullet points, citing page numbers like (p. 3). Then a section of 8 key review questions.\n\n${docContext(d)}`,
      });
      setDocs((p) => p.map((x) => (x.id === d.id ? { ...x, summary } : x)));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <PageTitle title={tr("أضف درساً", "Add a lesson")} sub={tr("كل المعالجة تتم داخل متصفحك.", "All processing happens in your browser.")} />
      <div className="grid gap-4 md:grid-cols-2">
        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-border bg-card p-8 text-center hover:border-primary">
          <Upload className="h-8 w-8 text-primary" />
          <span className="font-semibold">{busy === "pdf" ? t("working") : tr("ارفع ملف PDF", "Upload a PDF")}</span>
          <span className="text-sm text-muted-foreground">{tr("محاضرات، كتب، ملخصات", "Lectures, books, notes")}</span>
          <input type="file" accept="application/pdf" className="hidden" disabled={!!busy} onChange={(e) => e.target.files?.[0] && addPdf(e.target.files[0])} />
        </label>
        <div className="flex flex-col gap-3 rounded-3xl border border-border bg-card p-6">
          <div className="flex items-center gap-2 font-semibold"><Youtube className="h-5 w-5 text-destructive" /> {tr("محاضرة يوتيوب", "YouTube lecture")}</div>
          <input dir="ltr" value={yt} onChange={(e) => setYt(e.target.value)} placeholder="https://www.youtube.com/watch?v=..." className="rounded-xl border border-input bg-background px-3 py-2.5" />
          <Btn disabled={!/youtu/.test(yt) || !!busy} onClick={addYt}>{busy === "yt" ? t("working") : tr("تفريغ وتلخيص", "Transcribe & summarize")}</Btn>
          <p className="text-xs text-muted-foreground">{tr("الفيديوهات العامة فقط. قد تستغرق الفيديوهات الطويلة دقيقة أو أكثر.", "Public videos only. Long videos may take a minute or more.")}</p>
        </div>
      </div>
      <form onSubmit={(e) => { e.preventDefault(); addText(); }} className="mt-4 space-y-3 border-t border-border pt-5">
        <h2 className="flex items-center gap-2 font-semibold"><FileText className="h-5 w-5 text-primary" />{tr("أضف درساً نصياً", "Add a text lesson")}</h2>
        <input value={title} onChange={e => setTitle(e.target.value)} placeholder={tr("اسم الدرس", "Lesson title")} className="w-full rounded-md border border-input bg-card px-3 py-2.5" />
        <textarea value={text} onChange={e => setText(e.target.value)} rows={5} placeholder={tr("الصق ملاحظاتك أو محتوى الدرس هنا...", "Paste your notes or lesson content here...")} className="w-full resize-y rounded-md border border-input bg-card px-3 py-2.5" />
        <Btn type="submit" disabled={!title.trim() || !text.trim()}><Plus className="h-4 w-4" />{tr("أضف الدرس", "Add lesson")}</Btn>
      </form>
      <ErrorNote error={err} />
      <div className="mt-8 space-y-3">
        {docs.map((d) => (
          <div key={d.id} className="rounded-2xl border border-border bg-card">
            <div className="flex flex-wrap items-center gap-3 p-4">
              <button className="flex flex-1 items-center gap-3 text-start" onClick={() => setOpen(open === d.id ? null : d.id)}>
                {d.type === "youtube" ? <Youtube className="h-5 w-5 text-destructive" /> : <FileText className="h-5 w-5 text-primary" />}
                <div>
                  <div className="font-semibold">{d.title}</div>
                  <div className="text-xs text-muted-foreground">{d.pages.length} {d.type === "youtube" ? tr("مقطع", "sections") : tr("صفحة", "pages")}</div>
                </div>
              </button>
              <Btn variant="outline" disabled={!!busy} onClick={() => summarize(d)}><Sparkles className="h-4 w-4" /> {busy === d.id ? t("working") : tr("لخّص", "Summarize")}</Btn>
              <Link to="/study/$docId" params={{docId:d.id}}><Btn variant="outline">{tr("افتح المجموعة", "Open study set")}</Btn></Link>
              <Btn variant="ghost" onClick={() => confirm(tr("حذف المستند؟", "Delete document?")) && setDocs((p) => p.filter((x) => x.id !== d.id))}><Trash2 className="h-4 w-4" /></Btn>
            </div>
            {open === d.id && d.summary ? (
              <div className="border-t border-border p-4">
                <div className="mb-3 flex flex-wrap gap-2">
                  <SpeakButton text={d.summary} />
                  <Btn variant="outline" onClick={() => printHtml(d.title, d.summary + (d.questions?.length ? "\n\n" + d.questions.map((q, i) => `${i + 1}. ${q}`).join("\n") : ""), lang === "ar" ? "rtl" : "ltr")}><Printer className="h-4 w-4" /> PDF</Btn>
                </div>
                <div className="whitespace-pre-wrap leading-relaxed">{d.summary}</div>
                {d.questions?.length ? (
                  <ol className="mt-4 list-decimal space-y-1 ps-6">{d.questions.map((q, i) => <li key={i}>{q}</li>)}</ol>
                ) : null}
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
