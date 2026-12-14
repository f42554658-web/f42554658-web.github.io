import { Mp3Encoder } from "@breezystack/lamejs";
import { geminiJSON } from "@/lib/gemini";
import type { Doc } from "@/lib/store";
import { cleanSegments, fmtTime, secOf, type Seg } from "@/lib/dedupe";

export { cleanSegments, fmtTime, secOf, type Seg } from "@/lib/dedupe";

export type Chunk = { blob: Blob; start: number; index: number; total: number };

/**
 * Six minutes per request. Long enough for the model to keep the thread of the lecture,
 * short enough that it never loses its place and starts repeating what it already wrote.
 */
const CHUNK_SEC = 360;
/** Two seconds of overlap so a word cut at the boundary is heard whole in one of the two chunks. */
const OVERLAP_SEC = 2;
const RATE = 8000;

const b64 = (b: Blob) =>
  new Promise<string>((ok, bad) => {
    const r = new FileReader();
    r.onload = () => ok((r.result as string).split(",")[1]!);
    r.onerror = () => bad(new Error("audio-read-failed"));
    r.readAsDataURL(b);
  });

export type Prepared = { buf: AudioBuffer; starts: number[]; total: number; duration: number };

/** Decode the recording once. Pieces are encoded one at a time, only when a slot is free. */
export async function prepareAudio(file: File): Promise<Prepared> {
  const ctx = new AudioContext();
  const buf = await ctx.decodeAudioData(await file.arrayBuffer());
  void ctx.close();
  const total = Math.max(1, Math.ceil(buf.duration / CHUNK_SEC));
  return { buf, starts: Array.from({ length: total }, (_, i) => i * CHUNK_SEC), total, duration: buf.duration };
}

