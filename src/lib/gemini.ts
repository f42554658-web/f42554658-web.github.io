import { KEYS, readLocal } from "./store";

// Ordered fallback chain: if a model is unavailable (404 / not found) or
// temporarily overloaded (503 / high demand), the next one is tried automatically.
export const GEMINI_MODELS = ["gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-2.0-flash", "gemini-1.5-flash"];
export const GEMINI_MODEL = GEMINI_MODELS[0];

type Part = { text: string } | { file_data: { file_uri: string; mime_type?: string } };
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

export async function gemini(opts: {
  contents: Content[] | string;
  system?: string;
  json?: boolean;
  key?: string;
}): Promise<string> {
  const key = opts.key ?? readLocal<string>(KEYS.apiKey, "");
  if (!key) throw new Error("NO_KEY");
  const contents: Content[] =
    typeof opts.contents === "string"
      ? [{ role: "user", parts: [{ text: opts.contents }] }]
      : opts.contents;
  const body: Record<string, unknown> = { contents };
  if (opts.system) body["systemInstruction"] = { parts: [{ text: opts.system }] };
  if (opts.json) body["generationConfig"] = { responseMimeType: "application/json" };

  let lastErr: Error | null = null;
  for (const model of GEMINI_MODELS) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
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
    const text: string =
      data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
    if (!text) {
      lastErr = new Error("Empty response");
      continue;
    }
    return text;
  }
  throw lastErr ?? new Error("No Gemini model available");
}

export async function geminiJSON<T>(opts: Parameters<typeof gemini>[0]): Promise<T> {
  const t = await gemini({ ...opts, json: true });
  const cleaned = t.replace(/^```(json)?/i, "").replace(/```$/, "").trim();
  return JSON.parse(cleaned) as T;
}

export const langHint = (lang: string) =>
  lang === "ar" ? "Respond in Arabic unless the source clearly requires otherwise." : "Respond in English.";
