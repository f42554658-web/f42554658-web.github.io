/**
 * The professor's own past exam, kept per subject as a style reference.
 *
 * The questions are generated from the material; this file only tells the writer how that
 * professor phrases, traps and marks. It is text, never a source of answers.
 */
import { useRef, useState } from "react";
import { FileText, Loader2, Upload, X } from "lucide-react";
import { readLocal, useLocal, writeLocal } from "@/lib/store";
import { extractPdfPages } from "@/lib/pdf";
import { deckKind, extractDeckSlides } from "@/lib/pptx";

export const EXAMREF_KEY = "studley.examrefs";
export type ExamRef = { title: string; text: string; at: number };
export type ExamRefs = Record<string, ExamRef>;

export function examRefFor(subject: string): ExamRef | null {
  const all = readLocal<ExamRefs>(EXAMREF_KEY, {});
  const r = all[subject];
  return r && r.text ? r : null;
}

/** The prompt block that makes the writer imitate the professor instead of a generic exam. */
export function examRefPrompt(subject: string, cap = 24000): string {
  const r = examRefFor(subject);
  if (!r) return "";
  return `STYLE REFERENCE — a real past exam by the same professor for this subject ("${r.title}"). Match its question stems, option style, wording habits, difficulty and the way it hides the trap. Do NOT copy its questions verbatim, and never ask about its headers, page numbers, university or the doctor's name. Its facts are not automatically correct answers: the material still decides.\n${r.text.slice(0, cap)}`;
}

export function ExamRefBox({ subject, ar }: { subject: string; ar: boolean }) {
  const [all, setAll] = useLocal<ExamRefs>(EXAMREF_KEY, {});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const cur = subject ? all[subject] : undefined;

  const take = async (f: File) => {
    setBusy(true);
    setErr(null);
    try {
      const name = f.name.toLowerCase();
      const pages = deckKind(name) ? await extractDeckSlides(f) : await extractPdfPages(f);
      const text = pages.join("\n\n").trim();
      if (!text) {
        setErr(ar ? "الملف ده صور مش نص، مقدرتش أقرأ منه." : "That file is images, not text, so I could not read it.");
        return;
      }
      const next = { ...all, [subject]: { title: f.name, text, at: Date.now() } };
      setAll(next);
      writeLocal(EXAMREF_KEY, next);
    } catch {
      setErr(ar ? "الملف مفتحش. جرّب PDF تاني." : "That file would not open. Try another PDF.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-bold">{ar ? "امتحان الدكتور كمرجع" : "The professor's past exam"}</p>
        {cur ? (
          <button
            onClick={() => { const next = { ...all }; delete next[subject]; setAll(next); writeLocal(EXAMREF_KEY, next); }}
            className="rounded-lg p-1 hover:bg-muted"
            aria-label={ar ? "امسح المرجع" : "Remove reference"}
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {ar
          ? "لو معاك امتحان قديم للدكتور، ارفعه هنا فالأسئلة تطلع على مزاجه هو: نفس الصياغة والفخاخ والصعوبة."
          : "Upload a past exam from the same professor and the questions copy his phrasing, traps and difficulty."}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          onClick={() => input.current?.click()}
          disabled={busy || !subject}
          className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-1.5 text-xs font-bold hover:bg-muted disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
          {cur ? (ar ? "استبدل الملف" : "Replace file") : ar ? "ارفع امتحان قديم" : "Upload a past exam"}
        </button>
        {cur ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-1 text-[11px] font-semibold">
            <FileText className="h-3 w-3" /> {cur.title.slice(0, 40)}
          </span>
        ) : null}
      </div>
      {err ? <p className="mt-2 text-xs font-semibold text-destructive">{err}</p> : null}
      <input
        ref={input}
        type="file"
        accept=".pdf,.pptx,.pptm,.ppsx,.ppt,.pps,.pot"
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; e.currentTarget.value = ""; if (f) void take(f); }}
      />
    </div>
  );
}
