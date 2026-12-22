import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, FileText, Folder, FolderDown, FolderPlus, GraduationCap, HardDriveDownload, Image as ImageIcon, Presentation, Printer, ScrollText, Sparkles, Trash2, Upload, X, Youtube } from "lucide-react";
import { Btn, ErrorNote, LiveTimer, Md, PageTitle, ReadingSize, SpeakButton, WarnNote, printHtml, useSubjects } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { AUTO_EXPLAIN_KEY, docContext, uid, useDocs, writeLocal, type Doc } from "@/lib/store";
import { extractPdfPages } from "@/lib/pdf";
import { deckKind, extractDeckSlides } from "@/lib/pptx";
import { fileToJpegDataUrl, pdfPageImages, pptxImages } from "@/lib/images";
import { ocrImages, type OcrImage } from "@/lib/ocr";
import { gemini, geminiJSON, langHint } from "@/lib/gemini";
import { importYouTube } from "@/lib/youtube";
import { humanFail } from "@/lib/fail";
import { downloadDriveFile, driveReady, driveToken, listDriveFolder, listDriveFolders, pickDriveFiles, pickDriveFolder, preloadDrive, type PickedDriveFile } from "@/lib/drive";
import { meta } from "@/lib/meta";

export const Route = createFileRoute("/library")({
  head: () => meta("المكتبة — Studley AI", "ارفع ملفات PDF وPowerPoint وروابط محاضرات يوتيوب ونظّمها في مواد ولخّصها واستخرج منها الأسئلة."),
  component: Library,
});