/** Encode one piece: mono 8 kHz MP3, small enough that four of them travel at once. */
export async function encodeChunk(prep: Prepared, index: number): Promise<Blob> {
  const start = index * CHUNK_SEC;
  const end = Math.min(prep.buf.duration, start + CHUNK_SEC + (index < prep.total - 1 ? OVERLAP_SEC : 0));
  const len = Math.max(1, Math.round((end - start) * RATE));
  const off = new OfflineAudioContext(1, len, RATE);
  const src = off.createBufferSource();
  src.buffer = prep.buf;
  src.connect(off.destination);
  src.start(0, start, end - start);
  const pcm = (await off.startRendering()).getChannelData(0);
  const enc = new Mp3Encoder(1, RATE, 24);
  const block = 1152 * 20;
  const out: BlobPart[] = [];
  const i16 = new Int16Array(block);
  for (let k = 0; k < pcm.length; k += block) {
    const n = Math.min(block, pcm.length - k);
    for (let j = 0; j < n; j += 1) {
      const v = Math.max(-1, Math.min(1, pcm[k + j]!));
      i16[j] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
    const mp3 = enc.encodeBuffer(i16.subarray(0, n));
    if (mp3.length) out.push(new Uint8Array(mp3));
  }
  const tail = enc.flush();
  if (tail.length) out.push(new Uint8Array(tail));
  return new Blob(out, { type: "audio/mpeg" });
}

/**
 * Cheaper, faster models for the bulk transcription. The final analysis pass keeps the default
 * (heavier) chain, because that is the one that has to understand the lecture.
 */
const FAST_MODELS = ["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-3.8-flash"];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isThrottled = (msg: string) => /429|quota|rate.?limit|resource.?exhausted|too many requests/i.test(msg);

/** How many pieces are transcribed at the same time before the key complains. */
export const MAX_PARALLEL = 4;

/** Transcribe one chunk. Times come back counted from the start of the chunk. */
export async function transcribeChunk(chunk: Chunk, opts: { glossary?: string; lang: string }): Promise<Seg[]> {
  const data = await b64(chunk.blob);
  const r = await geminiJSON<{ segments: Seg[] }>({
    models: FAST_MODELS,
    contents: [
      {
        role: "user",
        parts: [
          { inline_data: { mime_type: "audio/mpeg", data } },
          {
            text: `Transcribe this audio VERBATIM: every word the speaker says, in the language he speaks (Egyptian Arabic, with English medical terms as spoken).
RULES
- Go through the clip once, in order, from its first second to its last. Every stretch of audio is written exactly once.
- Never write a sentence, paragraph or idea twice. If you notice you already wrote something, do not write it again.
- No summarising, no skipping ahead, no filling gaps with what you expect him to say.
- Write medical terms, drug names and English terms in their standard spelling.${opts.glossary ? ` If a word sounds like one of these terms from the course material, write it exactly like this: ${opts.glossary}.` : ""}
- Split into paragraphs of roughly 30-60 seconds.
- Times are mm:ss counted from the start of THIS clip (0:00 = the first second of the clip).
Return JSON {"segments":[{"time":"mm:ss","text":"..."}]} and nothing else.`,
          },
        ],
      },
    ],
  });
  return (r.segments ?? []).filter((s) => s && typeof s.text === "string" && s.text.trim().length > 0);
}

/**
 * Transcribe every piece at the same time (four at a time to start), keep the order by piece index
 * whatever order they finish in, retry a piece that fails, and slow down rather than fail the whole
 * lecture when the key starts answering with a rate-limit or quota error.
 */
export async function transcribeAll(
  file: File,
  doc: Doc | undefined,
  lang: string,
  onProgress?: (done: number, total: number, stage: "preparing" | "transcribing") => void,
): Promise<Seg[]> {
  const prep = await prepareAudio(file);
  const glossary = glossaryFrom(doc);
  const results: (Seg[] | null)[] = new Array(prep.total).fill(null);
  const queue = prep.starts.map((_, i) => i);
  let running = 0;
  let done = 0;
  let parallel = Math.max(1, Math.min(MAX_PARALLEL, prep.total));
  onProgress?.(0, prep.total, "preparing");

  const one = async (index: number) => {
    // Encode this piece only when a slot is free, so encoding overlaps with the network instead of blocking it.
    const blob = await encodeChunk(prep, index);
    const chunk: Chunk = { blob, start: prep.starts[index]!, index, total: prep.total };
    let attempt = 0;
    for (;;) {
      try {
        return await transcribeChunk(chunk, { glossary, lang });
      } catch (e) {
        attempt += 1;
        const msg = (e as Error).message || "";
        if (attempt > 6) throw e;
        if (isThrottled(msg)) {
          // The key is being rate-limited: send fewer pieces at once instead of failing the lecture.
          parallel = Math.max(1, parallel - 1);
          await sleep(1500 * attempt);
        } else if (attempt >= 3) {
          throw e;
        } else {
          await sleep(700 * attempt);
        }
      }
    }
  };

  await new Promise<void>((resolve, reject) => {
    const pump = () => {
      if (!queue.length && running === 0) {
        resolve();
        return;
      }
      while (running < parallel && queue.length) {
        const index = queue.shift()!;
        running += 1;
        one(index)
          .then((segs) => {
            results[index] = segs;
            running -= 1;
            done += 1;
            onProgress?.(done, prep.total, "transcribing");
            pump();
          })
          .catch((e) => reject(e as Error));
      }
    };
    pump();
  });

  const segs: Seg[] = [];
  results.forEach((part, i) => {
    const start = prep.starts[i] ?? 0;
    for (const s of part ?? []) {
      const t = secOf(s.time);
      segs.push({ time: fmtTime(start + (Number.isNaN(t) ? 0 : t)), text: s.text });
    }
  });
  return cleanSegments(segs);
}

/** Terms the material itself spells, so mis-heard medical words and drug names land on the right spelling. */
export function glossaryFrom(doc: Doc | undefined): string {
  if (!doc) return "";
  const stop = new Set([
    "the", "and", "for", "with", "from", "that", "this", "are", "was", "were", "have", "has", "not", "but", "you", "your",
    "can", "will", "may", "its", "his", "her", "they", "them", "then", "than", "into", "when", "which", "what", "how", "also",
    "page", "figure", "table", "chapter", "lecture", "slide", "slides", "https", "www", "com", "org", "edu", "pdf",
  ]);
  const count = new Map<string, number>();
  for (const page of doc.pages) {
    for (const m of page.matchAll(/\b[A-Za-z][A-Za-z-]{3,}\b/g)) {
      const w = m[0];
      if (stop.has(w.toLowerCase())) continue;
      count.set(w, (count.get(w) ?? 0) + 1);
    }
  }
  return [...count.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 120)
    .map(([w]) => w)
    .join(", ");
}

export type Point = { point: string; time?: string; page?: number; why?: string; quote?: string };
export type LectureReport = {
  summary: string;
  emphasis: Point[];
  examComing: Point[];
  notComing: Point[];
  focus: { topic: string; page?: number; time?: string; why: string }[];
  skipped: { topic: string; page?: number }[];
  notes: { note: string; page?: number; time?: string }[];
  clues: { clue: string; time?: string; page?: number }[];
  timeline: { time: string; page?: number; topic: string }[];
};

const langHintText = (lang: string) =>
  lang === "ar"
    ? "اكتب كل النصوص بالعربي المصري زي ما الدكتور قالها، والمصطلحات الإنجليزية تسيبها إنجليزي."
    : "Write in the language the lecturer spoke, keeping English terms in English.";

const txt = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v : undefined);
const num = (v: unknown): number | undefined => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[^0-9.]/g, "")) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
};
const rows = (v: unknown): Record<string, unknown>[] =>
  (Array.isArray(v) ? v : []).filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object");
