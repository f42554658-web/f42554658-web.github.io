import { unzipSync, strFromU8 } from "fflate";

const decode = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

function xmlText(xml: string): string {
  const paras = xml.split(/<\/a:p>/);
  return paras
    .map((p) => Array.from(p.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)).map((m) => decode(m[1] ?? "")).join(""))
    .map((s) => s.trim())
    .filter(Boolean)
    .join("\n");
}

/** Extract one text "page" per slide (with speaker notes) from a .pptx file. */
export async function extractPptxSlides(file: File): Promise<string[]> {
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()));
  const num = (k: string) => Number(k.match(/(\d+)\.xml$/)?.[1] ?? 0);
  const slides = Object.keys(files)
    .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
    .sort((a, b) => num(a) - num(b));
  return slides.map((k) => {
    const body = xmlText(strFromU8(files[k]!));
    const rels = files[`ppt/slides/_rels/slide${num(k)}.xml.rels`];
    let notes = "";
    if (rels) {
      const m = strFromU8(rels).match(/Target="\.\.\/notesSlides\/(notesSlide\d+\.xml)"/);
      const n = m && files[`ppt/notesSlides/${m[1]}`];
      if (n) notes = xmlText(strFromU8(n)).replace(/^\d+$/m, "").trim();
    }
    return notes ? `${body}\n[Notes] ${notes}` : body;
  });
}
