import { geminiJSON, langHint } from "./gemini";

export type OcrImage = { img: string; page: number };

/**
 * Transcribe image-based pages (scanned PDFs, whiteboard photos) with Gemini
 * Vision. Batches run 2-at-a-time in parallel so a multi-page scan takes half
 * the time instead of waiting for each batch in turn.
 */
export async function ocrImages(
  imgs: OcrImage[],
  lang: string,
  onProgress?: (done: number, total: number) => void,
  batch = 6,
): Promise<string[]> {
  const out = new Array<string>(imgs.length).fill("");
  let done = 0;

  const runChunk = async (i: number) => {
    const chunk = imgs.slice(i, i + batch);
    const parts: ({ text: string } | { inline_data: { mime_type: string; data: string } })[] = [
      {
        text:
          `These are ${chunk.length} pages/slides from a study document, in order. ` +
          `Transcribe ALL visible text from each image exactly as written (Arabic and/or English): headings, bullets, formulas (as plain text), labels and small captions. ` +
          `Preserve reading order and structure with line breaks. Do NOT describe or summarize the images — output their text only. ` +
          `Return JSON {"pages":[{"page": <the page number I gave each image>, "text": "<the transcribed text>"}]} covering every image. ${langHint(lang)}`,
      },
      ...chunk.map((im) => {
        const m = /^data:([^;]+);base64,(.*)$/.exec(im.img);
        return { inline_data: { mime_type: m?.[1] ?? "image/jpeg", data: m?.[2] ?? im.img } };
      }),
    ];
    const r = await geminiJSON<{ pages: { page: number; text: string }[] }>({ contents: [{ role: "user", parts }] });
    for (let j = 0; j < chunk.length; j++) {
      const hit = (r.pages ?? []).find((p) => p.page === chunk[j]!.page) ?? (r.pages ?? [])[j];
      out[i + j] = (hit?.text ?? "").trim();
    }
    onProgress?.(++done, imgs.length);
  };

  const starts: number[] = [];
  for (let i = 0; i < imgs.length; i += batch) starts.push(i);
  const queue = [...starts];
  const workers = Array.from({ length: Math.min(2, queue.length) }, async () => {
    while (queue.length) await runChunk(queue.shift()!);
  });
  await Promise.all(workers);
  return out;
}