/** Drops the keys the model left out, so nothing carries an explicit undefined. */
const compact = <T>(o: Record<string, unknown>): T => {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(o)) if (o[k] !== undefined) out[k] = o[k];
  return out as T;
};

/**
 * The model is free to leave a whole section out. A missing array used to blank the page with a
 * TypeError, so every section is normalised here and empty entries are dropped instead.
 */
export function normalizeReport(raw: unknown): LectureReport {
  const o = (raw ?? {}) as Record<string, unknown>;
  const points = (v: unknown): Point[] =>
    rows(v)
      .map((x) => compact<Point>({ point: txt(x["point"]) ?? "", time: txt(x["time"]), page: num(x["page"]), why: txt(x["why"]), quote: txt(x["quote"]) }))
      .filter((x) => x.point);
  return {
    summary: txt(o["summary"]) ?? "",
    emphasis: points(o["emphasis"]),
    examComing: points(o["examComing"]),
    notComing: points(o["notComing"]),
    focus: rows(o["focus"])
      .map((x) => compact<LectureReport["focus"][number]>({ topic: txt(x["topic"]) ?? "", page: num(x["page"]), time: txt(x["time"]), why: txt(x["why"]) ?? "" }))
      .filter((x) => x.topic),
    skipped: rows(o["skipped"])
      .map((x) => compact<LectureReport["skipped"][number]>({ topic: txt(x["topic"]) ?? "", page: num(x["page"]) }))
      .filter((x) => x.topic),
    notes: rows(o["notes"])
      .map((x) => compact<LectureReport["notes"][number]>({ note: txt(x["note"]) ?? "", page: num(x["page"]), time: txt(x["time"]) }))
      .filter((x) => x.note),
    clues: rows(o["clues"])
      .map((x) => compact<LectureReport["clues"][number]>({ clue: txt(x["clue"]) ?? "", time: txt(x["time"]), page: num(x["page"]) }))
      .filter((x) => x.clue),
    timeline: rows(o["timeline"])
      .map((x) => compact<LectureReport["timeline"][number]>({ time: txt(x["time"]) ?? "", page: num(x["page"]), topic: txt(x["topic"]) ?? "" }))
      .filter((x) => x.topic),
  };
}

