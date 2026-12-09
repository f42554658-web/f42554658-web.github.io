/**
 * Real pictures for explanations, from open sources only.
 *
 * Wikipedia (Arabic first) and Wikimedia Commons. Every picture carries the
 * page it came from, its author and its licence, and a picture that does not
 * clearly match the topic is never shown: a wrong anatomy picture is worse
 * than no picture at all.
 */

export type Figure = {
  /** The picture to display (a ~1200px thumbnail, never the raw original). */
  url: string;
  /** The page the picture lives on, so the student can check it himself. */
  page: string;
  title: string;
  author: string;
  license: string;
  licenseUrl?: string;
  /** «ويكيميديا كومنز» / «ويكيبيديا العربية». */
  sourceName: string;
};

/**
 * The line the tutor writes when a picture would help: [[صورة: وصف | english term]]
 * Models vary: one or two brackets, a full-width colon, "الصورة" or "figure" instead
 * of "صورة". All of those are the same instruction to us.
 */
const MARK = /\[{1,2}\s*(?:الصورة|صورة|image|figure)\s*[:：]\s*([^\]|]*)(?:\|([^\]]*))?\]{1,2}/i;
const MARK_ALL = /\[{1,2}\s*(?:الصورة|صورة|image|figure)\s*[:：][^\]]*\]{1,2}/gi;
const MARK_TAIL = /\[{1,2}\s*(?:الصورة|صورة|image|figure)\s*[:：][^\]]*$/i;

export function parseFigure(text: string): { ar?: string; en?: string } | null {
  const m = MARK.exec(text);
  if (!m) return null;
  let ar = (m[1] ?? "").trim();
  let en = (m[2] ?? "").trim();
  // A model that only wrote one slot, in English, still gives us a usable search term.
  if (!en && ar && /[a-z]{3,}/i.test(ar) && !/[\u0600-\u06FF]/.test(ar)) {
    en = ar;
    ar = "";
  }
  if (!ar && !en) return null;
  return { ...(ar ? { ar } : {}), ...(en ? { en } : {}) };
}

const PAGE_ONLY = /^(?:صفحة|ص)\s*(\d{1,3})$/;

/** A marker the app itself wrote to point at one page of his own file. */
export function markerPage(mk: { ar?: string; en?: string }): number | undefined {
  const m = PAGE_ONLY.exec((mk.ar ?? "").trim());
  return m ? Number(m[1] ?? "") : undefined;
}

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const toNumber = (raw: string) => Number([...raw].map((d) => (AR_DIGITS.includes(d) ? String(AR_DIGITS.indexOf(d)) : d)).join(""));

/** Pages the answer cites, in order of first mention. «شخص 3» is not a page citation. */
export function citedPages(text: string): { page: number; at: number }[] {
  const out: { page: number; at: number }[] = [];
  const seen = new Set<number>();
  const re = /(?:صفحة|ص)\s*\(?\s*([0-9٠-٩]{1,3})/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (/[\u0621-\u064A]/.test(text[m.index - 1] ?? "")) continue;
    const page = toNumber(m[1] ?? "");
    if (!page || seen.has(page)) continue;
    seen.add(page);
    out.push({ page, at: m.index });
  }
  return out;
}

/**
 * His own file's pages get their pictures even when the tutor asked for none: every page the
 * answer cites earns a picture right after the paragraph that cites it, up to `limit` in all.
 * A marker the model already wrote nearby is left alone, so nothing is shown twice.
 */
export function addCitationPictures(text: string, limit = 3): string {
  const existing = splitAnswer(text).markers;
  const room = limit - existing.length;
  if (room <= 0) return text;
  const taken = existing.map((mk) => mk.at);
  const picks = citedPages(text)
    .filter((c) => !taken.some((at) => at >= c.at && at <= c.at + 400))
    .slice(0, room);
  if (!picks.length) return text;
  const inserts = picks
    .map(({ page, at }) => {
      const para = text.indexOf("\n\n", at);
      return { pos: para === -1 ? text.length : para, marker: `\n\n[[صورة: صفحة ${page}]]\n\n` };
    })
    .sort((a, b) => b.pos - a.pos);
  let out = text;
  for (const ins of inserts) out = out.slice(0, ins.pos) + ins.marker + out.slice(ins.pos);
  return out;
}

/** Where each picture marker sits in the answer, so a picture can go right there. */
export function splitAnswer(text: string): { texts: string[]; markers: { ar?: string; en?: string; at: number }[] } {
  const re = new RegExp(MARK_ALL.source, "gi");
  const texts: string[] = [];
  const markers: { ar?: string; en?: string; at: number }[] = [];
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    texts.push(text.slice(last, m.index));
    const one = MARK.exec(m[0]);
    const ar = (one?.[1] ?? "").trim();
    const en = (one?.[2] ?? "").trim();
    const latin = !en && ar && /[a-z]{3,}/i.test(ar) && !/[\u0600-\u06FF]/.test(ar);
    markers.push({ ...(latin ? { en: ar } : ar ? { ar } : {}), ...(en ? { en } : {}), at: m.index });
    last = m.index + m[0].length;
  }
  texts.push(text.slice(last));
  return { texts, markers };
}

/** Removes the marker (and a half-written one, mid-stream) from the visible answer. */
export function stripFigureMarkers(text: string): string {
  return text
    .replace(MARK_ALL, "")
    .replace(MARK_TAIL, "")
    .replace(/[ \t]+$/gm, "")
    .trim();
}

