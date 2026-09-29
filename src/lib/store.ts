import { useCallback, useEffect, useState } from "react";

const EVT = "studley-store";

export function readLocal<T>(key: string, init: T): T {
  if (typeof window === "undefined") return init;
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : init;
  } catch {
    return init;
  }
}

export function writeLocal<T>(key: string, value: T) {
  localStorage.setItem(key, JSON.stringify(value));
  window.dispatchEvent(new CustomEvent(EVT, { detail: key }));
}

export function useLocal<T>(key: string, init: T) {
  const [val, setVal] = useState<T>(init);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setVal(readLocal(key, init));
    setReady(true);
    const h = (e: Event) => {
      const k = (e as CustomEvent).detail ?? (e as StorageEvent).key;
      if (k === key) setVal(readLocal(key, init));
    };
    window.addEventListener(EVT, h);
    window.addEventListener("storage", h);
    return () => {
      window.removeEventListener(EVT, h);
      window.removeEventListener("storage", h);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const set = useCallback(
    (next: T | ((p: T) => T)) => {
      const cur = readLocal(key, init);
      const v = typeof next === "function" ? (next as (p: T) => T)(cur) : next;
      writeLocal(key, v);
      setVal(v);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
  return [val, set, ready] as const;
}

export type Doc = {
  id: string;
  title: string;
  type: "pdf" | "youtube" | "text";
  url?: string;
  pages: string[];
  summary?: string;
  questions?: string[];
  subject?: string | undefined;
  createdAt: number;
};


export type Card = {
  id: string;
  docId: string;
  front: string;
  back: string;
  page?: number | undefined;
  ease: number;
  interval: number;
  reps: number;
  due: number;
  lapses: number;
  again?: number;
  hard?: number;
  good?: number;
  easy?: number;
};


export type ChatMsg = { role: "user" | "model"; text: string };

export type QuizResult = { id: string; docId: string; docTitle: string; date: number; right: number; total: number };

export const KEYS = {
  apiKey: "studley.apiKey",
  docs: "studley.docs",
  cards: "studley.cards",
  lang: "studley.lang",
  plan: "studley.plan",
  quizResults: "studley.quizResults",
  focus: "studley.focus",
  chat: (docId: string) => `studley.chat.${docId}`,
};

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export function useDocs() {
  return useLocal<Doc[]>(KEYS.docs, []);
}

export function docContext(d: Doc, max = 400000) {
  let s = d.pages.map((p, i) => `[Page ${i + 1}]\n${p}`).join("\n\n");
  if (s.length > max) s = s.slice(0, max);
  return s;
}

/** Context for several files at once, labelled so citations stay traceable. */
export function multiContext(list: Doc[], max = 700000) {
  const per = Math.max(20000, Math.floor(max / Math.max(1, list.length)));
  return list.map((d) => `=== FILE: "${d.title}" ===\n${docContext(d, per)}`).join("\n\n");
}

export type DayActivity = { min: number; cards: number; answered: number; correct: number; msgs: number };
export const ACTIVITY_KEY = "studley.activity";
export const todayKey = () => new Date().toISOString().slice(0, 10);
export function logActivity(field: keyof DayActivity, n = 1) {
  if (typeof window === "undefined") return;
  const all = readLocal<Record<string, DayActivity>>(ACTIVITY_KEY, {});
  const k = todayKey();
  const d = all[k] ?? { min: 0, cards: 0, answered: 0, correct: 0, msgs: 0 };
  d[field] += n;
  all[k] = d;
  writeLocal(ACTIVITY_KEY, all);
}
export const AUTO_EXPLAIN_KEY = "studley.autoExplain";
export const bankKey = (docId: string) => `studley.bank.${docId}`;

/** Subjects / study groups the user creates to group similar files. */
export const SUBJECTS_KEY = "studley.subjects";
/** A question handed from another page to the tutor (mind map, reports). */
export const ASK_KEY = "studley.ask";
/** Docs pre-selected for a shared multi-file tutor session. */
export const MULTI_KEY = "studley.multiDocs";

export type Weakness = { docId: string; docTitle: string; topic: string; page?: number | undefined; date: number };
export const WEAK_KEY = "studley.weakness";
export function logWeakness(items: Weakness[]) {
  if (typeof window === "undefined" || !items.length) return;
  const all = readLocal<Weakness[]>(WEAK_KEY, []);
  writeLocal(WEAK_KEY, [...items, ...all].slice(0, 120));
}
export function weaknessSummary(max = 25) {
  const all = readLocal<Weakness[]>(WEAK_KEY, []);
  return all
    .slice(0, max)
    .map((w) => `- "${w.docTitle}": ${w.topic}${w.page ? ` (p. ${w.page})` : ""}`)
    .join("\n");
}

