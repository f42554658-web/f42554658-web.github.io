import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { FileAudio, Layers, PenLine, Printer, Trash2 } from "lucide-react";
import { Btn, DocPicker, ErrorNote, PageTitle, printHtml } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { docContext, KEYS, logActivity, readLocal, uid, useDocs, writeLocal, type Card } from "@/lib/store";
import { geminiJSON, langHint } from "@/lib/gemini";
import { newCard } from "@/lib/srs";
import { meta } from "@/lib/meta";

export const Route = createFileRoute("/lecture")({
  head: () => meta("المحاضرة الذكية — Studley AI", "ارفع تسجيل المحاضرة مع السلايدات واعرف ركّز الدكتور على إيه، عدّى إيه، وقال ملاحظات فين."),
  component: Lecture,
});

type Report = {
  summary: string;
  focus: { topic: string; page?: number; time?: string; why: string }[];
  skipped: { topic: string; page?: number }[];
  notes: { note: string; page?: number; time?: string }[];
  clues: { clue: string; time?: string; page?: number }[];
  timeline: { time: string; page?: number; topic: string }[];
};
type Saved = { id: string; title: string; docId: string; createdAt: number; report: Report };
const LECT_KEY = "studley.lectures";
const MAX = 20 * 1024 * 1024;

const toB64 = (f: File) => new Promise<string>((ok, bad) => { const r = new FileReader(); r.onerror = () => bad(new Error("read failed")); r.onload = () => ok((r.result as string).split(",")[1]!); r.readAsDataURL(f); });

