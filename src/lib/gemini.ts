import { KEYS, readLocal } from "./store";

// Ordered fallback chain — starts with the model Google itself recommends
// (its retirement notice for gemini-2.0-flash says "use gemini-3.8-flash").
// If one is unavailable (404) or overloaded (503/429), the next is tried.
export const GEMINI_MODELS = ["gemini-3.8-flash", "gemini-2.5-flash", "gemini-2.5-flash-lite"];
export const GEMINI_MODEL = GEMINI_MODELS[0];

// Native speech models (Arabic-capable, device independent).
export const TTS_MODELS = ["gemini-3.8-flash-preview-tts", "gemini-2.5-flash-preview-tts", "gemini-2.5-pro-preview-tts"];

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

function apiKey(k?: string) {
  const key = k ?? readLocal<string>(KEYS.apiKey, "");
  if (!key) throw new Error("NO_KEY");
  return key;
}

function buildBody(
  model: string,
  o: { contents: Content[]; system?: string | undefined; json?: boolean | undefined; think?: boolean | undefined },
) {
  const body: Record<string, unknown> = { contents: o.contents };
  if (o.system) body["systemInstruction"] = { parts: [{ text: o.system }] };
  const gen: Record<string, unknown> = {};
  if (o.json) gen["responseMimeType"] = "application/json";
  // "Thinking" only exists on 2.5/3.x models; disabling it makes replies far faster.
  if (o.think !== true && /^gemini-(2\.5|3\.)/.test(model)) gen["thinkingConfig"] = { thinkingBudget: 0 };
  if (Object.keys(gen).length) body["generationConfig"] = gen;
  return body;
}

async function callModels<T>(
  models: string[],
  body: Record<string, unknown> | ((model: string) => Record<string, unknown>),
  key: string,
  pick: (data: any) => T | null,
): Promise<T> {
  let lastErr: Error | null = null;
  for (const model of models) {
    const payload = typeof body === "function" ? body(model) : body;
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) },
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg: string = data?.error?.message || `HTTP ${res.status}`;
      lastErr = new Error(msg);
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
    return out;
  }
  throw lastErr ?? new Error("No Gemini model available");
}

export async function gemini(opts: {
  contents: Content[] | string;
  system?: string;
  json?: boolean;
  think?: boolean;
  key?: string;
}): Promise<string> {
  const key = apiKey(opts.key);
  const contents: Content[] =
    typeof opts.contents === "string" ? [{ role: "user", parts: [{ text: opts.contents }] }] : opts.contents;
  return callModels(
    GEMINI_MODELS,
    (model) => buildBody(model, { contents, system: opts.system, json: opts.json, think: opts.think }),
    key,
    (data) => {
      const text: string =
        data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
      return text ? text : null;
    },
  );
}

export async function geminiJSON<T>(opts: Parameters<typeof gemini>[0]): Promise<T> {
  const t = await gemini({ ...opts, json: true, think: opts.think ?? true });
  const cleaned = t.replace(/^```(json)?/i, "").replace(/```$/, "").trim();
  return JSON.parse(cleaned) as T;
}

/**
 * Streaming variant of `gemini`: calls `onDelta` with each arriving text chunk
 * so the UI can render the reply live. Falls back through GEMINI_MODELS the
 * same way, but only before any text has been emitted.
 */
export async function geminiStream(opts: {
  contents: Content[] | string;
  system?: string;
  think?: boolean;
  key?: string;
  onDelta: (chunk: string) => void;
}): Promise<string> {
  const key = apiKey(opts.key);
  const contents: Content[] =
    typeof opts.contents === "string" ? [{ role: "user", parts: [{ text: opts.contents }] }] : opts.contents;
  let lastErr: Error | null = null;
  for (const model of GEMINI_MODELS) {
    const payload = buildBody(model, { contents, system: opts.system, think: opts.think });
    let res: Response;
    try {
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) },
      );
    } catch (e) {
      lastErr = e as Error;
      continue;
    }
    if (!res.ok || !res.body) {
      const data = await res.json().catch(() => ({}));
      const msg: string = data?.error?.message || `HTTP ${res.status}`;
      lastErr = new Error(msg);
      if (isModelUnavailable(res.status, msg) || isModelOverloaded(res.status, msg)) continue;
      throw lastErr;
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let full = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line.startsWith("data:")) continue;
          const payloadLine = line.slice(5).trim();
          if (!payloadLine || payloadLine === "[DONE]") continue;
          try {
            const chunk = JSON.parse(payloadLine);
            const t: string =
              chunk?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
            if (t) {
              full += t;
              opts.onDelta(t);
            }
          } catch {
            /* incomplete JSON line — ignore */
          }
        }
      }
    } catch (e) {
      if (full) return full; // keep whatever arrived before the stream broke
      throw e;
    }
    if (full) return full;
    lastErr = new Error("Empty response");
  }
  throw lastErr ?? new Error("No Gemini model available");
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
    const rate = Number(/rate=(\d+)/.exec(mime)?.[1] ?? 24000);
    return pcmToWav(b64ToBytes(audio.data), rate);
  });
}
