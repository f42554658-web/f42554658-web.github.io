import { createContext, useContext, useEffect, type ReactNode } from "react";
import { KEYS, useLocal } from "./store";

export type Lang = "ar" | "en";

const dict = {
  appTagline: { ar: "مذاكرة أذكى بمفتاحك الخاص", en: "Study smarter with your own key" },
  home: { ar: "البداية", en: "Start" },
  library: { ar: "المكتبة", en: "Library" },
  tutor: { ar: "المدرس الذكي", en: "AI Tutor" },
  flashcards: { ar: "البطاقات", en: "Flashcards" },
  quiz: { ar: "الاختبارات", en: "Quizzes" },
  mindmap: { ar: "خريطة المفاهيم", en: "Mind Map" },
  plan: { ar: "خطة المذاكرة", en: "Study Plan" },
  progress: { ar: "تقدّمي", en: "Progress" },
  exam: { ar: "محاكي الامتحان", en: "Exam Sim" },
  drill: { ar: "التدريب الذكي", en: "Smart Drill" },
  lecture: { ar: "المحاضرة الذكية", en: "Smart Lecture" },
  needKey: { ar: "أضف مفتاح Gemini أولاً للبدء.", en: "Add your Gemini key first to get started." },
  goSetup: { ar: "إعداد المفتاح", en: "Set up key" },
  pickDoc: { ar: "اختر مستنداً", en: "Choose a document" },
  noDocs: { ar: "لا توجد مستندات بعد. أضف ملفاً من المكتبة.", en: "No documents yet. Add one from the Library." },
  generate: { ar: "توليد", en: "Generate" },
  working: { ar: "جارٍ العمل…", en: "Working…" },
  listen: { ar: "استمع", en: "Listen" },
  stop: { ar: "إيقاف", en: "Stop" },
  page: { ar: "صفحة", en: "Page" },
} as const;

type K = keyof typeof dict;

const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void; t: (k: K) => string; tr: (ar: string, en: string) => string }>({
  lang: "ar",
  setLang: () => {},
  t: (k) => dict[k].ar,
  tr: (ar) => ar,
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useLocal<Lang>(KEYS.lang, "ar");
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  }, [lang]);
  return (
    <Ctx.Provider value={{ lang, setLang, t: (k) => dict[k][lang], tr: (ar, en) => (lang === "ar" ? ar : en) }}>
      {children}
    </Ctx.Provider>
  );
}

export const useI18n = () => useContext(Ctx);
