import { useLocal } from "@/lib/store";

export type Turn = { role: "user" | "assistant"; text: string; at: number };

export type Logged = {
  at: number;
  intent: "exam" | "cards" | "summary" | "lecture" | "plan" | "open" | "none";
  docTitle: string;
  ok: boolean;
  count?: number;
  error?: string;
};

export type Thread = { turns: Turn[]; log: Logged[] };

export const THREAD_KEY = "studley.assistant.thread";
const MAX_TURNS = 40;
const MAX_LOG = 30;

export function useAssistantThread() {
  return useLocal<Thread>(THREAD_KEY, { turns: [], log: [] });
}

/** Trim what is kept on disk so a long conversation stays small. */
export function trimmed(thread: Thread): Thread {
  return { turns: thread.turns.slice(-MAX_TURNS), log: thread.log.slice(-MAX_LOG) };
}

/** What the assistant is told about itself: what it made, for which file, and what failed. */
export function logForPrompt(thread: Thread): string {
  if (!thread.log.length) return "You have not done anything in this conversation yet.";
  return thread.log
    .slice(-8)
    .map((l) => `- ${l.ok ? "DONE" : "FAILED"}: ${l.intent} on "${l.docTitle}"${l.count ? ` (${l.count} items)` : ""}${l.error ? ` — ${l.error}` : ""}`)
    .join("\n");
}

export function turnsForPrompt(thread: Thread, n = 8): string {
  const recent = thread.turns.slice(-n);
  if (!recent.length) return "(nothing said yet)";
  return recent.map((t) => `${t.role === "user" ? "He" : "You"}: ${t.text}`).join("\n");
}