function Library() {
  const { tr, t, lang } = useI18n();
  const [docs, setDocs] = useDocs();
  const [yt, setYt] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [prog, setProg] = useState("");
  const [err, setErr] = useState<string | null>(null);
  /** Saved, but not completely: the text is there, the original file is not. */
  const [warn, setWarn] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [subjects, setSubjects] = useSubjects();
  const [newSub, setNewSub] = useState("");
  const [note, setNote] = useState<string | null>(null);
  // Our own folder browser: the Google folder picker will not enable its Select
  // button for folders, so folders are browsed in-app instead.
  const [folderOpen, setFolderOpen] = useState(false);
  const [folderPath, setFolderPath] = useState<{ id: string; name: string }[]>([{ id: "root", name: "Drive" }]);
  const [folderItems, setFolderItems] = useState<{ id: string; name: string }[] | null>(null);
  const [folderCounts, setFolderCounts] = useState<{ files: number; have: number } | null>(null);
  const [folderToken, setFolderToken] = useState<string | null>(null);
  // Load Google's scripts while he is still reading the page, so tapping the
  // button opens the sign-in popup instead of stalling.
  useEffect(() => {
    preloadDrive();
  }, []);
  // On phones the result of an upload or a Drive import can land below the fold,
  // so bring the action area (progress, error, success) back into view instead of
  // leaving him to scroll and find it.
  const actionRef = useRef<HTMLDivElement | null>(null);
  const reveal = (focus = false) => {
    const el = actionRef.current;
    if (!el) return;
    el.scrollIntoView({ block: "start", behavior: "smooth" });
    if (focus) window.setTimeout(() => el.focus({ preventScroll: true }), 400);
  };
  const [filter, setFilter] = useState("*");
  const nav = useNavigate();
  const explain = (id: string) => {
    writeLocal(AUTO_EXPLAIN_KEY, id);
    nav({ to: "/tutor" });
  };
  const setSubject = (id: string, s: string) =>
    setDocs((p) => p.map((x) => (x.id === id ? { ...x, subject: s || undefined } : x)));
  const shown = docs.filter((d) => filter === "*" || (d.subject ?? "") === filter);

  /**
   * Under each subject, sections and lectures sit apart so the two never read as one pile, and a
   * file with no marker goes to its own small group instead of being forced into either.
   */
  const grouped = useMemo(() => {
    const bySubject = new Map<string, Doc[]>();
    for (const d of shown) {
      const k = (d.subject ?? "").trim();
      bySubject.set(k, [...(bySubject.get(k) ?? []), d]);
    }
    const kindOf = (d: Doc) => (d.section?.kind === "sec" ? "sec" : d.section?.kind === "lec" ? "lec" : "none");
    return [...bySubject.entries()].map(([sub, list]) => {
      const groups = [
        { key: "sec", label: tr("سكشنات", "Sections"), items: list.filter((d) => kindOf(d) === "sec") },
        { key: "lec", label: tr("محاضرات", "Lectures"), items: list.filter((d) => kindOf(d) === "lec") },
        { key: "none", label: tr("غير محدد", "Not marked"), items: list.filter((d) => kindOf(d) === "none") },
      ].filter((g) => g.items.length);
      return { key: `${sub || "none"}`, sub, label: sub || tr("بدون مادة", "No subject"), groups };
    });
  }, [shown, tr]);

  const recentDocs = useMemo(() => {
    const dated: Doc[] = [];
    const undated: Doc[] = [];
    for (const d of shown) {
      if (typeof d.createdAt === "number" && Number.isFinite(d.createdAt) && d.createdAt > 0) dated.push(d);
      else undated.push(d);
    }
    dated.sort((a, b) => b.createdAt - a.createdAt);
    // Keep older files without an add date visible, in the library's existing order.
    return [...dated, ...undated];
  }, [shown]);
  const [showAllRecent, setShowAllRecent] = useState(false);

  /** Turns one file into a Doc: PDF/PowerPoint text, plain text, or AI reading for images. */
  const buildDoc = async (f: File): Promise<Doc> => {
    const name = f.name.replace(/\.[a-z0-9]+$/i, "");
    if (f.type.startsWith("image/")) {
      setProg(tr("أحضّر الصورة…", "Preparing the image…"));
      const imgs: OcrImage[] = [{ img: await fileToJpegDataUrl(f), page: 1 }];
      setProg(tr("أقرأ النص من الصورة بالذكاء الاصطناعي…", "Reading the text from the image with AI…"));
      const pages = await ocrImages(imgs, lang, (i, n) => setProg(tr(`قراءة الصور ${i}/${n}…`, `Reading images ${i}/${n}…`)));
      if (!pages.join("").trim()) throw new Error(tr("لم أستطع قراءة أي نص من الصورة.", "Couldn't read any text from the image."));
      return { id: uid(), title: name, type: "images", pages, createdAt: Date.now() };
    }
    if (/\.(txt|md)$/i.test(f.name) || f.type.startsWith("text/")) {
      const text = await f.text();
      if (!text.trim()) throw new Error(tr("الملف فاضي.", "The file is empty."));
      return { id: uid(), title: name, type: "text", pages: [text], createdAt: Date.now() };
    }
    const deck = deckKind(f.name);
    if (deck) setProg(tr("أقرأ السلايدات…", "Reading the slides…"));
    let pages = deck ? await extractDeckSlides(f) : await extractPdfPages(f);
    if (!pages.join("").trim()) {
      if (deck === "legacy") {
        throw new Error(tr(
          "السلايدات دي صور بدون نص قابل للنسخ (صيغة .ppt قديمة). حوّلها PDF وارفعها.",
          "Those slides are images with no copyable text (old .ppt). Save the file as PDF and upload that.",
        ));
      }
      // Scanned / image-only file: read the text with Gemini Vision instead.
      setProg(tr("الملف صور بدون نص قابل للنسخ — أصدّر صفحاته…", "Image-only file — rendering its pages…"));
      const imgs: OcrImage[] = deck === "ooxml"
        ? await pptxImages(f)
        : await pdfPageImages(f, (i, n) => setProg(tr(`تصدير الصفحات ${i}/${n}…`, `Rendering pages ${i}/${n}…`)), 80);
      if (!imgs.length) throw new Error(tr("لا يحتوي الملف على نص قابل للاستخراج.", "The file has no extractable text."));
      setProg(tr("أقرأ النص من الصور بالذكاء الاصطناعي…", "Reading the text from images with AI…"));
      pages = await ocrImages(imgs, lang, (i, n) => setProg(tr(`قراءة الصفحات ${i}/${n}…`, `Reading pages ${i}/${n}…`)));
    }
    if (!pages.join("").trim()) throw new Error(tr("لم أستطع قراءة أي نص من الملف.", "Couldn't read any text from the file."));
    const ext = f.name.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
    return { id: uid(), title: name, type: deck ? "pptx" : "pdf", pages, createdAt: Date.now(), ...(ext ? { ext } : {}) };
  };

  /**
   * Keeps the original file next to the doc. If the device refuses it, say so:
   * the text still works, but the visual view and the images will not.
   */
  const keepOriginal = async (id: string, blob: Blob) => {
    try {
      const m = await import("@/lib/filestore");
      await m.putFile(id, blob);
    } catch {
      setWarn(
        tr(
          "اتحفظ النص، لكن نسخة الملف الأصلي مش اتخزنت على الجهاز (المساحة غالباً مليانة). هتقدر تذاكر من النص، لكن العرض المرئي والصور مش هيشتغلوا على الملف ده.",
          "The text was saved, but the original file could not be stored on this device (storage is probably full). You can still study from the text, but the visual view and the images will not work for this file.",
        ),
      );
    }
  };

  const addPdf = async (f: File): Promise<string | null> => {
    setBusy("pdf");
    setErr(null);
    setWarn(null);
    try {
      const d = await buildDoc(f);
      setDocs((p) => [d, ...p]);
      await keepOriginal(d.id, f);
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
    setWarn(null);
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
      await keepOriginal(d.id, new Blob([JSON.stringify(imgs)], { type: "application/json" }));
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
    reveal();
    const files = Array.from(fl);
    let firstId: string | null = null;
    for (const f of files.filter((x) => !x.type.startsWith("image/"))) {
      const id = await addPdf(f);
      firstId ??= id;
    }
    const imgs = files.filter((x) => x.type.startsWith("image/"));
    if (imgs.length) firstId ??= await addImages(imgs);
    reveal(true);
    if (firstId) explain(firstId);
  };

  /** Files an imported doc under the best matching subject, using the AI when a key is set. */
  const autoSubject = async (title: string, pages: string[]): Promise<string | undefined> => {
    const sample = pages.join("\n").slice(0, 4000).trim();
    if (sample) {
      try {
        const r = await geminiJSON<{ subject?: string }>({
          system: "You file study files under the right subject. Answer with JSON only.",
          contents: `File title: ${title}\nKnown subjects: ${subjects.length ? subjects.join(" | ") : "(none yet)"}\n\nFirst part of the file:\n${sample}\n\nReturn JSON {"subject": string}. Pick the best match from the known subjects with exactly the same spelling; if nothing fits, write a short new subject name in the file's own language, at most 3 words.`,
        });
        const got = (r.subject ?? "").trim();
        if (got) return subjects.find((s) => s.toLowerCase() === got.toLowerCase()) ?? got;
      } catch {
        /* no AI key or a bad reply: fall back to the file name */
      }
    }
    const lower = title.toLowerCase();
    return subjects.find((s) => s.trim() !== "" && lower.includes(s.toLowerCase()));
  };

  const importPicked = async (picked: PickedDriveFile[], token: string) => {
    const fresh: string[] = [];
    let ok = 0;
    let failed = 0;
    let skipped = 0;
    // Nothing lands twice: the Drive file id is the identity, and a file name we
    // already hold is the second guard for the same lecture arriving another way.
    const seenIds = new Set(docs.map((d) => d.driveId).filter((v): v is string => !!v));
    const seenNames = new Set(docs.map((d) => d.title.trim().toLowerCase()));
    for (let i = 0; i < picked.length; i++) {
      const f = picked[i]!;
      if (seenIds.has(f.id)) {
        skipped++;
        setProg(tr(`تخطيت «${f.name}» — عندك بالفعل (${i + 1} من ${picked.length})`, `Skipped "${f.name}" — already in your library (${i + 1} of ${picked.length})`));
        continue;
      }
      setProg(tr(`أستورد ${i + 1} من ${picked.length}: ${f.name}`, `Importing ${i + 1} of ${picked.length}: ${f.name}`));
      try {
        const { blob, name } = await downloadDriveFile(f, token);
        const file = new File([blob], name, { type: blob.type || f.mimeType });
        const d = await buildDoc(file);
        const nameKey = d.title.trim().toLowerCase();
        if (seenNames.has(nameKey)) {
          skipped++;
          continue;
        }
        const subject = await autoSubject(d.title, d.pages);
        if (subject && !subjects.includes(subject) && !fresh.includes(subject)) fresh.push(subject);
        seenIds.add(f.id);
        seenNames.add(nameKey);
        setDocs((p) => [{ ...d, subject, driveId: f.id }, ...p]);
        await keepOriginal(d.id, file);
        ok++;
      } catch (e) {
        failed++;
        setErr(tr(`تعذّر استيراد «${f.name}»: ${(e as Error).message}`, `Couldn't import "${f.name}": ${(e as Error).message}`));
      }
    }
    if (fresh.length) setSubjects((p) => Array.from(new Set([...p, ...fresh])));
    if (ok || skipped)
      setNote(
        failed
          ? tr(`تم استيراد ${ok} من ${picked.length} ملف${skipped ? `، وتخطيت ${skipped} عندك بالفعل` : ""}.`, `Imported ${ok} of ${picked.length} files${skipped ? `, skipped ${skipped} you already had` : ""}.`)
          : skipped && !ok
            ? tr(`كل الملفات دي عندك بالفعل — تخطيت ${skipped} ملف.`, `You already have all of these — skipped ${skipped} file${skipped > 1 ? "s" : ""}.`)
            : skipped
              ? tr(`تم استيراد ${ok} ملف جديد، وتخطيت ${skipped} عندك بالفعل.`, `Imported ${ok} new file${ok > 1 ? "s" : ""} and skipped ${skipped} you already had.`)
              : tr(`تم استيراد ${ok} ملف وتصنيفه تحت مادته.`, `Imported ${ok} file${ok > 1 ? "s" : ""} and filed them under their subjects.`),
      );
  };

  // The folder sheet takes the whole screen, so the app's bottom bar goes away
  // while it is open and comes back when it closes.
  useEffect(() => {
    document.body.classList.toggle("folder-sheet-open", folderOpen);
    return () => document.body.classList.remove("folder-sheet-open");
  }, [folderOpen]);

  const loadFolder = async (token: string, id: string) => {
    setFolderItems(null);
    setFolderCounts(null);
    try {
      // Subfolders to browse, plus a count of the importable files already in
      // here, so a folder with files and no subfolders still makes sense.
      const [subs, files] = await Promise.all([listDriveFolders(token, id), listDriveFolder(token, id)]);
      const ids = new Set(docs.map((d) => d.driveId).filter((v): v is string => !!v));
      const names = new Set(docs.map((d) => d.title.trim().toLowerCase()));
      const have = files.filter((f) => ids.has(f.id) || names.has(f.name.trim().toLowerCase())).length;
      setFolderItems(subs);
      setFolderCounts({ files: files.length, have });
    } catch (e) {
      setFolderItems([]);
      setFolderCounts({ files: 0, have: 0 });
      setErr(driveError((e as Error).message, tr));
    }
  };

  const openFolders = async () => {
    setErr(null);
    setNote(null);
    reveal();
    try {
      if (!driveReady()) {
        preloadDrive();
        throw new Error("not-ready");
      }
      setProg(tr("أفتح حساب جوجل…", "Opening your Google account…"));
      const token = await driveToken();
      setFolderToken(token);
      setFolderPath([{ id: "root", name: tr("درايفي", "My Drive") }]);
      setFolderOpen(true);
      setProg("");
      await loadFolder(token, "root");
    } catch (e) {
      setErr(driveError((e as Error).message, tr));
    } finally {
      setProg("");
    }
  };

  const importFolderNow = async () => {
    const token = folderToken;
    const cur = folderPath[folderPath.length - 1];
    if (!token || !cur) return;
    setFolderOpen(false);
    setBusy("drive");
    setErr(null);
    setNote(null);
    reveal();
    try {
      setProg(tr(`بقرأ محتويات «${cur.name}»…`, `Reading "${cur.name}"…`));
      const picked = await listDriveFolder(token, cur.id);
      if (!picked.length) throw new Error("folder-empty-now");
      await importPicked(picked, token);
    } catch (e) {
      setErr(driveError((e as Error).message, tr));
    } finally {
      setBusy(null);
      setProg("");
      reveal(true);
    }
  };

  const importFromDrive = async (mode: "files" | "folder") => {
    setBusy("drive");
    setErr(null);
    setNote(null);
    reveal();
    try {
      setProg(tr("أفتح حساب جوجل…", "Opening your Google account…"));
      if (!driveReady()) {
        // Scripts are still loading: ask for a second tap rather than opening an
        // embedded sign-in frame that cannot complete.
        preloadDrive();
        throw new Error("not-ready");
      }
      const token = await driveToken();
      let picked: PickedDriveFile[];
      if (mode === "folder") {
        setProg(tr("أفتح نافذة اختيار المجلد…", "Opening the folder picker…"));
        const folder = await pickDriveFolder(token, lang);
        if (!folder) return;
        setProg(tr(`بقرأ محتويات «${folder.name}»…`, `Reading "${folder.name}"…`));
        picked = await listDriveFolder(token, folder.id);
        if (!picked.length) throw new Error("folder-empty-now");
      } else {
        setProg(tr("أفتح نافذة اختيار ملفات درايف…", "Opening the Drive picker…"));
        picked = await pickDriveFiles(token, lang);
      }
      if (!picked.length) return;
      await importPicked(picked, token);
    } catch (e) {
      setErr(driveError((e as Error).message, tr));
    } finally {
      setBusy(null);
      setProg("");
      reveal(true);
    }
  };

  const addYt = async () => {
    setBusy("yt");
    setErr(null);
    try {
      const d = await importYouTube(yt, lang);
      setDocs((p) => [d, ...p]);
      setYt("");
      explain(d.id);
    } catch (e) {
      setErr(humanFail((e as Error).message, lang));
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
        contents: `Write a deep study summary a student can revise from without reopening the document. Use "## " headings and short bullets, and cite the page after each claim like (p. 3). Write these sections in this order:\n## الخلاصة في خمس سطور — the whole document in five dense lines.\n## المفاهيم والتعريفات — every key term with a precise one-line definition, no vague wording.\n## كيف بيشتغل — the mechanisms, processes and cause to effect chains, step by step and in order.\n## المقارنات — a markdown table of the comparisons, classifications or differences the material draws.\n## الأرقام والقواعد — every number, formula, threshold and rule worth memorizing, each with its page.\n## فخاخ الامتحان — the points students confuse, and the correct reading of each.\n## أسئلة على مستوى الامتحان — 10 numbered questions: 4 recall, 4 application (a short case or a number to work through), 2 analysis or compare. Put the answer on one line under each question.\nNever add anything that is not in the document. If a section has no material, write "لا يوجد في الملف" under it. ${langHint(lang)}\n\n${docContext(d)}`,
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

  const rowOf = (d: Doc) => (
          <div key={d.id} className="rounded-2xl border border-border bg-card">
            <div className="flex flex-wrap items-center gap-3 p-4">
              <button className="flex w-full items-center gap-3 text-start sm:w-auto sm:flex-1" onClick={() => setOpen(open === d.id ? null : d.id)}>
                {d.type === "youtube" ? <Youtube className="h-5 w-5 text-destructive" /> : d.type === "pptx" ? <Presentation className="h-5 w-5 text-accent-foreground" /> : d.type === "images" ? <ImageIcon className="h-5 w-5 text-amber-500" /> : <FileText className="h-5 w-5 text-primary" />}
                <div className="min-w-0">
                  <div className="break-words font-semibold">{d.title}</div>
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                    <span>{d.pages.length} {d.type === "youtube" ? tr("مقطع", "sections") : d.type === "pptx" ? `${tr("شريحة", "slides")} · ${(d.ext ?? "pptx").toUpperCase()}` : d.type === "images" ? tr("صورة", "images") : tr("صفحة", "pages")}</span>
                    {d.section ? <span className="rounded-full bg-secondary px-2 py-0.5 text-secondary-foreground">{d.section.label}</span> : null}
                  </div>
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
                  <ReadingSize />
                  <Btn variant="outline" onClick={() => printHtml(d.title, d.summary + (d.questions?.length ? "\n\n" + d.questions.map((q, i) => `${i + 1}. ${q}`).join("\n") : ""), lang === "ar" ? "rtl" : "ltr")}><Printer className="h-4 w-4" /> PDF</Btn>
                </div>
                <Md text={d.summary} />
                {d.questions?.length ? (
                  <ol className="mt-4 list-decimal space-y-1 ps-6" style={{ fontSize: "var(--reading-size, 1.05rem)" }}>{d.questions.map((q, i) => <li key={i}>{q}</li>)}</ol>
                ) : null}
              </div>
            ) : null}
          </div>
  );

  return (
    <div>
      <PageTitle title={t("library")} sub={tr("كل المعالجة تتم داخل متصفحك، وكل محاضرة فتحتها محفوظة على جهازك وتفتح من غير نت.", "All processing happens in your browser, and every lecture you opened is saved on this device and opens without a network.")} />
      <div ref={actionRef} tabIndex={-1} className="scroll-mt-24 outline-none">
      <div className="grid gap-4 md:grid-cols-2">
        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-border bg-card p-8 text-center hover:border-primary">
          <Upload className="h-8 w-8 text-primary" />
          <span className="font-semibold">{busy ? prog || t("working") : tr("ارفع ملفك (PDF أو PowerPoint أو صور)", "Upload a file (PDF, PowerPoint, or images)")}</span>
          <span className="text-sm text-muted-foreground">{tr("محاضرات، كتب، ملخصات، سلايدات، صور سبورة — والملفات المصوّرة تُقرأ بالذكاء الاصطناعي", "Lectures, books, notes, slides, whiteboard photos — scanned files are read with AI")}</span>
          <LiveTimer active={!!busy} stage={busy ? prog : undefined} />
          <input type="file" multiple accept="application/pdf,.pdf,.pptx,.pptm,.ppsx,.ppsm,.potx,.ppt,.pps,.pot,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-powerpoint,image/*" className="hidden" disabled={!!busy} onChange={(e) => { const fs = e.target.files ? Array.from(e.target.files) : []; e.target.value = ""; if (fs.length) void onFiles(fs); }} />
        </label>
        <div className="flex flex-col gap-3 rounded-3xl border border-border bg-card p-6">
          <div className="flex items-center gap-2 font-semibold"><Youtube className="h-5 w-5 text-destructive" /> {tr("محاضرة يوتيوب", "YouTube lecture")}</div>
          <input dir="ltr" value={yt} onChange={(e) => setYt(e.target.value)} placeholder="https://www.youtube.com/watch?v=..." className="rounded-xl border border-input bg-background px-3 py-2.5" />
          <Btn disabled={!/youtu/.test(yt) || !!busy} onClick={addYt}>{busy === "yt" ? t("working") : tr("تفريغ وتلخيص", "Transcribe & summarize")}</Btn>
          <p className="text-xs text-muted-foreground">{tr("الفيديوهات العامة فقط. قد تستغرق الفيديوهات الطويلة دقيقة أو أكثر.", "Public videos only. Long videos may take a minute or more.")}</p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-4 rounded-3xl border border-border bg-card p-6">
        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-accent">
          <HardDriveDownload className="h-6 w-6 text-accent-foreground" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{tr("استيراد من Google Drive", "Import from Google Drive")}</div>
          <div className="text-sm text-muted-foreground">
            {tr("استورد ملفات محاضراتك من درايف: مجلد كامل بكل اللي جوّاه (ومجلداته الفرعية)، أو ملفات مختارة. كل ملف بيتضاف لمادته تلقائياً.", "Import your lecture files from Drive: a whole folder with everything inside it (subfolders too), or files you pick. Each file is filed under its subject automatically.")}
          </div>
          {busy === "drive" && prog ? <div className="mt-1 text-xs font-semibold text-primary">{prog}</div> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <Btn disabled={!!busy} onClick={() => void openFolders()}>
            <FolderDown className="h-4 w-4" /> {busy === "drive" ? t("working") : tr("استيراد مجلد من درايف", "Import a Drive folder")}
          </Btn>
          <Btn disabled={!!busy} onClick={() => void importFromDrive("files")}>
            <HardDriveDownload className="h-4 w-4" /> {busy === "drive" ? t("working") : tr("استيراد ملفات", "Import files")}
          </Btn>
        </div>
      </div>
      <p className="mt-2 px-1 text-xs text-muted-foreground">
        {tr("تدخل بحساب جوجل مرة واحدة وتوافق على صلاحية قراءة درايف (Read-only) عشان نقدر نقرأ المجلد كامل. إحنا مش بنرفع ولا بنعدّل ولا بنمسح أي حاجة في درايف — قراءة بس.", "You sign in to Google once and allow read-only Drive access so a whole folder can be read. Nothing in your Drive is ever uploaded, changed or deleted — read only.")}
      </p>
      {folderOpen ? (
        <div className="fixed inset-0 z-[60] flex items-stretch justify-center bg-black/40 sm:items-center sm:p-6" dir="rtl">
          <div className="flex h-[100dvh] max-h-[100dvh] w-full flex-col overflow-hidden bg-card sm:h-auto sm:max-h-[85vh] sm:max-w-lg sm:rounded-3xl sm:border sm:border-border">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border p-4">
              <div className="truncate font-semibold">{tr("اختار مجلد من درايف", "Pick a Drive folder")}</div>
              <button onClick={() => setFolderOpen(false)} className="rounded-full p-2 hover:bg-accent" aria-label={tr("إغلاق", "Close")}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border px-3 py-2 text-xs text-muted-foreground">
              {folderPath.map((f, i) => (
                <button
                  key={f.id}
                  onClick={() => {
                    setFolderPath(folderPath.slice(0, i + 1));
                    if (folderToken) void loadFolder(folderToken, f.id);
                  }}
                  className="shrink-0 rounded-lg px-2 py-1 hover:bg-accent"
                >
                  {f.name}
                  {i < folderPath.length - 1 ? " /" : ""}
                </button>
              ))}
            </div>
            {/* The action lives at the top: nothing at the bottom of a phone screen
                can be relied on, and this button must always be reachable. */}
            <div className="shrink-0 border-b border-border p-3">
              <Btn className="w-full" disabled={!folderToken || folderCounts?.files === 0} onClick={() => void importFolderNow()}>
                <FolderDown className="h-4 w-4" />
                {folderCounts && folderCounts.files > 0
                  ? tr(`استيراد المجلد ده (${folderCounts.files} ملف)`, `Import this folder (${folderCounts.files} file${folderCounts.files === 1 ? "" : "s"})`)
                  : tr("استيراد المجلد ده", "Import this folder")}
              </Btn>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
                <span className="truncate">{folderPath[folderPath.length - 1]?.name}</span>
                <span>
                  {folderCounts === null
                    ? tr("بعدّ الملفات…", "Counting files…")
                    : folderCounts.files === 0
                      ? tr("مفيش ملفات هنا", "No files here")
                      : folderCounts.have
                        ? tr(`${folderCounts.have} عندك بالفعل`, `${folderCounts.have} already yours`)
                        : tr("كله جديد", "All new")}
                </span>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 pb-[calc(1rem+env(safe-area-inset-bottom))]">
              {folderItems === null ? (
                <div className="p-6 text-center text-sm text-muted-foreground">{tr("بجيب المجلدات…", "Loading folders…")}</div>
              ) : folderItems.length === 0 ? (
                <div className="p-6 text-center text-sm text-muted-foreground">
                  {folderCounts && folderCounts.files > 0
                    ? tr("مفيش مجلدات فرعية هنا — الملفات اللي فوق جاهزة للاستيراد.", "No subfolders here — the files above are ready to import.")
                    : tr("المجلد ده فاضي.", "This folder is empty.")}
                </div>
              ) : (
                folderItems.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => {
                      setFolderPath([...folderPath, f]);
                      if (folderToken) void loadFolder(folderToken, f.id);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-3 text-right hover:bg-accent"
                  >
                    <Folder className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="truncate">{f.name}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      ) : null}
      <ErrorNote error={err} />
      <WarnNote warn={warn} />
      {note ? (
        <div className="mt-3 flex items-center gap-2 rounded-2xl border border-border bg-accent p-3 text-sm text-accent-foreground">
          <CheckCircle2 className="h-4 w-4 shrink-0" /> {note}
        </div>
      ) : null}
      </div>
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
      <div className="mt-6 rounded-3xl border border-border bg-card p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold">{tr("المضاف مؤخرًا", "Recently added")}</h2>
            <p className="text-xs text-muted-foreground">{tr("أحدث ملفاتك أولاً", "Your newest files first")}</p>
          </div>
          {recentDocs.length > 5 ? (
            <button type="button" onClick={() => setShowAllRecent((v) => !v)} className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-primary hover:bg-muted">
              {showAllRecent ? tr("عرض أقل", "Show less") : tr("شوف الكل", "See all")}
            </button>
          ) : null}
        </div>
        {recentDocs.length ? (
          <div className="space-y-2">
            {(showAllRecent ? recentDocs : recentDocs.slice(0, 5)).map((d) => {
              const kind = d.section?.kind === "sec" ? tr("سكشن", "Section") : d.section?.kind === "lec" ? tr("محاضرة", "Lecture") : tr("غير محدد", "Unmarked");
              return (
                <div key={d.id} className="flex min-w-0 items-center gap-2 rounded-xl border border-border/70 bg-background px-3 py-2.5">
                  {d.type === "youtube" ? <Youtube className="h-4 w-4 shrink-0 text-destructive" /> : d.type === "pptx" ? <Presentation className="h-4 w-4 shrink-0 text-accent-foreground" /> : <FileText className="h-4 w-4 shrink-0 text-primary" />}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold" dir="auto">{d.title}</div>
                    <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                      <span className="max-w-[42vw] truncate" dir="auto">{d.subject?.trim() || tr("بدون مادة", "No subject")}</span>
                      <span aria-hidden="true">·</span>
                      <span>{kind}</span>
                    </div>
                  </div>
                  <span className="shrink-0 text-[11px] text-muted-foreground" dir="auto">{typeof d.createdAt === "number" && Number.isFinite(d.createdAt) && d.createdAt > 0 ? relativeAddedAt(d.createdAt, lang) : tr("قديم", "Older")}</span>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">{tr("لسه مفيش ملفات في المكتبة.", "No files in the library yet.")}</p>
        )}
      </div>
      <div className="mt-6 space-y-3">
        {grouped.map((sub) => (
          <div key={sub.key} className="space-y-3">
            <div className="flex items-center gap-2 px-1 pt-1">
              <span className="font-display text-base font-bold">{sub.label}</span>
              <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] text-secondary-foreground">{sub.groups.reduce((n, g) => n + g.items.length, 0)}</span>
            </div>
            {sub.groups.map((g) => (
              <div key={g.key} className="space-y-2">
                <div className="flex items-center gap-2 ps-2">
                  <span className="text-xs font-semibold text-muted-foreground">{g.label}</span>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{g.items.length}</span>
                </div>
                {g.items.map((d) => rowOf(d))}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function relativeAddedAt(timestamp: number, lang: string): string {
  const now = Date.now();
  const then = new Date(timestamp);
  if (!Number.isFinite(then.getTime()) || timestamp > now) return lang === "ar" ? "تمت الإضافة" : "Added";
  if (lang === "ar") {
    const today = new Date(now);
    const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
    const startThen = new Date(then.getFullYear(), then.getMonth(), then.getDate()).getTime();
    const dayDiff = Math.round((startToday - startThen) / 86400000);
    if (dayDiff === 0) return "النهارده";
    if (dayDiff === 1) return "امبارح";
    if (dayDiff === 2) return "من يومين";
    if (dayDiff > 2 && dayDiff < 7) return `من ${new Intl.NumberFormat("ar-EG").format(dayDiff)} أيام`;
  }
  const seconds = (timestamp - now) / 1000;
  const unit: Intl.RelativeTimeFormatUnit = Math.abs(seconds) < 3600 ? "minute" : Math.abs(seconds) < 86400 ? "hour" : Math.abs(seconds) < 7 * 86400 ? "day" : Math.abs(seconds) < 30 * 86400 ? "week" : Math.abs(seconds) < 365 * 86400 ? "month" : "year";
  const divisor = unit === "minute" ? 60 : unit === "hour" ? 3600 : unit === "day" ? 86400 : unit === "week" ? 7 * 86400 : unit === "month" ? 30 * 86400 : 365 * 86400;
  return new Intl.RelativeTimeFormat(lang === "ar" ? "ar-EG" : "en", { numeric: "auto" }).format(Math.round(seconds / divisor), unit);
}

/** Turns Drive/Google error codes into something the user can act on. */
function driveError(msg: string, tr: (ar: string, en: string) => string): string | null {
  if (msg === "cancelled") return null;
  if (msg === "not-ready")
    return tr("جوجل لسه بتحمّل. استنى ثانية واضغط الزر تاني.", "Google is still loading. Wait a second and tap the button again.");
  if (msg === "popup-blocked" || msg === "signin-timeout")
    return tr("المتصفح منع نافذة تسجيل الدخول. اسمح بالنوافذ المنبثقة لهذا الموقع واضغط الزر تاني.", "The browser blocked the sign-in window. Allow popups for this site and tap the button again.");
  if (msg === "picker-unavailable")
    return tr("تعذّر تحميل أداة اختيار ملفات درايف. تأكد من اتصال الإنترنت وأعد المحاولة.", "Couldn't load the Drive file picker. Check your connection and try again.");
  if (msg === "gis-unavailable" || msg === "script failed")
    return tr("تعذّر تحميل تسجيل دخول جوجل. أوقف مانع الإعلانات أو أي إضافة تحجب جوجل ثم أعد المحاولة.", "Couldn't load Google sign-in. Turn off any ad or script blocker and try again.");
  if (msg === "scope-missing")
    return tr(
      "لازم توافق على صلاحية قراءة درايف عشان نستورد مجلد كامل. جرّب تاني واختار «السماح» (Allow) في شاشة جوجل.",
      "You need to allow read-only Drive access so a whole folder can be imported. Try again and choose Allow on the Google screen.",
    );
  if (msg === "folder-empty-now")
    return tr(
      "المجلد اللي اخترته مفيهوش ملفات نقدر نستوردها (PDF أو Word أو PowerPoint أو صور أو نصوص).",
      "That folder has no files we can import (PDF, Word, PowerPoint, images or text).",
    );
  if (msg === "folder-empty")
    return tr(
      "جوجل مش سامحة للتطبيق يقرأ الملفات اللي جوّه المجلد. اختار الملفات نفسها من النافذة — تقدر تختار أكتر من ملف مرة واحدة.",
      "Google isn't letting the app read the files inside that folder. Pick the files themselves instead — you can select several at once.",
    );
  if (/^40[34]:/.test(msg))
    return tr(
      "تعذّر قراءة الملف من درايف. جرّب مرة تانية، ولو فضلت المشكلة ارفع الملف من زر «ارفع ملف» فوق.",
      "Couldn't read that file from Drive. Try again, and if it keeps failing upload it with the upload button above.",
    );
  if (/origin|referer|referrer|api key|not allowed|invalid_client|idpiframe/i.test(msg))
    return tr("جوجل رفضت الطلب من هذا العنوان. أبلغني لأضبط إعدادات جوجل.", "Google refused the request from this address. Tell me so I can fix the Google settings.");
  return msg;
}
