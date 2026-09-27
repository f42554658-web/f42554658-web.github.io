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
  folderId?: string | undefined;
  url?: string;
  pages: string[];
  summary?: string;
  questions?: string[];
  createdAt: number;
};

export type StudyFolder = { id: string; name: string; createdAt: number };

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
};

export type ChatMsg = { role: "user" | "model"; text: string };

export type QuizResult = { id: string; docId: string; docTitle: string; date: number; right: number; total: number };

export const KEYS = {
  apiKey: "studley.apiKey",
  docs: "studley.docs",
  folders: "studley.folders",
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

/** Split a document into page-preserving chunks so AI covers every part of the file. */
export function docChunks(d: Doc, size = 12000): string[] {
  const out: string[] = [];
  let cur = "";
  d.pages.forEach((p, i) => {
    const part = `[Page ${i + 1}]\n${p}\n\n`;
    if (cur && cur.length + part.length > size) { out.push(cur); cur = ""; }
    cur += part.length > size * 2 ? part.slice(0, size * 2) : part;
  });
  if (cur.trim()) out.push(cur);
  return out;
}
