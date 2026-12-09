import { KEYS, readLocal } from "./store";

// Ordered fallback chain: if a model is unavailable (404 / not found) or
// temporarily overloaded (503 / high demand), the next one is tried automatically.
export const GEMINI_MODELS = ["gemini-3.8-flash", "gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];
export const GEMINI_MODEL = GEMINI_MODELS[0];
// The lite models answer a short question in about a second on the free key, while the big flash
// model can sit 12-25 seconds before its first word. Short questions go lite first; explanations
// still start from the strongest model.
export const GEMINI_LITE = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];

// Native speech models (Arabic-capable, device independent).
// Current speech models first: the 2.5 preview TTS models are being retired, and asking for one
// of them is what makes narration fall silent on a phone.
export const TTS_MODELS = ["gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts", "gemini-3.1-flash-tts-preview", "gemini-2.5-flash-preview-tts"];

type Part =
  | { text: string }
  | { file_data: { file_uri: string; mime_type?: string } }
  | { inline_data: { mime_type: string; data: string } };
type Content = { role: "user" | "model"; parts: Part[] };

function isModelUnavailable(status: number, message: string) {
  return status === 404 || /not found|is not supported|no longer available/i.test(message);
}

// Temporary capacity problems on Google's side — retrying the same model
// usually fails again, so fall through to the next model immediately.
function isModelOverloaded(status: number, message: string) {
  return (
    status === 503 ||
    status === 429 ||
    /high demand|overloaded|capacity|resource.?exhausted|rate.?limit|too many requests|unavailable/i.test(message)
  );
}

/** One sentence that says what to fix, instead of Google's raw code. */
export function humanError(status: number, raw: string): Error {
  const ar = typeof document !== "undefined" && document.documentElement.lang === "ar";
  const m = (raw || "").replace(/\s+/g, " ").slice(0, 180);
  const say = (a: string, e: string) => new Error(ar ? a : e);
  if (status === 403 || /PERMISSION_DENIED|permission denied/i.test(m))
    return say(
      `جوجل رفضت المفتاح (403). غالباً المفتاح مش مفعّل على Gemini API أو مقيّد بتطبيق تاني — افتح «إعداد المفتاح» واعمل مفتاح جديد من Google AI Studio. (${m})`,
      `Google rejected the key (403). It is usually not enabled for the Gemini API or restricted to another app — open "Set up the key" and make a fresh key in Google AI Studio. (${m})`,
    );
  if (/API[_ ]?key not valid|API_KEY_INVALID/i.test(m))
    return say(`المفتاح غلط أو فيه حرف ناقص — الصقه تاني من Google AI Studio. (${m})`, `The key is wrong or truncated — paste it again from Google AI Studio. (${m})`);
  if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(m))
    return say(`الحصة على المفتاح ده خلصت (429). استنى شوية أو استخدم مفتاح تاني. (${m})`, `The quota on this key is used up (429). Wait a while or use another key. (${m})`);
  if (status === 404)
    return say(`الموديل ده مش متاح للمفتاح (404) — التطبيق بيجرّب الموديلات الجديدة اللي بعده. (${m})`, `This model is not available to the key (404) — the app moves on to the next current model. (${m})`);
  if (status === 0) return say(`مفيش اتصال بالإنترنت. (${m})`, `No internet connection. (${m})`);
  if (status === 400) return say(`جوجل رفضت الطلب (400): ${m}`, `Google rejected the request (400): ${m}`);
  return say(`فشل الطلب من جوجل (${status}): ${m}`, `The request to Google failed (${status}): ${m}`);
}

function apiKey(k?: string) {
  const key = k ?? readLocal<string>(KEYS.apiKey, "");
  if (!key) throw new Error("NO_KEY");
  return key;
}

