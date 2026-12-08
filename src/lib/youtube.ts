import { geminiJSON, langHint } from "./gemini";
import { uid, type Doc } from "./store";

/** The first YouTube link in a message, or null. */
export function ytUrlIn(text: string): string | null {
  const m = (text || "").match(/https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/)[\w-]{6,}/i);
  return m ? m[0] : null;
}

/**
 * Transcribes a public lecture video into a library document.
 * Lives here, not in the library page, so the assistant can start it too.
 */
export async function importYouTube(url: string, lang: string, onProgress?: (line: string) => void): Promise<Doc> {
  onProgress?.("reading the video");
  const r = await geminiJSON<{ title: string; transcript: string[]; summary: string; questions: string[] }>({
    contents: [
      {
        role: "user",
        parts: [
          { file_data: { file_uri: url.trim() } },
          {
            text: `Transcribe this lecture video. Return JSON {"title": string, "transcript": string[] (split into sections of roughly 2-3 minutes each, in the video's language), "summary": string (structured markdown summary), "questions": string[] (8 study questions)}. ${langHint(lang)} for summary and questions.`,
          },
        ],
      },
    ],
  });
  if (!r.transcript?.length) throw new Error("The video returned no transcript — it may be private or have no speech.");
  return {
    id: uid(),
    title: r.title || "YouTube",
    type: "youtube",
    url: url.trim(),
    pages: r.transcript,
    summary: r.summary,
    questions: r.questions ?? [],
    createdAt: Date.now(),
  };
}
