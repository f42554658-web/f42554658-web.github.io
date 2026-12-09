import { uid, type Doc } from "@/lib/store";
import { extractPdfPages } from "@/lib/pdf";
import { deckKind, extractDeckSlides } from "@/lib/pptx";
import { fileToJpegDataUrl, pdfPageImages, pptxImages } from "@/lib/images";
import { ocrImages, type OcrImage } from "@/lib/ocr";

/** Everything the reader needs from the screen it runs in: language, wording, progress. */
export type IngestOpts = {
  lang: string;
  tr: (ar: string, en: string) => string;
  setProg: (text: string) => void;
};

/**
 * Turns one uploaded file into a Doc, with the same readers the library uses: PowerPoint and PDF
 * text first, plain text as it is, and Gemini Vision only when the file has no copyable text.
 * Shared so a file dropped into the chat is read exactly like one added to the library.
 */
export async function buildDoc(f: File, { lang, tr, setProg }: IngestOpts): Promise<Doc> {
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
      throw new Error(
        tr(
          "السلايدات دي صور بدون نص قابل للنسخ (صيغة .ppt قديمة). حوّلها PDF وارفعها.",
          "Those slides are images with no copyable text (old .ppt). Save the file as PDF and upload that.",
        ),
      );
    }
    // Scanned / image-only file: read the text with Gemini Vision instead.
    setProg(tr("الملف صور بدون نص قابل للنسخ — أصدّر صفحاته…", "Image-only file — rendering its pages…"));
    const imgs: OcrImage[] =
      deck === "ooxml"
        ? await pptxImages(f)
        : await pdfPageImages(f, (i, n) => setProg(tr(`تصدير الصفحات ${i}/${n}…`, `Rendering pages ${i}/${n}…`)), 80);
    if (!imgs.length) throw new Error(tr("لا يحتوي الملف على نص قابل للاستخراج.", "The file has no extractable text."));
    setProg(tr("أقرأ النص من الصور بالذكاء الاصطناعي…", "Reading the text from images with AI…"));
    pages = await ocrImages(imgs, lang, (i, n) => setProg(tr(`قراءة الصفحات ${i}/${n}…`, `Reading pages ${i}/${n}…`)));
  }
  if (!pages.join("").trim()) throw new Error(tr("لم أستطع قراءة أي نص من الملف.", "Couldn't read any text from the file."));
  const ext = f.name.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
  return { id: uid(), title: name, type: deck ? "pptx" : "pdf", pages, createdAt: Date.now(), ...(ext ? { ext } : {}) };
}

/** Keeps the original file next to the doc, so the visual view and its pictures keep working. */
export async function keepOriginal(id: string, blob: Blob): Promise<boolean> {
  try {
    const m = await import("@/lib/filestore");
    await m.putFile(id, blob);
    return true;
  } catch {
    return false;
  }
}
