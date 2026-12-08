/** Timeline helpers and the repetition fix, kept free of imports so they can be tested on their own. */
export type Seg = { time: string; text: string };

export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export const secOf = (t?: string) => {
  if (!t) return NaN;
  const p = t.split(":").map(Number);
  return p.reduce((a, b) => a * 60 + b, 0);
};

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[\u064B-\u0652]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

const same = (a: string, b: string) => {
  const wa = words(a);
  const wb = words(b);
  if (!wa.length || !wb.length) return false;
  if (wa.join(" ") === wb.join(" ")) return true;
  // One is the other with a few words added or dropped: the same sentence written twice.
  const [short, long] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  if (short.length < 6) return false;
  let hit = 0;
  const pool = new Map<string, number>();
  for (const w of long) pool.set(w, (pool.get(w) ?? 0) + 1);
  for (const w of short) {
    const left = pool.get(w) ?? 0;
    if (left > 0) {
      hit += 1;
      pool.set(w, left - 1);
    }
  }
  return hit / short.length >= 0.85;
};

/**
 * The repetition fix. Drops what the model wrote twice: a sentence repeated back to back (a loop),
 * and a sentence that already appeared earlier in the lecture (the same stretch transcribed again).
 * Short interjections are left alone, because he really does say "طيب" more than once.
 */
export function cleanSegments(segs: Seg[]): Seg[] {
  const out: Seg[] = [];
  const earlier: string[] = [];
  for (const seg of segs) {
    const sentences = seg.text
      .split(/(?<=[.!؟?])\s+/)
      .map((x) => x.trim())
      .filter(Boolean);
    const kept: string[] = [];
    for (const sentence of sentences) {
      const w = words(sentence);
      if (!w.length) continue;
      if (kept.length && same(kept[kept.length - 1]!, sentence)) continue;
      if (kept.length >= 2 && same(kept[kept.length - 2]!, sentence)) continue;
      if (w.length >= 6 && earlier.some((e) => same(e, sentence))) continue;
      kept.push(sentence);
      if (w.length >= 6) earlier.push(sentence);
    }
    if (kept.length) out.push({ time: seg.time, text: kept.join(" ") });
  }
  // Times must never go backwards: a repeated stretch is written once, where it was first said.
  let last = -1;
  return out.map((s) => {
    const t = secOf(s.time);
    const fixed = Number.isNaN(t) ? s.time : fmtTime(Math.max(t, last));
    last = Number.isNaN(t) ? last : Math.max(t, last);
    return { ...s, time: fixed };
  });
}
