import { getFile } from "./filestore";
import { pdfPageImages, pptxImages, type DocImage } from "./images";

export type { DocImage };

/**
 * Slide/page pictures of a stored document, used by the visual tutor to show
 * the original slide when the reply cites a page. The prepared images are
 * cached in memory per document so reopening a chat is instant.
 */
const cache = new Map<string, Promise<DocImage[]>>();

export function getDocImages(docId: string, type: string): Promise<DocImage[]> {
  const hit = cache.get(docId);
  if (hit) return hit;
  const p = (async () => {
    const blob = await getFile(docId).catch(() => undefined);
    if (!blob) return [];
    // "images" uploads store their prepared JPEGs as a JSON blob.
    if (blob.type === "application/json") {
      try {
        return JSON.parse(await blob.text()) as DocImage[];
      } catch {
        return [];
      }
    }
    if (type === "pptx") return pptxImages(blob);
    return pdfPageImages(blob, undefined, 60);
  })();
  cache.set(docId, p);
  p.catch(() => cache.delete(docId));
  return p;
}
