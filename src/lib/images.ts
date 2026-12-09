import { unzipSync } from "fflate";

export type DocImage = { img: string; page: number };

const toJpeg = (src: CanvasImageSource, w: number, h: number, max = 900, quality = 0.8) => {
  const s = Math.min(1, max / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * s); c.height = Math.round(h * s);
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", quality);
};

/**
 * Load an image file from the device and shrink it to a JPEG data URL.
 * Quality 0.75 keeps every word legible while shrinking the upload payload
 * (and therefore the wait) dramatically.
 */
export async function fileToJpegDataUrl(file: File, max = 1200, quality = 0.75): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const im = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
    return toJpeg(im, im.width, im.height, max, quality);
  } finally { URL.revokeObjectURL(url); }
}

/** Render each PDF page to an image (diagrams in PDFs are often split into fragments). */
export async function pdfPageImages(file: Blob, onProgress?: (i: number, n: number) => void, limit = 80): Promise<DocImage[]> {
  const pdfjs = await import("pdfjs-dist");
  const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const out: DocImage[] = [];
  const n = Math.min(pdf.numPages, limit);
  for (let i = 1; i <= n; i++) {
    onProgress?.(i, n);
    const page = await pdf.getPage(i);
    const vp = page.getViewport({ scale: 1.5 });
    const c = document.createElement("canvas");
    c.width = vp.width; c.height = vp.height;
    await page.render({ canvasContext: c.getContext("2d")!, viewport: vp, canvas: c } as never).promise;
    out.push({ img: toJpeg(c, c.width, c.height), page: i });
  }
  return out;
}

/** Pull embedded pictures from a .pptx, tagged with the slide they appear on. */
export async function pptxImages(file: Blob): Promise<DocImage[]> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  // The old binary .ppt is not a zip: no slide XML, so no pictures to pull out of it here.
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return [];
  const files = unzipSync(bytes);
  const dec = new TextDecoder();
  const seen = new Set<string>();
  const out: DocImage[] = [];
  const slides = Object.keys(files).filter((k) => /^ppt\/slides\/_rels\/slide\d+\.xml\.rels$/.test(k))
    .map((k) => ({ k, n: Number(k.match(/slide(\d+)/)![1]) })).sort((a, b) => a.n - b.n);
  for (const { k, n } of slides) {
    for (const m of dec.decode(files[k]).matchAll(/Target="\.\.\/media\/([^"]+\.(png|jpe?g|gif|bmp|webp))"/gi)) {
      const name = m[1]!;
      if (seen.has(name)) continue;
      const bytes = files[`ppt/media/${name}`];
      if (!bytes || bytes.length < 8000) continue; // skip tiny icons/bullets
      seen.add(name);
      const ext = name.split(".").pop()!.toLowerCase().replace("jpg", "jpeg");
      const url = URL.createObjectURL(new Blob([bytes], { type: `image/${ext}` }));
      try {
        const im = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
        if (im.width >= 120 && im.height >= 120) out.push({ img: toJpeg(im, im.width, im.height), page: n });
      } catch { /* unsupported image */ } finally { URL.revokeObjectURL(url); }
    }
  }
  return out;
}