/** Second pass, on text only: what he stressed, what he said is coming in the exam, and what is not. */
export async function buildReport(transcript: Seg[], material: string, lang: string): Promise<LectureReport> {
  const text = transcript.map((s) => `[${s.time}] ${s.text}`).join("\n");
  const raw = await geminiJSON<LectureReport>({
    contents: `Below is the verbatim transcript of a university lecture, with [mm:ss] timestamps${material ? ", then the course material with [Page N] markers" : ". No course material was provided for this lecture"}.

Read the whole transcript, then return JSON:
{"summary":"3-5 lines on what the lecture covered",
 "emphasis":[{"point":"what the doctor stressed or warned about","time":"mm:ss","page":0,"why":"repeated / spent long on it / raised his voice / said 'important'"}],
 "examComing":[{"point":"what he said is coming in the exam","time":"mm:ss","page":0,"quote":"his own words"}],
 "notComing":[{"point":"what he said is not coming, or is read-only","time":"mm:ss","page":0,"quote":"his own words"}],
 "focus":[{"topic":"","page":0,"time":"mm:ss","why":"repeated / long explanation / emphasised"}],
 "skipped":[{"topic":"","page":0}],
 "notes":[{"note":"explanation, example or formula he said that is not in the material","page":0,"time":"mm:ss"}],
 "clues":[{"clue":"explicit or implicit exam hint, quoted","time":"mm:ss","page":0}],
 "timeline":[{"time":"mm:ss","page":0,"topic":""}]}

RULES
- Everything comes from what was SAID in the transcript. Never add your own knowledge, never invent a hint, never present the material as if he said it.
- examComing and notComing are only for what he actually said about the exam. If he said nothing about the exam, return empty arrays rather than guessing.
- Quote his words (in the language he spoke) in "quote".
- Page numbers only from the material; leave page out when the material does not cover it.${material ? "" : " There are no slides here at all: leave every page out, and end the summary with one line saying the analysis comes from the recording alone, with no slide pages."}
- Times must be timestamps that exist in the transcript.
${langHintText(lang)}

TRANSCRIPT:
${text}${material ? `\n\nMATERIAL:\n${material}` : ""}`,
  });
  return normalizeReport(raw);
}

/** One question the doctor put in front of the class, or a point he flagged as important. */
export type Question = { q: string; kind?: "asked" | "rhetorical" | "exam" | "hint"; time?: string; page?: number; answer?: string; why?: string; quote?: string };

