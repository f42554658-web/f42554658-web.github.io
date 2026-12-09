import { useCallback, useEffect, useMemo, useState } from "react";
import { detectSection, type Section } from "./classify";
import type { Figure } from "./wikimedia";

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
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    // A phone that has filled its storage used to fail here with a bare exception.
    const ar = typeof document !== "undefined" && document.documentElement.lang === "ar";
    throw new Error(
      ar
        ? "مساحة المتصفح على الجهاز امتلأت، فمقدرتش أحفظ. امسح محاضرة قديمة أو ملف كبير من المكتبة وجرّب تاني."
        : "The browser's storage on this device is full, so it could not save. Delete an old lecture or a big file from the library and try again.",
    );
  }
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
  type: "pdf" | "pptx" | "youtube" | "text" | "images";
  url?: string;
  pages: string[];
  summary?: string;
  questions?: string[];
  subject?: string | undefined;
  /** Which sitting of the subject this file is: "Sec 3", "محاضرة 4", "2026-03-11". Empty when the name carries no marker. */
  section?: Section | undefined;
  createdAt: number;
  /** Drive file id, so re-importing the same folder never duplicates a file. */
  driveId?: string;
  /** The extension the file came in as (ppt, pptx, pdf…), so a row can say which format it is. */
  ext?: string;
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


export type ChatImage = { dataUrl: string; mimeType: string };
/** A picture taken from the student's own file: his material, so no licence line. */
export type FileFigure = { url: string; page: number; doc: string };
/** A picture that goes inside an answer: his own file's page, or an open-source picture. */
export type Picture = { kind: "file"; url: string; page: number; doc: string } | { kind: "web"; fig: Figure };
export type ChatMsg = { role: "user" | "model"; text: string; images?: ChatImage[]; sources?: string[]; pictures?: (Picture | null)[] };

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

/**
 * Documents come back from localStorage, from a restored snapshot, or from an older version of the
 * app. One with a missing "pages" array used to blank the whole library page, so every reader goes
 * through this first.
 */
export function saneDocs(v: unknown): Doc[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((d): d is Record<string, unknown> => Boolean(d) && typeof d === "object")
    .map((d) => {
      const pages = Array.isArray(d["pages"]) ? (d["pages"] as string[]).map((x) => String(x ?? "")) : [];
      const title = String(d["title"] ?? "");
      const stored = d["section"] as Section | undefined;
      const section = stored && stored.kind && stored.label ? stored : detectSection(title, pages[0] ?? "");
      return {
        ...(d as unknown as Doc),
        id: String(d["id"] ?? ""),
        title,
        pages,
        questions: Array.isArray(d["questions"]) ? (d["questions"] as string[]).map((x) => String(x ?? "")) : [],
        ...(section ? { section } : {}),
      };
    })
    .filter((d) => d.id);
}

export function useDocs() {
  const [raw, setRaw] = useLocal<Doc[]>(KEYS.docs, []);
  const docs = useMemo(() => saneDocs(raw), [raw]);
  const set = useCallback((next: Doc[] | ((p: Doc[]) => Doc[])) => setRaw(next as Doc[] | ((p: Doc[]) => Doc[])), [setRaw]);
  return [docs, set] as const;
}

export function docContext(d: Doc, max = 400000) {
  let s = (Array.isArray(d.pages) ? d.pages : []).map((p, i) => `[Page ${i + 1}]\n${p}`).join("\n\n");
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
/**
 * A question bank read back from storage. An older build could leave the key holding
 * `{questions: [...]}` instead of an array; that shape used to blank the quiz page.
 */
export function saneBank<T>(v: unknown): T[] {
  const list = Array.isArray(v)
    ? v
    : v && typeof v === "object" && Array.isArray((v as { questions?: unknown }).questions)
      ? ((v as { questions: unknown[] }).questions)
      : [];
  return list.filter((q): q is T => Boolean(q) && typeof q === "object" && String((q as { question?: unknown }).question ?? "").trim() !== "");
}

export const bankKey = (docId: string) => `studley.bank.${docId}`;

/** Subjects / study groups the user creates to group similar files. */
export const SUBJECTS_KEY = "studley.subjects";
/** A question handed from another page to the tutor (mind map, reports). */
export const ASK_KEY = "studley.ask";
/** Docs pre-selected for a shared multi-file tutor session. */
export const MULTI_KEY = "studley.multiDocs";

/** One answer, kept so progress can show accuracy per topic over time rather than a snapshot. */
export type AnswerLog = { at: number; docId: string; subject?: string | undefined; topic: string; page?: number | undefined; ok: boolean };
export const ANSWERS_KEY = "studley.answers";
export function logAnswer(a: { docId: string; subject?: string | undefined; topic: string; page?: number | undefined; ok: boolean }) {
  if (typeof window === "undefined") return;
  const all = readLocal<AnswerLog[]>(ANSWERS_KEY, []);
  const topic = a.topic.trim().slice(0, 180);
  if (!topic) return;
  all.unshift({ at: Date.now(), docId: a.docId, ...(a.subject ? { subject: a.subject } : {}), topic, ...(a.page ? { page: a.page } : {}), ok: a.ok });
  writeLocal(ANSWERS_KEY, all.slice(0, 2000));
}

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


/** Mistake notebook: every objective question the user got wrong, until mastered. */
export type Mistake = {
  id: string;
  docId: string;
  docTitle: string;
  /** The subject the question came from, so the notebook can be read one subject at a time. */
  subject?: string | undefined;
  type: "mcq" | "fill";
  question: string;
  options?: string[] | undefined;
  answer: number | string;
  explanation?: string | undefined;
  page?: number | undefined;
  yours?: string | undefined;
  streak: number;
  misses: number;
  date: number;
};
export const MISTAKES_KEY = "studley.mistakes";
type MQ = { type: string; question: string; options?: string[] | undefined; answer?: number | string | undefined; explanation?: string | undefined; page?: number | undefined };
export function logMistake(q: MQ, doc: { id: string; title: string; subject?: string | undefined }, yours?: string) {
  if (typeof window === "undefined" || (q.type !== "mcq" && q.type !== "fill") || q.answer === undefined) return;
  const all = readLocal<Mistake[]>(MISTAKES_KEY, []);
  const ex = all.find((m) => m.question === q.question && m.docId === doc.id);
  if (ex) {
    ex.misses++;
    ex.streak = 0;
    ex.date = Date.now();
    ex.yours = yours;
    if (!ex.subject && doc.subject) ex.subject = doc.subject;
  } else {
    all.unshift({ id: uid(), docId: doc.id, docTitle: doc.title, ...(doc.subject ? { subject: doc.subject } : {}), type: q.type, question: q.question, options: q.options, answer: q.answer, explanation: q.explanation, page: q.page, yours, streak: 0, misses: 1, date: Date.now() });
  }
  writeLocal(MISTAKES_KEY, all.slice(0, 300));
}

/** Smart routing hand-off: the tutor preselects a doc for the page it sends you to. */
export const ROUTE_KEY = "studley.routeDoc";
export function handRoute(target: string, docId: string) {
  writeLocal(ROUTE_KEY, { target, docId });
}
export function takeRouteDoc(target: string): string | null {
  if (typeof window === "undefined") return null;
  const r = readLocal<{ target: string; docId: string } | null>(ROUTE_KEY, null);
  if (r?.target === target && r.docId) {
    writeLocal(ROUTE_KEY, null);
    return r.docId;
  }
  return null;
}
