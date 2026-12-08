import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useLocal } from "@/lib/store";

export type Level = "std" | "hard" | "traps";
export type Style = "fill" | "recall" | "deep" | "case" | "essay" | "tf" | "diff" | "ar" | "neg";
export type Blueprint = { level: Level; styles: Style[] };

export const LEVELS: { id: Level; ar: string; en: string; p: string }[] = [
  { id: "std", ar: "🟢 مراجعة وتثبيت", en: "🟢 Standard", p: "STANDARD difficulty: clear questions, clearly distinct options, one reasoning step." },
  { id: "hard", ar: "🟠 فاينل جامعي", en: "🟠 Professor", p: "HARD university-final difficulty: multi-step reasoning, very close options built from common student mistakes, misleading details in stems." },
  { id: "traps", ar: "🔥 فخاخ فقط", en: "🔥 Traps only", p: "EXTREME difficulty: target rare exceptions, wording tricks, absolute words (always/never), numbers and details 90% of students get wrong." },
];

export const STYLES: { id: Style; ar: string; en: string; p: string }[] = [
  { id: "fill", ar: "✏️ أكمل الفراغ", en: "✏️ Fill the blank", p: 'fill-in-the-blank: a precise scientific sentence with a key term replaced by "____" (type "fill" or mcq with 4 close options)' },
  { id: "recall", ar: "🔹 سطحية مباشرة", en: "🔹 Direct recall", p: 'direct recall of definitions, facts and numbers (mcq or fill with "____")' },
  { id: "deep", ar: "🧠 عميقة وتحليلية", en: "🧠 Deep", p: "deep analytical mcq linking concepts from different pages (Bloom analysis/evaluation)" },
  { id: "case", ar: "🩺 سيناريوهات وحالات", en: "🩺 Case scenarios", p: "case scenario mcq: a realistic 2-4 line case then ask for the diagnosis/decision/first step/error" },
  { id: "essay", ar: "📝 مقالية", en: "📝 Essay", p: 'essay questions (type "essay") with a detailed rubric' },
  { id: "tf", ar: "⚖️ صواب وخطأ بفخاخ", en: "⚖️ True/False traps", p: 'true/false as mcq with options exactly ["صح","خطأ"] (or ["True","False"]), statements subtly altered by one word or hidden exception' },
  { id: "diff", ar: "🔍 مقارنة وتمييز دقيق", en: "🔍 Differentiation", p: "differentiation mcq between very similar concepts students confuse" },
  { id: "ar", ar: "⚡ سبب ونتيجة", en: "⚡ Assertion & reason", p: "assertion-reason mcq: 'Assertion: ... Reason: ...' with the 4 standard options (both true & reason explains / both true & not explaining / A true R false / A false)" },
  { id: "neg", ar: "🚫 استثناء ونفي", en: "🚫 Except / negative", p: 'negative stems mcq: "All of the following are true EXCEPT" / "Which is NOT"' },
];

export const BP_KEY = "studley.blueprint";
export const DEFAULT_BP: Blueprint = { level: "hard", styles: ["deep", "case", "neg", "ar"] };

export function bpPrompt(bp: Blueprint): string {
  const lv = LEVELS.find((l) => l.id === bp.level) ?? LEVELS[1]!;
  const st = (bp.styles.length ? bp.styles : DEFAULT_BP.styles).map((s) => STYLES.find((x) => x.id === s)!).filter(Boolean);
  return `${lv.p} Use ONLY these question styles, distributed evenly: ${st.map((s, i) => `(${i + 1}) ${s.p}`).join("; ")}. STRICT CONTENT GUARD: ask ONLY about the scientific/academic content. NEVER ask about the doctor/author/lecturer name, book title, faculty, university, edition, copyright, slide/page numbers, chapter numbers or headers/footers. Do NOT reveal the style or hint at the trick inside the question text. Every explanation must say why the right answer is right AND why each tempting wrong option is a trap, with the page.`;
}

export function BlueprintPicker() {
  const [bp, setBp] = useLocal<Blueprint>(BP_KEY, DEFAULT_BP);
  const ar = typeof document !== "undefined" && document.documentElement.lang !== "en";
  const toggle = (s: Style) => setBp({ ...bp, styles: bp.styles.includes(s) ? bp.styles.filter((x) => x !== s) : [...bp.styles, s] });
  const chip = (on: boolean) => `rounded-full border px-3 py-1 text-sm ${on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"}`;
  return (
    <div className="mb-4 space-y-3 rounded-3xl border border-border bg-card p-4">
      <div className="flex flex-wrap gap-2">
        {LEVELS.map((l) => <button key={l.id} onClick={() => setBp({ ...bp, level: l.id })} className={chip(bp.level === l.id)}>{ar ? l.ar : l.en}</button>)}
      </div>
      <div className="flex flex-wrap gap-2">
        {STYLES.map((s) => <button key={s.id} onClick={() => toggle(s.id)} className={chip(bp.styles.includes(s.id))}>{ar ? s.ar : s.en}</button>)}
      </div>
    </div>
  );
}

/* ---------- background job (survives page navigation) ---------- */
type Job = { title: string; prog: string; to: string; done?: boolean; error?: string } | null;
let job: Job = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
export function setJob(j: Job) { job = j; emit(); }

/** The running job is remembered on the device, so a reload can say what was cut off. */
export const JOB_KEY = "studley.job";
let checkedLeftover = false;
function checkLeftover() {
  if (checkedLeftover || typeof localStorage === "undefined") return;
  checkedLeftover = true;
  try {
    const raw = localStorage.getItem(JOB_KEY);
    if (!raw) return;
    localStorage.removeItem(JOB_KEY);
    const j = JSON.parse(raw) as { title?: string; to?: string; at?: number };
    if (!j?.title || !j.to || !j.at || Date.now() - j.at > 6 * 3600_000) return;
    const ar = typeof document !== "undefined" && document.documentElement.lang === "ar";
    job = {
      title: j.title,
      prog: "",
      to: j.to,
      error: ar
        ? "الشغل ده اتقطع لأن الصفحة اتعملها تحديث قبل ما يخلص — افتح الصفحة وابدأه تاني."
        : "That job was cut off by a page reload before it finished — open the page and start it again.",
    };
  } catch {
    /* a broken leftover must never stop the app */
  }
}

export function useJob() {
  const [, f] = useState(0);
  useEffect(() => { checkLeftover(); const s = () => f((x) => x + 1); subs.add(s); f((x) => x + 1); return () => { subs.delete(s); }; }, []);
  return job;
}

export function JobPill() {
  const j = useJob();
  if (!j) return null;
  return (
    <Link
      to={j.to}
      onClick={() => (j.done || j.error) && setJob(null)}
      title={j.error ? j.error : j.title}
      className="flex min-w-0 shrink items-center gap-1 rounded-full border border-border bg-muted px-2 py-1 text-xs"
    >
      {j.done ? "✅" : j.error ? "⚠️" : <Loader2 className="h-3 w-3 animate-spin" />}
      <span className="hidden max-w-[9rem] truncate sm:inline">{j.title}</span>
      {j.error ? <span className="max-w-[9rem] truncate text-destructive">{j.error}</span> : null}
      {!j.done && !j.error ? <span>{j.prog}</span> : null}
    </Link>
  );
}
