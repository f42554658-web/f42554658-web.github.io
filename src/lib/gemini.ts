import { KEYS, readLocal } from "./store";

export const GEMINI_MODEL = "gemini-2.5-flash";

type Part = { text: string } | { file_data: { file_uri: string; mime_type?: string } };
type Content = { role: "user" | "model"; parts: Part[] };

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
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(key)}`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
  const text: string =
    data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
  if (!text) throw new Error("Empty response");
  return text;
}

export async function geminiJSON<T>(opts: Parameters<typeof gemini>[0]): Promise<T> {
  const t = await gemini({ ...opts, json: true });
  const cleaned = t.replace(/^```(json)?/i, "").replace(/```$/, "").trim();
  return JSON.parse(cleaned) as T;
}

export const langHint = (lang: string) =>
  lang === "ar" ? "Respond in Arabic unless the source clearly requires otherwise." : "Respond in English.";