async function callModels<T>(
  models: string[],
  body: Record<string, unknown>,
  key: string,
  pick: (data: any) => T | null,
): Promise<T> {
  let lastErr: Error | null = null;
  // Google answers 404 for a retired model and for a model the key cannot use, so a single 404
  // says nothing about the key. Keep every attempt, and report the one that actually explains it.
  const tried: { model: string; status: number; msg: string }[] = [];
  // The remembered model only reorders the default chain; an explicit list (bulk transcription) is used as given.
  const order = models === GEMINI_MODELS && activeModel && models.includes(activeModel) ? [activeModel, ...models.filter((m) => m !== activeModel)] : models;
  for (const model of order) {
    let res: Response;
    try {
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
      );
    } catch (e) {
      throw humanError(0, (e as Error).message);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg: string = data?.error?.message || `HTTP ${res.status}`;
      tried.push({ model, status: res.status, msg });
      lastErr = humanError(res.status, msg);
      // Fall back when the model is unavailable or temporarily overloaded —
      // not for bad keys or other request errors.
      if (isModelUnavailable(res.status, msg) || isModelOverloaded(res.status, msg)) continue;
      throw lastErr;
    }
    const out = pick(data);
    if (out === null) {
      lastErr = new Error("Empty response");
      continue;
    }
    if (models === GEMINI_MODELS) rememberModel(model);
    return out;
  }
  if (tried.length > 1) {
    // Every model failed. The honest answer is which ones were tried and why the key was refused,
    // not the last 404 (which is usually just a retired model name).
    const informative = tried.find((t) => t.status !== 404) ?? tried[tried.length - 1]!;
    const names = tried.map((t) => `${t.model} (${t.status})`).join(", ");
    const ar = typeof document !== "undefined" && document.documentElement.lang === "ar";
    throw new Error(
      ar
        ? `${humanError(informative.status, informative.msg).message}\n\nالموديلات اللي جرّبها التطبيق: ${names}`
        : `${humanError(informative.status, informative.msg).message}\n\nModels tried: ${names}`,
    );
  }
  throw lastErr ?? new Error("No Gemini model available");
}

// Remember the last model that worked so later calls skip failing ones.
const ACTIVE_KEY = "studley.activeModel";
let activeModel: string | null = typeof localStorage !== "undefined" ? localStorage.getItem(ACTIVE_KEY) : null;
// A model remembered by an older build may since have been retired: drop it and start from the
// current chain rather than sending every request to a name Google now refuses.
if (activeModel && !GEMINI_MODELS.includes(activeModel)) {
  activeModel = null;
  try { localStorage.removeItem(ACTIVE_KEY); } catch { /* private mode */ }
}
function rememberModel(m: string) {
  activeModel = m;
  try { localStorage.setItem(ACTIVE_KEY, m); } catch { /* ignore */ }
}