function Lecture() {
  const { lang, tr, t } = useI18n();
  const [docs] = useDocs();
  const [docId, setDocId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [saved, setSaved] = useState<Saved[]>(() => readLocal(LECT_KEY, []));
  const [cur, setCur] = useState<Saved | null>(saved[0] ?? null);
  const doc = docs.find((d) => d.id === docId);

  const analyse = async () => {
    if (!file) return;
    if (file.size > MAX) { setErr(tr("الملف أكبر من 20MB — اضغطه أو قسّمه لأجزاء (مثلاً MP3 بجودة 64kbps).", "File over 20MB — compress or split it.")); return; }
    setBusy(true); setErr(null); setMsg("");
    try {
      const data = await toB64(file);
      const report = await geminiJSON<Report>({
        contents: [{ role: "user", parts: [
          { inline_data: { mime_type: file.type || "audio/mpeg", data } },
          { text: `This is a recorded university lecture${doc ? " and below is the matching course material with [Page N] markers (slides = pages)" : ""}. Cross-reference what the lecturer SAID with the material. Return JSON {"summary":"3-5 lines","focus":[{"topic","page","time":"mm:ss","why":"repeated / long explanation / emphasised tone"}],"skipped":[{"topic","page"}] (slides passed quickly or said 'read only'/'not included'),"notes":[{"note":"explanation/example/formula the lecturer said that is NOT in the material","page","time"}],"clues":[{"clue":"explicit or implicit exam hint, quote it","time","page"}],"timeline":[{"time","page","topic"}]}. Use page numbers only from the material. ${langHint(lang)}${doc ? `\n\n${docContext(doc, 300000)}` : ""}` },
        ] }],
      });
      const s: Saved = { id: uid(), title: file.name, docId, createdAt: Date.now(), report };
      const all = [s, ...readLocal<Saved[]>(LECT_KEY, [])].slice(0, 30);
      writeLocal(LECT_KEY, all); setSaved(all); setCur(s); logActivity("chats");
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  const pg = (p?: number) => (p ? ` [${tr("ص", "p")} ${p}]` : "");
  const tm = (x?: string) => (x ? ` ⏱️ ${x}` : "");

  const toMd = (r: Report) => `## ${tr("الملخص", "Summary")}\n${r.summary}\n\n## 🎯 ${tr("نقاط التركيز", "High focus")}\n| ${tr("الموضوع", "Topic")} | ${tr("الصفحة", "Page")} | ${tr("التوقيت", "Time")} | ${tr("السبب", "Why")} |\n|---|---|---|---|\n${r.focus.map((x) => `| ${x.topic} | ${x.page ?? ""} | ${x.time ?? ""} | ${x.why} |`).join("\n")}\n\n## ⏭️ ${tr("ما تم تجاوزه", "Skipped")}\n${r.skipped.map((x) => `- ${x.topic}${pg(x.page)}`).join("\n")}\n\n## 💡 ${tr("ملاحظات الدكتور خارج السلايدات", "Lecturer extra notes")}\n| ${tr("الملاحظة", "Note")} | ${tr("الصفحة", "Page")} | ${tr("التوقيت", "Time")} |\n|---|---|---|\n${r.notes.map((x) => `| ${x.note} | ${x.page ?? ""} | ${x.time ?? ""} |`).join("\n")}\n\n## ⚠️ ${tr("تلميحات الامتحان", "Exam clues")}\n${r.clues.map((x) => `- ${x.clue}${pg(x.page)}${tm(x.time)}`).join("\n")}\n\n## ⏱️ ${tr("الخط الزمني", "Timeline")}\n| ${tr("التوقيت", "Time")} | ${tr("الصفحة", "Page")} | ${tr("الموضوع", "Topic")} |\n|---|---|---|\n${r.timeline.map((x) => `| ${x.time} | ${x.page ?? ""} | ${x.topic} |`).join("\n")}`;

  const toCards = () => {
    if (!cur) return;
    const cards = readLocal<Card[]>(KEYS.cards, []);
    const add = cur.report.notes.map((n) => newCard({ id: uid(), docId: cur.docId, front: tr("ملاحظة الدكتور: ", "Lecturer note: ") + n.note.slice(0, 60) + "…", back: n.note, page: n.page }));
    writeLocal(KEYS.cards, [...cards, ...add]); setMsg(tr(`أُضيفت ${add.length} بطاقة`, `${add.length} cards added`));
  };
  const toEssays = async () => {
    if (!cur || !cur.report.clues.length) return;
    setBusy(true); setErr(null);
    try {
      const d = docs.find((x) => x.id === cur.docId);
      const r = await geminiJSON<{ questions: { question: string; answer: string; keywords: string[]; page?: number }[] }>({
        contents: `Turn each lecturer exam hint into an essay exam question with a complete model answer (markdown bullets, **bold** key terms) and keywords. Return JSON {"questions":[{"question","answer","keywords":[],"page"}]}. ${langHint(lang)}\nHints: ${JSON.stringify(cur.report.clues)}${d ? `\n\n${docContext(d, 200000)}` : ""}`,
      });
      const key = cur.docId || "lecture";
      const all = readLocal<Record<string, unknown[]>>("studley.essays", {});
      all[key] = [...r.questions.map((q) => ({ ...q, id: uid(), source: "file" })), ...(all[key] ?? [])];
      writeLocal("studley.essays", all);
      setMsg(tr(`أُضيف ${r.questions.length} سؤال لبنك المقالي (التدريب الذكي)`, `${r.questions.length} essay questions added`));
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  const r = cur?.report;
  return (
    <div className="space-y-4">
      <PageTitle title={t("lecture")} sub={tr("ارفع تسجيل المحاضرة واختار السلايدات — هنطلعلك اللي الدكتور ركّز عليه.", "Upload a lecture recording and its slides.")} />
      <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border p-6 hover:bg-muted">
          <FileAudio className="h-5 w-5" /> {file ? file.name : tr("ارفع التسجيل (MP3 / M4A / WAV / AAC — حتى 20MB)", "Upload recording (up to 20MB)")}
          <input type="file" accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <p className="text-sm text-muted-foreground">{tr("ملف المادة المقابل (اختياري لكن مهم للربط بأرقام الصفحات):", "Matching material (recommended):")}</p>
        <DocPicker value={docId} onChange={setDocId} />
        <Btn onClick={analyse} disabled={!file || busy}>{busy ? tr("جارٍ تحليل المحاضرة… (قد يأخذ دقيقة)", "Analysing…") : tr("حلّل المحاضرة", "Analyse lecture")}</Btn>
        <ErrorNote error={err} />
        {msg && <p className="text-sm text-primary">{msg}</p>}
      </div>

      {saved.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {saved.map((s) => (
            <span key={s.id} className={`flex items-center gap-1 rounded-xl border px-3 py-1 text-sm ${cur?.id === s.id ? "border-primary bg-secondary" : "border-border"}`}>
              <button onClick={() => setCur(s)}>{s.title}</button>
              <button onClick={() => { const all = saved.filter((x) => x.id !== s.id); writeLocal(LECT_KEY, all); setSaved(all); if (cur?.id === s.id) setCur(all[0] ?? null); }}><Trash2 className="h-3 w-3" /></button>
            </span>
          ))}
        </div>
      )}

      {r && cur && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Btn variant="outline" onClick={toEssays} disabled={busy || !r.clues.length}><PenLine className="h-4 w-4" /> {tr("حوّل التلميحات لأسئلة مقالية", "Clues → essays")}</Btn>
            <Btn variant="outline" onClick={toCards} disabled={!r.notes.length}><Layers className="h-4 w-4" /> {tr("الملاحظات → فلاش كاردز", "Notes → flashcards")}</Btn>
            <Btn variant="outline" onClick={() => printHtml(cur.title, toMd(r), lang === "ar" ? "rtl" : "ltr")}><Printer className="h-4 w-4" /> {tr("اطبع التقرير", "Print report")}</Btn>
          </div>
          <Section title={tr("الملخص", "Summary")}><p>{r.summary}</p></Section>
          <Section title={`🎯 ${tr("ركّز عليها الدكتور", "High focus")}`}>{r.focus.map((x, i) => <li key={i}><b>{x.topic}</b>{pg(x.page)}{tm(x.time)} — <span className="text-muted-foreground">{x.why}</span></li>)}</Section>
          <Section title={`⏭️ ${tr("عدّاها / قراءة فقط", "Skipped")}`}>{r.skipped.map((x, i) => <li key={i}>{x.topic}{pg(x.page)}</li>)}</Section>
          <Section title={`💡 ${tr("ملاحظات قالها ومش في السلايدات", "Extra notes")}`}>{r.notes.map((x, i) => <li key={i}>{x.note}{pg(x.page)}{tm(x.time)}</li>)}</Section>
          <Section title={`⚠️ ${tr("تلميحات الامتحان", "Exam clues")}`}>{r.clues.map((x, i) => <li key={i}>{x.clue}{pg(x.page)}{tm(x.time)}</li>)}</Section>
          <Section title={`⏱️ ${tr("الخط الزمني", "Timeline")}`}>{r.timeline.map((x, i) => <li key={i}><span className="font-mono">{x.time}</span>{pg(x.page)} — {x.topic}</li>)}</Section>
        </div>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="rounded-2xl border border-border bg-card p-4"><h3 className="mb-2 font-bold">{title}</h3><ul className="list-disc space-y-1 ps-5 text-sm">{children}</ul></div>;
}