/** Letters and digits only, so a quote can be found even when the transcript has no punctuation. */
const flat = (t: string) =>
  t
    .replace(/[\u064B-\u0652\u0670\u06D6-\u06ED]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/** Is this quote really in what he said? A third of its words in a row is enough for speech-to-text. */
function quoteIsReal(quote: string | undefined, hay: string, words: Set<string>) {
  if (!quote || quote.trim().length < 6) return true;
  const f = flat(quote);
  if (!f) return true;
  if (hay.includes(f)) return true;
  const parts = f.split(" ");
  for (let n = Math.min(6, parts.length); n >= 3; n--) {
    for (let i = 0; i + n <= parts.length; i++) if (hay.includes(parts.slice(i, i + n).join(" "))) return true;
  }
  const hits = parts.filter((w) => w.length > 2 && words.has(w)).length;
  return hits >= Math.max(3, Math.ceil(parts.length * 0.6));
}

/** Windows of the transcript small enough that the model reads every line instead of skimming. */
function windows(segs: Seg[], size = 4000): Seg[][] {
  const out: Seg[][] = [];
  let cur: Seg[] = [];
  let n = 0;
  for (const s of segs) {
    cur.push(s);
    n += s.text.length + 10;
    if (n >= size) {
      out.push(cur);
      // One segment of overlap so a question split across the boundary is still read whole.
      cur = [s];
      n = s.text.length + 10;
    }
  }
  if (cur.length) out.push(cur);
  return out;
}

const Q_RULES = `WHAT COUNTS AS A QUESTION — catch all of these, not just the ones ending in "؟":
1. A question he actually asked the class or a student ("حد يعرف...؟", "مين يقولي...").
2. A question he asked and then answered himself.
3. A question he started and cut off or left hanging ("طيب لو... ولو...؟").
4. A question in Egyptian dialect, or one mixed with English terms ("الـ specific gravity بيعمل إيه؟").
5. A point he turned into an exam question in his own words ("هسألكم: اذكر خطوات...", "السؤال الجاي: ...").
6. A statement where he flagged something as important or coming in the exam, even with no question mark. Record it with kind "exam" if he said it is coming in the exam, otherwise "hint".
   These exact signals always carry a point worth listing, so scan for every one of them: «ركزوا»، «مهم»، «خدوا بالكم»، «دي قاعدة»، «شوفوا الرسمة/السلايد»، «دي نقطة امتحان»، «هجيبه في الامتحان»، «احفظوا»، «متنسوش»، «الناس بتغلط هنا»، «دي حاجة ثابتة».

WHAT IS NOT A QUESTION: greetings, slide titles, his own answers, filler like "ماشي" or "طيب", and tag questions he uses to keep talking ("مش كده؟", "صح؟", "فاهمين؟", "ماشي معايا؟") — those are not questions about the subject.
A question he only REPORTS is not his question to the class: a student's question he repeats ("فيه طالب سألني..."), or one he says he always gets asked ("فيه سؤال بيسأله دايماً..."). Leave it out unless he also said it will be asked in the exam.
Never invent, never paraphrase into a new question, and never add knowledge from outside the transcript.`;

async function askPart(segs: Seg[], i: number, total: number, materialCut: string, lang: string) {
  const text = segs.map((s) => `[${s.time}] ${s.text}`).join("\n");
  return geminiJSON<{ questions?: Question[] }>({
    contents: `This is one part of the verbatim transcript of a university lecture, with [mm:ss] timestamps.${materialCut ? " After it come slides from the lecture with [Page N] markers." : ""}

Read every line of this part and return JSON:
{"questions":[{"q":"the question or flagged point, in his own words","kind":"asked","time":"mm:ss","quote":"the exact words from the transcript that carry it, up to 15 words","answer":"the short answer he gave, if he gave one","page":0,"why":"said it is coming in the exam / repeated it / told them to memorise it / asked it directly"}]}

kind is one of: "asked" (he asked the class), "rhetorical" (he asked and answered), "exam" (he said it will be asked), "hint" (he flagged it as important without saying exam).

${Q_RULES}
- "quote" must be copied from the transcript word for word, so the line can be found again.
- "time" must be the timestamp of the line where he said it.
- "answer" only from what he said in this part.
- No duplicates inside this part.
${langHintText(lang)}

TRANSCRIPT PART ${i + 1} OF ${total}:
${text}${materialCut ? `\n\nSLIDES (for page numbers only):\n${materialCut}` : ""}`,
  });
}

/** Second pass: a fresh read of the same part, asked only for what the first pass did not catch. */
async function askSweep(segs: Seg[], already: string[], i: number, total: number, materialCut: string, lang: string) {
  const text = segs.map((s) => `[${s.time}] ${s.text}`).join("\n");
  const known = already.slice(0, 70).map((q) => `- ${q.slice(0, 60)}`).join("\n");
  return geminiJSON<{ questions?: Question[] }>({
    contents: `You are checking a colleague's work on the transcript of a university lecture. One part of that transcript is below, with [mm:ss] timestamps.${materialCut ? " The lecture slides follow with [Page N] markers." : ""}

He already found these questions and points:
${known || "- (none yet)"}

Your job is to find what he MISSED in this part. Read every line and look especially for the ones that are easy to lose:
- a question he asked in the middle of an explanation, without a question mark;
- a question he cut off, or left hanging ("طيب لو... وآه، ده سؤال");
- a question in heavy dialect or mixed with English;
- a line where he says something matters, or that people get it wrong, or that it will be in the exam, in his own words ("اللي يفهم كذا هيعرف يجيبها", "دي حاجة بيغلط فيها الدفعة");
- a question he answered so fast that it looks like a statement.

Return JSON:
{"questions":[{"q":"the question or flagged point, in his own words","kind":"asked","time":"mm:ss","quote":"the exact words from the transcript that carry it, up to 15 words","answer":"the short answer he gave, if he gave one","page":0,"why":"why it was easy to miss"}]}

kind is one of: "asked", "rhetorical", "exam", "hint".
${Q_RULES}
- Only add what is NOT in the list above. Do not repeat anything already there, and do not rewrite his question in your own words.
- A statement is never a question. When he is answering, explaining, listing or giving a number, that line is not a question — even if it looks like the answer to one you already have.
- "quote" must be copied word for word from the transcript.
${langHintText(lang)}

TRANSCRIPT PART ${i + 1} OF ${total}:
${text}${materialCut ? `\n\nSLIDES (for page numbers only):\n${materialCut}` : ""}`,
  });
}

/** The words he actually uses when he is flagging a point. */
const SIGNAL_WORDS = /(ركز|مهم|خدوا بالكم|خد بالك|قاعدة|شوفوا|شوف|امتحان|احفظ|متنسوش|تنسوا|بيغلط|غلط|ثابت|هيجي|هيجيب)/;
/** A line only counts as a question when it reads like one. His answer is not a question. */
const ASK_WORDS = /(\?|؟|إيه|ايه|ليه|ليش|لماذا|مين|كيف|ازاي|إزاي|هل|كام|امتى|إمتى|فين|ماذا|قد ايه|قد إيه|يعني ايه|يعني إيه|صح ولا|ولا ايه|ولا إيه|طيب|حد فيكم|فاكر|تفتكروا|تعرف|بتعرف|ممكن نقول)/;
/** An invitation to ask ("لو حد عنده سؤال يرفع إيده") is not a question about the subject. */
const INVITE = /(حد عنده سؤال|لو حد عنده|يرفع إيده|ترفعوا إيديكم|أسألتكم)/;
/** A question he is only quoting back: a student's, or one he says he always gets asked. */
const REPORTED_WORDS = /(سألني|سألوني|بيسأله|بيسألني|طالب سأل|حد سأل|في سؤال بيسأل)/;

/** A range of the lecture that produced nothing, kept so the run can be finished later. */
export type QMissing = { from: string; to: string };
export type QRun = { questions: Question[]; missing: QMissing[]; firstPass: number; secondPass: number; lastSeg?: string; parts: number };

/**
 * Pulls the doctor's own questions out of the transcript, part by part.
 *
 * A long lecture is read in parts so every line is read; each part is retried on its own with a
 * longer wait, and a part that still fails is split in half before it is given up on. Whatever
 * worked is handed back through onPartial as soon as it lands, and any part that never came back
 * is returned in `missing` so the screen can say plainly what is still not covered and finish it.
 */
export async function extractQuestions(
  transcript: Seg[],
  material: string,
  lang: string,
  opts?: {
    onProgress?: (info: { part: number; total: number; upTo: string | undefined; of: string | undefined }) => void;
    onPartial?: (qs: Question[]) => void;
    only?: QMissing[];
    /** Questions already on screen: a resume adds to them instead of starting over. */
    seed?: Question[];
  },
): Promise<QRun> {
  if (!transcript.length) return { questions: [], missing: [], firstPass: 0, secondPass: 0, parts: 0 };
  const hay = flat(transcript.map((s) => s.text).join(" "));
  const words = new Set(hay.split(" ").filter((w) => w.length > 2));
  const inside = (s: Seg) => {
    if (!opts?.only?.length) return true;
    const t = secOf(s.time);
    return opts.only.some((r) => t >= (secOf(r.from) || 0) && t <= (secOf(r.to) || 1e9));
  };
  const segs = transcript.filter(inside);
  const wins = windows(segs);
  const materialCut = material ? material.slice(0, 8000) : "";
  const found: Question[] = [...(opts?.seed ?? [])];
  const missing: QMissing[] = [];
  const last = transcript[transcript.length - 1]?.time;
  const finish = (): Question[] => {
    const seen: string[] = [];
    const out: Question[] = [];
    for (const x of found) {
      if (!quoteIsReal(x.quote, hay, words)) continue;
      // A "hint" has to point at a line where he really flagged something; a plain sentence
      // dressed up as a hint is the commonest false positive of the second pass.
      if (x.kind === "hint" && !SIGNAL_WORDS.test(`${x.quote ?? ""} ${x.q}`)) continue;
      // A question he only reports (a student's, or one he says he always gets) is not his question.
      if (x.kind !== "exam" && REPORTED_WORDS.test(`${x.quote ?? ""} ${x.q}`)) continue;
      // A statement, an answer or an invitation to ask is not a question he put to the class.
      const read = `${x.quote ?? ""} ${x.q}`;
      if (x.kind !== "exam" && x.kind !== "hint" && (!ASK_WORDS.test(read) || INVITE.test(read))) continue;
      const key = flat(x.q);
      if (!key) continue;
      if (seen.some((k) => k === key || k.includes(key) || key.includes(k))) continue;
      seen.push(key);
      out.push(x);
    }
    return out.sort((a, b) => (secOf(a.time) || 0) - (secOf(b.time) || 0)).slice(0, 150);
  };
  const keep = (raw: { questions?: Question[] }) => {
    for (const x of raw.questions ?? []) if (x && typeof x.q === "string" && x.q.trim().length > 3) found.push({ ...x, q: x.q.trim() });
  };
  /** One part, with its own retries: a slow or rate-limited answer gets another chance. */
  const readPart = async (part: Seg[], index: number) => {
    const waits = [0, 4000, 15000];
    for (const w of waits) {
      if (w) await new Promise((r) => setTimeout(r, w));
      try {
        keep(await askPart(part, index, wins.length, materialCut, lang));
        return true;
      } catch {
        // try again with a longer wait
      }
    }
    return false;
  };
  for (let i = 0; i < wins.length; i++) {
    const win = wins[i]!;
    opts?.onProgress?.({ part: i + 1, total: wins.length, upTo: win[win.length - 1]?.time, of: last });
    if (!(await readPart(win, i))) {
      // Still nothing: read it in halves before giving up on it.
      const mid = Math.ceil(win.length / 2);
      for (const half of [win.slice(0, mid), win.slice(mid)]) {
        if (!half.length) continue;
        if (!(await readPart(half, i))) missing.push({ from: half[0]!.time, to: half[half.length - 1]!.time });
      }
    }
    opts?.onPartial?.(finish());
    if (i < wins.length - 1) await new Promise((r) => setTimeout(r, 800));
  }
  const firstPass = finish().length;
  // Second pass: read the same lecture again with a different job — find what the first pass lost.
  for (let i = 0; i < wins.length; i++) {
    const win = wins[i]!;
    opts?.onProgress?.({ part: i + 1, total: wins.length, upTo: win[win.length - 1]?.time, of: last });
    const already = finish().map((q) => q.q);
    const sweep = async (part: Seg[]) => {
      for (const w of [0, 6000]) {
        if (w) await new Promise((r) => setTimeout(r, w));
        try {
          keep(await askSweep(part, already, i, wins.length, materialCut, lang));
          return true;
        } catch {
          // try once more
        }
      }
      return false;
    };
    if (!(await sweep(win))) {
      const mid = Math.ceil(win.length / 2);
      for (const half of [win.slice(0, mid), win.slice(mid)]) if (half.length) await sweep(half);
    }
    opts?.onPartial?.(finish());
    if (i < wins.length - 1) await new Promise((r) => setTimeout(r, 800));
  }
  const questions = finish();
  // Say plainly how far the reading actually reached: the transcript itself can end before the
  // lecture does, and that is a different problem from a part that failed.
  return { questions, missing, firstPass, secondPass: questions.length - firstPass, ...(last ? { lastSeg: last } : {}), parts: wins.length };
}