/** Streams text chunks as they are generated; returns the full text. */
export async function geminiStream(
  opts: { contents: Content[] | string; system?: string; key?: string; signal?: AbortSignal; fast?: boolean },
  onChunk: (full: string) => void,
): Promise<string> {
  const key = apiKey(opts.key);
  const contents: Content[] =
    typeof opts.contents === "string" ? [{ role: "user", parts: [{ text: opts.contents }] }] : opts.contents;
  const body: Record<string, unknown> = { contents };
  if (opts.system) body["systemInstruction"] = { parts: [{ text: opts.system }] };
  const chain = opts.fast ? [...GEMINI_LITE, ...GEMINI_MODELS.filter((m) => !GEMINI_LITE.includes(m))] : GEMINI_MODELS;
  // A fast call keeps the lite order even when a heavier model was remembered: the point is speed.
  const order = !opts.fast && activeModel && chain.includes(activeModel) ? [activeModel, ...chain.filter((m) => m !== activeModel)] : chain;
  // The fast path races the lite models instead of queueing behind one slow one.
  if (opts.fast) {
    const hedged = await hedgedLite(body, key, onChunk, opts.signal);
    if (hedged) return hedged;
  }
  let lastErr: Error | null = null;
  // Google answers 404 for a retired model and for a model the key cannot use, so a single 404
  // says nothing about the key. Keep every attempt, and report the one that actually explains it.
  const tried: { model: string; status: number; msg: string }[] = [];
  for (const model of order) {
    let res: Response;
    try {
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), ...(opts.signal ? { signal: opts.signal } : {}) },
      );
    } catch (e) {
      // He stopped it: not a failure, and nothing to report.
      if (opts.signal?.aborted) return "";
      throw humanError(0, (e as Error).message);
    }
    if (!res.ok || !res.body) {
      const data = await res.json().catch(() => ({}));
      const msg: string = data?.error?.message || `HTTP ${res.status}`;
      lastErr = humanError(res.status, msg);
      if (isModelUnavailable(res.status, msg) || isModelOverloaded(res.status, msg)) continue;
      throw lastErr;
    }
    // A fast call must not make the lite model the default for a heavy explanation later.
    if (!opts.fast) rememberModel(model);
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "", full = "";
    for (;;) {
      // Some responses keep delivering after an abort; check it ourselves every chunk.
      if (opts.signal?.aborted) break;
      let done = false;
      let value: Uint8Array | undefined;
      try {
        const chunk = await reader.read();
        done = chunk.done;
        value = chunk.value;
      } catch (e) {
        if (opts.signal?.aborted) break;
        throw e;
      }
      if (done) break;
      if (!value) continue;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const l of lines) {
        if (!l.startsWith("data:")) continue;
        try {
          const j = JSON.parse(l.slice(5));
          const t = j?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
          if (t) { full += t; onChunk(full); }
        } catch { /* partial */ }
      }
    }
    // Stopped mid-answer: keep whatever was already written instead of throwing it away.
    if (opts.signal?.aborted) return full;
    if (full) return full;
    lastErr = new Error("Empty response");
  }
  if (tried.length > 1) {
    // Every model failed. The honest answer is which ones were tried and why the key was refused,
    // not the last 404 (which is usually just a retired model name).
    const informative = tried.find((t) => t.status !== 404) ?? tried[tried.length - 1]!;
    const names = tried.map((t) => `${t.model} (${t.status})`).join(", ");
    const ar = typeof document !== "undefined" && document.documentElement.lang === "ar";
    throw new Error(
      ar
        ? `${humanError(informative.status, informative.msg).message}\n\nالموديلات اللي جرّبها التطبيق: ${names}`
        : `${humanError(informative.status, informative.msg).message}\n\nModels tried: ${names}`,
    );
  }
  throw lastErr ?? new Error("No Gemini model available");
}

/**
 * First-word race between the lite models. Google's queue moves between them minute to minute: one
 * lite model can sit 19 seconds before its first word while the other answers in half a second, so
 * whichever speaks first is the one that answers. The loser is cancelled the moment the winner
 * speaks. Returns null when neither produced a word, so the caller falls back to the normal chain.
 */