const API_TIMEOUT = 8000;
const NON_FREE = /non[- ]?free|fair use|fair dealing|all rights reserved|no derivatives|non[- ]?commercial/i;
const FREE = /cc[ -]?(by|0|sa)|public domain|pd[ -]|gfdl|attribution/i;
const GOOD_MIME = /^image\/(jpeg|png|webp|gif|svg\+xml)$/i;
/** Words that say nothing about what the picture shows. */
const STOP = new Set(["the", "and", "for", "with", "from", "into", "of", "in", "on", "at", "a", "an", "image", "photo", "picture", "file"]);

type Json = any;

async function api(base: string, params: Record<string, string>): Promise<Json | null> {
  const q = new URLSearchParams({ format: "json", formatversion: "2", origin: "*", ...params });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), API_TIMEOUT);
  try {
    const res = await fetch(`${base}?${q.toString()}`, { signal: ctrl.signal, credentials: "omit" });
    if (!res.ok) return null;
    return (await res.json()) as Json;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const stripHtml = (s: unknown) =>
  String(s ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const words = (s: string) =>
  stripHtml(s)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(" ")
    .filter((w) => w.length > 2 && !STOP.has(w));

/** Does the candidate's own title/description actually talk about the topic? */
function matches(term: string, haystack: string) {
  const t = words(term);
  if (!t.length) return false;
  const h = new Set(words(haystack));
  return t.some((w) => h.has(w));
}

const titleOf = (file: string) =>
  file
    .replace(/^File:/i, "")
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/_/g, " ")
    .trim();

const pageUrl = (host: string, title: string) => `https://${host}/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;

/** Build a Figure from one imageinfo record, or null when it is not openly licensed. */
function fromImageInfo(info: Json, page: string, sourceName: string, fileTitle?: string): Figure | null {
  if (!info) return null;
  const mime = String(info.mime ?? "");
  if (mime && !GOOD_MIME.test(mime)) return null;
  if (Number(info.width ?? 0) > 0 && Number(info.width) < 320) return null;
  const em = info.extmetadata ?? {};
  const license = stripHtml(em.LicenseShortName?.value);
  if (!license || NON_FREE.test(license) || !FREE.test(license)) return null;
  const url = String(info.thumburl ?? info.url ?? "");
  if (!url) return null;
  const rawAuthor = stripHtml(em.Artist?.value) || stripHtml(em.Credit?.value);
  // A credit line is often a whole sentence with a URL; the file page holds the full one.
  const author = rawAuthor.length > 90 ? `${rawAuthor.slice(0, 88).trimEnd()}…` : rawAuthor;
  const licenseUrl = String(em.LicenseUrl?.value ?? "").trim();
  // The caption is the file's own name or its object name: never a raw URL.
  const title = stripHtml(em.ObjectName?.value) || (fileTitle ? titleOf(fileTitle) : "");
  return {
    url,
    page,
    title,
    author,
    license,
    ...(licenseUrl ? { licenseUrl } : {}),
    sourceName,
  };
}

/**
 * Find one real, openly licensed picture for a topic.
 * Arabic Wikipedia's lead picture first, then Wikimedia Commons.
 * Returns null when nothing clearly matches, so the app shows words only.
 */
export async function findFigure(q: { ar?: string; en?: string }): Promise<Figure | null> {
  const ar = (q.ar ?? "").trim();
  const en = (q.en ?? "").trim();

  // 1) The Arabic Wikipedia article on the topic: its own lead picture.
  if (ar) {
    const j = await api("https://ar.wikipedia.org/w/api.php", {
      action: "query",
      generator: "search",
      gsrsearch: ar,
      gsrlimit: "3",
      gsrnamespace: "0",
      prop: "pageimages",
      piprop: "name",
      pilicense: "free",
    });
    for (const p of (j?.query?.pages ?? []) as Json[]) {
      const file = String(p?.pageimage ?? "");
      if (!file || !matches(ar, String(p?.title ?? ""))) continue;
      const info = await api("https://ar.wikipedia.org/w/api.php", {
        action: "query",
        titles: `File:${file}`,
        prop: "imageinfo",
        iiprop: "url|extmetadata|size|mime",
        iiurlwidth: "1200",
      });
      const fig = fromImageInfo(info?.query?.pages?.[0]?.imageinfo?.[0], pageUrl("ar.wikipedia.org", String(p.title)), "ويكيبيديا العربية", String(p.title ?? ""));
      if (fig) return fig;
    }
  }

  // 2) Wikimedia Commons: the standard scientific name first, then the Arabic words.
  for (const term of [en, ar].filter(Boolean)) {
    const queries = [term, words(term).slice(0, 2).join(" ")].filter((x, i, all) => x.trim() && all.indexOf(x) === i);
    for (const query of queries) {
      const j = await api("https://commons.wikimedia.org/w/api.php", {
        action: "query",
        generator: "search",
        gsrsearch: `${query} filetype:bitmap`,
        gsrnamespace: "6",
        gsrlimit: "10",
        prop: "imageinfo",
        iiprop: "url|extmetadata|size|mime",
        iiurlwidth: "1200",
      });
      for (const p of (j?.query?.pages ?? []) as Json[]) {
        const info = p?.imageinfo?.[0];
        if (!info) continue;
        const em = info.extmetadata ?? {};
        const blob = `${p.title ?? ""} ${stripHtml(em.ImageDescription?.value)} ${stripHtml(em.ObjectName?.value)}`;
        if (!matches(term, blob)) continue;
        const fig = fromImageInfo(info, pageUrl("commons.wikimedia.org", String(p.title ?? "")), "ويكيميديا كومنز", String(p.title ?? ""));
        if (fig) return fig;
      }
    }
  }

  return null;
}
