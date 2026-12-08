// Arabic PDF support for jsPDF.
// Uses a bundled Amiri TTF (from @expo-google-fonts/amiri) so it works offline.
// Falls back to Google Fonts CDN if the bundled asset fails to load.
import jsPDF from "jspdf";
import amiriUrl from "@expo-google-fonts/amiri/400Regular/Amiri_400Regular.ttf?url";
// @ts-expect-error — package has no types
import reshaperPkg from "arabic-persian-reshaper";

const ArabicShaper: { convertArabic: (s: string) => string } =
  (reshaperPkg as any).ArabicShaper ?? (reshaperPkg as any).default?.ArabicShaper ?? reshaperPkg;

const FALLBACK_URLS = [
  "https://cdn.jsdelivr.net/npm/@expo-google-fonts/amiri@0.2.3/Amiri_400Regular.ttf",
  "https://fonts.gstatic.com/s/amiri/v27/J7aRnpd8CGxBHqUpvrIw74NL.ttf",
];

const FONT_NAME = "Amiri";
const FONT_FILE = "Amiri-Regular.ttf";
const CACHE_KEY = "__amiri_b64_v2";

let fontBase64: string | null = null;
let loadPromise: Promise<string> | null = null;

async function toBase64(buf: ArrayBuffer): Promise<string> {
  let binary = "";
  const bytes = new Uint8Array(buf);
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function fetchFontBase64(): Promise<string> {
  if (fontBase64) return fontBase64;
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    try {
      const cached = typeof localStorage !== "undefined" ? localStorage.getItem(CACHE_KEY) : null;
      if (cached && cached.length > 10000) { fontBase64 = cached; return cached; }
    } catch { /* ignore */ }

    const urls = [amiriUrl, ...FALLBACK_URLS];
    let lastErr: unknown = null;
    for (const url of urls) {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`http ${res.status}`);
        const buf = await res.arrayBuffer();
        if (buf.byteLength < 10000) throw new Error("font too small");
        const b64 = await toBase64(buf);
        fontBase64 = b64;
        try { localStorage.setItem(CACHE_KEY, b64); } catch { /* quota */ }
        return b64;
      } catch (e) { lastErr = e; }
    }
    throw lastErr ?? new Error("font load failed");
  })();
  return loadPromise;
}

export async function preloadArabicFont() {
  try { await fetchFontBase64(); } catch { /* offline: fallback later */ }
}

/** Force jsPDF (and autoTable, which draws through doc.text) to treat our
 *  strings as already-visual so it does NOT re-run its own bidi reordering
 *  on top of our shaping. */
function patchTextForVisualRtl(doc: jsPDF) {
  const anyDoc = doc as any;
  if (anyDoc.__visualRtlPatched) return;
  anyDoc.__visualRtlPatched = true;
  const original = anyDoc.text.bind(doc);
  anyDoc.text = (text: any, x: number, y: number, options?: any, ...rest: any[]) =>
    original(text, x, y, { ...(options ?? {}), isInputVisual: true, isOutputVisual: true }, ...rest);
}

export async function applyArabicFont(doc: jsPDF) {
  try {
    const b64 = await fetchFontBase64();
    doc.addFileToVFS(FONT_FILE, b64);
    doc.addFont(FONT_FILE, FONT_NAME, "normal");
    doc.setFont(FONT_NAME, "normal");
    patchTextForVisualRtl(doc);
    return true;
  } catch {
    return false;
  }
}

/** Convert a logical-order string into a visual-order string ready for
 *  LTR glyph drawing by jsPDF:
 *  - Arabic tokens get their contextual glyph forms, then their characters
 *    are reversed (so drawing LTR reads right-to-left).
 *  - Latin tokens, numbers and dates keep their order untouched.
 *  - Token order (whitespace preserved) is reversed so the line reads RTL.
 */
// Arabic LETTERS only — Arabic-Indic digits (\u0660-\u0669) must NOT trigger
// reversal, otherwise dates/phones print backwards (e.g. 2026 -> 6202).
const AR_LETTER = /[\u0621-\u064A\u066E-\u06D3\u06FA-\u06FF]/;
// A run of digits (both digit families) plus date/phone separators.
const NUM_RUN = /([0-9\u0660-\u0669][0-9\u0660-\u0669/\-:.,+]*)/;

function reverseArabic(tok: string): string {
  let shaped = tok;
  try {
    shaped = ArabicShaper.convertArabic(tok);
  } catch {
    /* keep raw */
  }
  // Keep numeric runs left-to-right; reverse only the Arabic parts,
  // then reverse the run order so the whole token reads RTL.
  const runs = shaped.split(NUM_RUN).filter((r) => r !== "" && r !== undefined);
  return runs
    .map((run) => (NUM_RUN.test(run) && !AR_LETTER.test(run) ? run : [...run].reverse().join("")))
    .reverse()
    .join("");
}

export function shape(text: string | number): string {
  if (text === null || text === undefined) return "";
  const s = String(text);
  if (!AR_LETTER.test(s)) return s;

  const tokens = s.split(/(\s+)/);
  const out = tokens.map((tok) => (AR_LETTER.test(tok) ? reverseArabic(tok) : tok));
  return out.reverse().join("");
}

export function shapeRow(row: Array<string | number>): string[] {
  return row.map(shape);
}

