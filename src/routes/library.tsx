import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { FileText, FolderPlus, GraduationCap, Image as ImageIcon, Presentation, Printer, ScrollText, Sparkles, Trash2, Upload, Youtube } from "lucide-react";
import { Btn, ErrorNote, LiveTimer, Md, PageTitle, SpeakButton, printHtml, useSubjects } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { AUTO_EXPLAIN_KEY, docContext, uid, useDocs, writeLocal, type Doc } from "@/lib/store";
import { extractPdfPages } from "@/lib/pdf";
import { extractPptxSlides } from "@/lib/pptx";
import { fileToJpegDataUrl, pdfPageImages } from "@/lib/images";
import { ocrImages, type OcrImage } from "@/lib/ocr";
import { gemini, geminiJSON, langHint } from "@/lib/gemini";
import { meta } from "@/lib/meta";

export const Route = createFileRoute("/library")({
  head: () => meta("المكتبة — Studley AI", "ارفع ملفات PDF وروابط محاضرات يوتيوب ونظّمها في مواد ولخّصها واستخرج منها الأسئلة."),
  component: Library,
});

function Library() {
  const { tr, t, lang } = useI18n();
  const [docs, setDocs] = useDocs();
  const [yt, setYt] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [prog, setProg] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [subjects, setSubjects] = useSubjects();
  const [newSub, setNewSub] = useState("");
  const [filter, setFilter] = useState("*");
  const nav = useNavigate();
  const explain = (id: string) => {
    writeLocal(AUTO_EXPLAIN_KEY, id);
    nav({ to: "/tutor" });
  };
  const setSubject = (id: string, s: string) =>
    setDocs((p) => p.map((x) => (x.id === id ? { ...x, subject: s || undefined } : x)));
  const shown = docs.filter((d) => filter === "*" || (d.subject ?? "") === filter);


  const addPdf = async (f: File): Promise<string | null> => {
    setBusy("pdf");
    setErr(null);
    try {
      const isPpt = /\.pptx$/i.test(f.name);
      if (/\.ppt$/i.test(f.name)) throw new Error(tr("صيغة .ppt القديمة غير مدعومة — احفظ الملف كـ .pptx أو PDF ثم ارفعه.", "Old .ppt is not supported — save as .pptx or PDF."));
      let pages = isPpt ? await extractPptxSlides(f) : await extractPdfPages(f);
      if (!pages.join("").trim()) {
        // Scanned / image-only file: read the text with Gemini Vision instead.
        setProg(tr("الملف صور بدون نص قابل للنسخ — أصدّر صفحاته…", "Image-only file — rendering its pages…"));
        const imgs: OcrImage[] = await pdfPageImages(f, (i, n) => setProg(tr(`تصدير الصفحات ${i}/${n}…`, `Rendering pages ${i}/${n}…`)), 80);
        if (!imgs.length) throw new Error(tr("لا يحتوي الملف على نص قابل للاستخراج.", "The file has no extractable text."));
        setProg(tr("أقرأ النص من الصور بالذكاء الاصطناعي…", "Reading the text from images with AI…"));
        pages = await ocrImages(imgs, lang, (i, n) => setProg(tr(`قراءة الصفحات ${i}/${n}…`, `Reading pages ${i}/${n}…`)));
      }
      if (!pages.join("").trim()) throw new Error(tr("لم أستطع قراءة أي نص من الملف.", "Couldn't read any text from the file."));
      const d: Doc = { id: uid(), title: f.name.replace(/\.(pdf|pptx)$/i, ""), type: isPpt ? "pptx" : "pdf", pages, createdAt: Date.now() };
      setDocs((p) => [d, ...p]);
      import("@/lib/filestore").then((m) => m.putFile(d.id, f)).catch(() => {});
      return d.id;
    } catch (e) {
      setErr((e as Error).message);
      return null;
    } finally {
      setBusy(null);
    }
  };

  const addImages = async (files: File[]): Promise<string | null> => {
    setBusy("pdf");
    setErr(null);
    try {
      const imgs: OcrImage[] = [];
      for (let i = 0; i < files.length; i++) {
        setProg(tr(`تحضير الصورة ${i + 1} من ${files.length}…`, `Preparing image ${i + 1} of ${files.length}…`));
        imgs.push({ img: await fileToJpegDataUrl(files[i]!), page: i + 1 });
      }
      setProg(tr("أقرأ النص من الصور بالذكاء الاصطناعي…", "Reading the text from images with AI…"));
      const pages = await ocrImages(imgs, lang, (i, n) => setProg(tr(`قراءة الصور ${i}/${n}…`, `Reading images ${i}/${n}…`)));
      if (!pages.join("").trim()) throw new Error(tr("لم أستطع قراءة أي نص من الصور.", "Couldn't read any text from the images."));
      const d: Doc = {
        id: uid(),
        title: files.length > 1 ? tr(`صور مرفوعة (${files.length})`, `Uploaded images (${files.length})`) : files[0]!.name.replace(/\.[a-z0-9]+$/i, ""),
        type: "images",
        pages,
        createdAt: Date.now(),
      };
      setDocs((p) => [d, ...p]);
      // Keep the prepared slide pictures for the visual tutor / spotter album.
      import("@/lib/filestore").then((m) => m.putFile(d.id, new Blob([JSON.stringify(imgs)], { type: "application/json" }))).catch(() => {});
      return d.id;
    } catch (e) {
      setErr((e as Error).message);
      return null;
    } finally {
      setBusy(null);
      setProg("");
    }
  };

  const onFiles = async (fl: File[]) => {
    const files = Array.from(fl);
    let firstId: string | null = null;
    for (const f of files.filter((x) => !x.type.startsWith("image/"))) {
      const id = await addPdf(f);
      firstId ??= id;
    }
    const imgs = files.filter((x) => x.type.startsWith("image/"));
    if (imgs.length) firstId ??= await addImages(imgs);
    if (firstId) explain(firstId);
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
      explain(d.id);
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

  const cheat = async (d: Doc) => {
    setBusy("cheat" + d.id);
    setErr(null);
    try {
      const text = await gemini({
        system: `You are a top student writing a one-page exam-night cheat sheet. Be extremely dense and concise: no filler, no intro, no conclusion. ${langHint(lang)}`,
        contents: `From the document below, produce a ONE-PAGE cheat sheet to revise in 10 minutes, using these sections with "## " headings:\n1. Key terms & definitions (one line each)\n2. Formulas / rules / numbers to memorize\n3. Most likely exam questions (short list)\n4. Common traps and easily confused points\n5. Golden 10 facts you must not forget\nUse short bullet lines and cite pages like (p. 3).\n\n${docContext(d)}`,
      });
      printHtml(`${tr("ملخص ليلة الامتحان", "Exam-night cheat sheet")} — ${d.title}`, text, lang === "ar" ? "rtl" : "ltr");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <PageTitle title={t("library")} sub={tr("كل المعالجة تتم داخل متصفحك.", "All processing happens in your browser.")} />
      <div className="grid gap-4 md:grid-cols-2">
        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-border bg-card p-8 text-center hover:border-primary">
          <Upload className="h-8 w-8 text-primary" />
          <span className="font-semibold">{busy ? prog || t("working") : tr("ارفع ملفك (PDF أو PPTX أو صور)", "Upload a file (PDF, PPTX, or images)")}</span>
          <span className="text-sm text-muted-foreground">{tr("محاضرات، كتب، ملخصات، سلايدات، صور سبورة — والملفات المصوّرة تُقرأ بالذكاء الاصطناعي", "Lectures, books, notes, slides, whiteboard photos — scanned files are read with AI")}</span>
          <LiveTimer active={!!busy} stage={busy ? prog : undefined} />
          <input type="file" multiple accept="application/pdf,.pdf,.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation,image/*" className="hidden" disabled={!!busy} onChange={(e) => { const fs = e.target.files ? Array.from(e.target.files) : []; e.target.value = ""; if (fs.length) void onFiles(fs); }} />
        </label>
        <div className="flex flex-col gap-3 rounded-3xl border border-border bg-card p-6">
          <div className="flex items-center gap-2 font-semibold"><Youtube className="h-5 w-5 text-destructive" /> {tr("محاضرة يوتيوب", "YouTube lecture")}</div>
          <input dir="ltr" value={yt} onChange={(e) => setYt(e.target.value)} placeholder="https://www.youtube.com/watch?v=..." className="rounded-xl border border-input bg-background px-3 py-2.5" />
          <Btn disabled={!/youtu/.test(yt) || !!busy} onClick={addYt}>{busy === "yt" ? t("working") : tr("تفريغ وتلخيص", "Transcribe & summarize")}</Btn>
          <p className="text-xs text-muted-foreground">{tr("الفيديوهات العامة فقط. قد تستغرق الفيديوهات الطويلة دقيقة أو أكثر.", "Public videos only. Long videos may take a minute or more.")}</p>
        </div>
      </div>
      <ErrorNote error={err} />
      <div className="mt-6 rounded-3xl border border-border bg-card p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="font-semibold">{tr("موادي", "My subjects")}</span>
          <input
            value={newSub}
            onChange={(e) => setNewSub(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && newSub.trim()) {
                setSubjects((p) => Array.from(new Set([...p, newSub.trim()])));
                setNewSub("");
              }
            }}
            placeholder={tr("اسم مادة جديدة…", "New subject name…")}
            className="rounded-xl border border-input bg-background px-3 py-2 text-sm"
          />
          <Btn
            variant="outline"
            disabled={!newSub.trim()}
            onClick={() => {
              setSubjects((p) => Array.from(new Set([...p, newSub.trim()])));
              setNewSub("");
            }}
          >
            <FolderPlus className="h-4 w-4" /> {tr("أضف مادة", "Add subject")}
          </Btn>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {["*", ...subjects].map((s) => (
            <button key={s} onClick={() => setFilter(s)} className={`rounded-full border px-3 py-1 text-sm ${filter === s ? "border-primary bg-primary text-primary-foreground" : "border-border"}`}>
              {s === "*" ? tr("كل الملفات", "All files") : s} ({s === "*" ? docs.length : docs.filter((d) => d.subject === s).length})
            </button>
          ))}
        </div>
      </div>
      <div className="mt-6 space-y-3">
        {shown.map((d) => (
          <div key={d.id} className="rounded-2xl border border-border bg-card">
            <div className="flex flex-wrap items-center gap-3 p-4">
              <button className="flex flex-1 items-center gap-3 text-start" onClick={() => setOpen(open === d.id ? null : d.id)}>
                {d.type === "youtube" ? <Youtube className="h-5 w-5 text-destructive" /> : d.type === "pptx" ? <Presentation className="h-5 w-5 text-accent-foreground" /> : d.type === "images" ? <ImageIcon className="h-5 w-5 text-amber-500" /> : <FileText className="h-5 w-5 text-primary" />}
                <div>
                  <div className="font-semibold">{d.title}</div>
                  <div className="text-xs text-muted-foreground">{d.pages.length} {d.type === "youtube" ? tr("مقطع", "sections") : d.type === "pptx" ? tr("شريحة · PPTX", "slides · PPTX") : d.type === "images" ? tr("صورة", "images") : tr("صفحة", "pages")}</div>
                </div>
              </button>
              <select value={d.subject ?? ""} onChange={(e) => setSubject(d.id, e.target.value)} className="rounded-xl border border-input bg-background px-2 py-2 text-sm">
                <option value="">{tr("بدون مادة", "No subject")}</option>
                {subjects.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>

              <Btn variant="outline" onClick={() => explain(d.id)}><GraduationCap className="h-4 w-4" /> {tr("اشرح", "Explain")}</Btn>
              <Btn variant="outline" disabled={!!busy} onClick={() => summarize(d)}><Sparkles className="h-4 w-4" /> {busy === d.id ? t("working") : tr("لخّص", "Summarize")}</Btn>
              <Btn variant="outline" disabled={!!busy} onClick={() => cheat(d)}><ScrollText className="h-4 w-4" /> {busy === "cheat" + d.id ? t("working") : tr("ملخص ليلة الامتحان", "Cheat sheet")}</Btn>
              <Btn variant="ghost" onClick={() => confirm(tr("حذف المستند؟", "Delete document?")) && setDocs((p) => p.filter((x) => x.id !== d.id))}><Trash2 className="h-4 w-4" /></Btn>
            </div>
            {open === d.id && d.summary ? (
              <div className="border-t border-border p-4">
                <div className="mb-3 flex flex-wrap gap-2">
                  <SpeakButton text={d.summary} />
                  <Btn variant="outline" onClick={() => printHtml(d.title, d.summary + (d.questions?.length ? "\n\n" + d.questions.map((q, i) => `${i + 1}. ${q}`).join("\n") : ""), lang === "ar" ? "rtl" : "ltr")}><Printer className="h-4 w-4" /> PDF</Btn>
                </div>
                <Md text={d.summary} />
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