async function hedgedLite(
  body: Record<string, unknown>,
  key: string,
  onChunk: (full: string) => void,
  outer?: AbortSignal,
): Promise<string | null> {
  const ctls = GEMINI_LITE.map(() => new AbortController());
  const abortOthers = (keep: number) =>
    ctls.forEach((c, j) => {
      if (j === keep) return;
      try { c.abort(); } catch { /* ignore */ }
    });
  if (outer) outer.addEventListener("abort", () => abortOthers(-1), { once: true });
  let winner: number | null = null;
  const run = (model: string, i: number, delay: number) =>
    new Promise<{ full: string } | null>((resolve) => {
      void (async () => {
        if (delay) await new Promise((r) => setTimeout(r, delay));
        if (ctls[i]!.signal.aborted) return resolve(null);
        try {
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`,
            { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ctls[i]!.signal },
          );
          if (!res.ok || !res.body) return resolve(null);
          const reader = res.body.getReader();
          const dec = new TextDecoder();
          let buf = "", full = "";
          for (;;) {
            let done = false;
            let value: Uint8Array | undefined;
            try {
              const chunk = await reader.read();
              done = chunk.done;
              value = chunk.value;
            } catch {
              return resolve(full ? { full } : null);
            }
            if (done) break;
            if (!value) continue;
            buf += dec.decode(value, { stream: true });
            const lines = buf.split("\n");
            buf = lines.pop() ?? "";
            for (const l of lines) {
              if (!l.startsWith("data:")) continue;
              try {
                const j = JSON.parse(l.slice(5));
                const t = j?.candidates?.[0]?.content?.parts?.filter((p: { thought?: boolean }) => !p.thought).map((p: { text?: string }) => p.text ?? "").join("") ?? "";
                if (!t) continue;
                if (winner === null) { winner = i; abortOthers(i); }
                if (winner !== i) break;
                full += t;
                onChunk(full);
              } catch { /* partial */ }
            }
          }
          return resolve(full ? { full } : null);
        } catch {
          return resolve(null);
        }
      })();
    });
  const [a, b] = await Promise.all([run(GEMINI_LITE[0]!, 0, 0), run(GEMINI_LITE[1] ?? GEMINI_LITE[0]!, 1, 1000)]);
  return (winner === 1 ? b : a)?.full ?? a?.full ?? b?.full ?? null;
}

/** A short answer that must appear immediately: races the lite models and returns the winner. */
export async function geminiQuick(contents: string, system?: string, signal?: AbortSignal): Promise<string> {
  const key = apiKey();
  const body: Record<string, unknown> = { contents: [{ role: "user", parts: [{ text: contents }] }] };
  if (system) body["systemInstruction"] = { parts: [{ text: system }] };
  return (await hedgedLite(body, key, () => {}, signal)) ?? "";
}

export async function gemini(opts: {
  contents: Content[] | string;
  system?: string;
  json?: boolean;
  key?: string;
  /** Preferred model order for this call (e.g. a cheaper model for bulk transcription). */
  models?: string[];
}): Promise<string> {
  const key = apiKey(opts.key);
  const contents: Content[] =
    typeof opts.contents === "string" ? [{ role: "user", parts: [{ text: opts.contents }] }] : opts.contents;
  const body: Record<string, unknown> = { contents };
  if (opts.system) body["systemInstruction"] = { parts: [{ text: opts.system }] };
  if (opts.json) body["generationConfig"] = { responseMimeType: "application/json" };
  return callModels(opts.models ?? GEMINI_MODELS, body, key, (data) => {
    const text: string =
      data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
    return text ? text : null;
  });
}

/** Strip fences, extract outer JSON, repair common model mistakes, then parse. */
export function repairJSON<T>(raw: string): T {
  let t = raw.replace(/```(?:json)?/gi, "").trim();
  const i = t.search(/[[{]/);
  if (i > 0) t = t.slice(i);
  try { return JSON.parse(t) as T; } catch { /* repair below */ }
  let out = "", inStr = false, esc = false;
  const stack: string[] = [];
  for (let k = 0; k < t.length; k++) {
    const c = t[k]!;
    if (inStr) {
      if (esc) { out += c; esc = false; continue; }
      if (c === "\\") { out += c; esc = true; continue; }
      if (c === "\n") { out += "\\n"; continue; }
      if (c === "\r" || c === "\t") { out += " "; continue; }
      if (c === '"') {
        const rest = t.slice(k + 1).match(/^\s*(.)/);
        if (rest && !/[,:}\]]/.test(rest[1]!)) { out += '\\"'; continue; }
        inStr = false;
      }
      out += c; continue;
    }
    if (c === '"') {
      if (/["}\]\d]\s*$/.test(out) || /(true|false|null)\s*$/.test(out)) out += ",";
      inStr = true;
    } else if (c === "{" || c === "[") stack.push(c === "{" ? "}" : "]");
    else if (c === "}" || c === "]") { out = out.replace(/,\s*$/, ""); stack.pop(); out += c; if (!stack.length) break; continue; }
    out += c;
  }
  if (inStr) out += '"';
  out = out.replace(/,\s*$/, "").replace(/:\s*$/, ': null');
  while (stack.length) { out = out.replace(/,\s*$/, ""); out += stack.pop(); }
  out = out.replace(/,(\s*[}\]])/g, "$1");
  return JSON.parse(out) as T;
}

export async function geminiJSON<T>(opts: Parameters<typeof gemini>[0]): Promise<T> {
  let last: unknown;
  for (let a = 0; a < 3; a++) {
    let t: string;
    try { t = await gemini({ ...opts, json: true }); } catch (e) { throw e; }
    try { return repairJSON<T>(t); } catch (e) { last = e; }
  }
  console.warn("JSON parse failed", last);
  const ar = typeof document !== "undefined" && document.documentElement.lang === "ar";
  throw new Error(ar ? "تعذّر قراءة رد الذكاء الاصطناعي. اضغط الزر مرة أخرى لإعادة المحاولة." : "Couldn't read the AI response. Press the button again to retry.");
}

export const langHint = (lang: string) =>
  lang === "ar" ? "Respond in Arabic unless the source clearly requires otherwise." : "Respond in English.";

/* ---------------- native speech (built-in Arabic narration) ---------------- */

function b64ToBytes(b64: string) {
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}

function pcmToWav(pcm: Uint8Array, rate: number) {
  const buf = new ArrayBuffer(44 + pcm.length);
  const v = new DataView(buf);
  const ws = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  ws(0, "RIFF");
  v.setUint32(4, 36 + pcm.length, true);
  ws(8, "WAVE");
  ws(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  ws(36, "data");
  v.setUint32(40, pcm.length, true);
  new Uint8Array(buf).set(pcm, 44);
  return new Blob([buf], { type: "audio/wav" });
}

/** Clean markdown so the narrator does not read symbols aloud. */
export function speechText(s: string) {
  return s
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[*_`>#]/g, "")
    .replace(/==/g, "")
    .replace(/\[Page (\d+)\]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Split long text into narration-sized chunks at sentence boundaries. */
export function speechChunks(s: string, size = 1400, maxChunks = 8) {
  const clean = speechText(s);
  const out: string[] = [];
  let cur = "";
  for (const piece of clean.split(/(?<=[.!?،؛:\n])\s+/)) {
    if ((cur + " " + piece).length > size && cur) {
      out.push(cur.trim());
      cur = "";
    }
    cur += piece + " ";
    if (out.length >= maxChunks) break;
  }
  if (cur.trim() && out.length < maxChunks) out.push(cur.trim());
  return out.length ? out : [clean.slice(0, size)];
}

/** Generate natural Arabic/English narration audio with Gemini's speech model. */
export async function geminiSpeech(text: string, opts?: { voice?: string; key?: string }): Promise<Blob> {
  const key = apiKey(opts?.key);
  const voice = opts?.voice ?? "Kore";
  const body: Record<string, unknown> = {
    contents: [{ role: "user", parts: [{ text: speechText(text).slice(0, 4000) }] }],
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
    },
  };
  return callModels(TTS_MODELS, body, key, (data) => {
    const parts: any[] = data?.candidates?.[0]?.content?.parts ?? [];
    const audio = parts.map((p) => p?.inlineData ?? p?.inline_data).find((p) => p?.data);
    if (!audio?.data) return null;
    const mime: string = audio.mimeType ?? audio.mime_type ?? "audio/L16;rate=24000";
    const bytes = b64ToBytes(audio.data);
    // Newer speech models return a finished WAV file; older ones return headerless PCM.
    // Wrapping a WAV in a second header produces audio the browser cannot decode.
    const isWav = /wav/i.test(mime) || (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46);
    if (isWav) return new Blob([bytes as unknown as BlobPart], { type: "audio/wav" });
    const rate = Number(/rate=(\d+)/.exec(mime)?.[1] ?? 24000);
    return pcmToWav(bytes, rate);
  });
}
