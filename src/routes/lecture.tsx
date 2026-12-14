import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { FileAudio, Pause, Play, RotateCcw, RotateCw, Layers, PenLine, Printer, Trash2 } from "lucide-react";
import { Btn, DocPicker, ErrorNote, LiveTimer, PageTitle, printHtml } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { docContext, KEYS, logActivity, readLocal, uid, useDocs, writeLocal, type Card, type Doc } from "@/lib/store";
import { geminiJSON, langHint } from "@/lib/gemini";
import { runJob } from "@/lib/jobs";
import { newCard } from "@/lib/srs";
import { meta } from "@/lib/meta";
import { buildReport, extractQuestions, secOf, transcribeAll, type QMissing, type Question } from "@/lib/lecture";
import { getFile, putFile, delFile } from "@/lib/filestore";
import { humanFail } from "@/lib/fail";

export const Route = createFileRoute("/lecture")({
  head: () => meta("المحاضرة الذكية — Studley AI", "ارفع تسجيل المحاضرة مع السلايدات واعرف ركّز الدكتور على إيه، عدّى إيه، وقال ملاحظات فين."),
  component: Lecture,
});

type Point = { point: string; time?: string; page?: number; why?: string; quote?: string };
type Report = {
  summary: string;
  /** What he stressed or warned about, what he said is coming in the exam, and what he said is not. */
  emphasis?: Point[];
  examComing?: Point[];
  notComing?: Point[];
  focus: { topic: string; page?: number; time?: string; why: string }[];
  skipped: { topic: string; page?: number }[];
  notes: { note: string; page?: number; time?: string }[];
  clues: { clue: string; time?: string; page?: number }[];
  timeline: { time: string; page?: number; topic: string }[];
};
type Saved = { id: string; title: string; docId: string; createdAt: number; report: Report; transcript?: { time: string; text: string }[]; questions?: Question[]; qMissing?: QMissing[]; qPass?: { first: number; second: number }; qCover?: { lastSeg?: string; lastQuestion?: string; parts?: number } };
const LECT_KEY = "studley.lectures";
const MAX = 300 * 1024 * 1024;
const toSec = (t?: string) => { if (!t) return NaN; const p = t.split(":").map(Number); return p.reduce((a, b) => a * 60 + b, 0); };

function Lecture() {
  const { lang, tr, t } = useI18n();
  const [docs] = useDocs();
  const [docId, setDocId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [prog, setProg] = useState<{ done: number; total: number; stage: string } | null>(null);
  const [saved, setSaved] = useState<Saved[]>(() => readLocal(LECT_KEY, []));
  const [cur, setCur] = useState<Saved | null>(saved[0] ?? null);
  const doc = docs.find((d) => d.id === docId);

  /** One tap for every lecture he already saved: the same questions file, filled for each. */
  const [qAll, setQAll] = useState<string | null>(null);
  const extractAll = async () => {
    const list = readLocal<Saved[]>(LECT_KEY, []);
    const todo = list.filter((s) => s.transcript?.length);
    let done = 0;
    for (const s of todo) {
      done += 1;
      setQAll(tr(`أسئلة ${done}/${todo.length} — ${s.title}`, `Questions ${done}/${todo.length} — ${s.title}`));
      try {
        const d = docs.find((x) => x.id === s.docId);
        const run = await extractQuestions(s.transcript!, d ? docContext(d, 60000) : "", lang, {
          onProgress: ({ part, total }) => setQAll(tr(`أسئلة ${done}/${todo.length} — جزء ${part}/${total}`, `Questions ${done}/${todo.length} — part ${part}/${total}`)),
        });
        const next = { ...s, questions: run.questions, qMissing: run.missing, qPass: { first: run.firstPass, second: run.secondPass } };
        const all = readLocal<Saved[]>(LECT_KEY, []).map((x) => (x.id === s.id ? next : x));
        writeLocal(LECT_KEY, all);
        setSaved(all);
        setCur((c) => (c && c.id === s.id ? next : c));
      } catch {
        // One lecture failing must not stop the rest.
      }
    }
    setQAll(null);
  };

  const analyse = async () => {
    if (!file) return;
    if (file.size > MAX) { setErr(tr("الملف ضخم جداً (أكبر من 300MB).", "File too large (300MB+).")); return; }
    setBusy(true); setErr(null); setMsg("");
    try {
      const s = await runJob({
        title: tr("تحليل المحاضرة", "Lecture"),
        to: "/lecture",
        run: async (progress) => {
          const transcript = await transcribeAll(file, doc, lang, (d, t, stage) => {
            const line = stage === "preparing" ? tr("بجهّز التسجيل", "Preparing the recording") : tr("بيفرّغ كلام الدكتور", "Transcribing");
            setProg({ done: d, total: t, stage: line });
            progress(t ? `${d}/${t} — ${line}` : line);
          });
          if (!transcript.length) throw new Error(tr("مفيش كلام مسموع في التسجيل ده. اتأكد إن فيه صوت وجرّب تاني.", "No audible speech in this recording. Check it has sound and try again."));
          setProg({ done: 0, total: 1, stage: tr("بيقرا المحاضرة ويحدد المهم", "Reading the lecture for what matters") });
          progress(tr("بيقرا المحاضرة ويحدد المهم", "Reading the lecture for what matters"));
          const report = await buildReport(transcript, doc ? docContext(doc, 300000) : "", lang);
          if (!report.summary) throw new Error(tr("التفريغ طلع، بس التحليل مرجعش ملخص. جرّب «حلّل المحاضرة» تاني.", "The transcript came through, but the analysis returned no summary. Try Analyse lecture again."));
          const made: Saved = { id: uid(), title: file.name.replace(/[-_ ]\(?1\)?(?=\.[^.]+$)/, ""), docId, createdAt: Date.now(), report, transcript };
          // Saved inside the job: the lecture is kept even if he moves to another page while it runs.
          writeLocal(LECT_KEY, [made, ...readLocal<Saved[]>(LECT_KEY, [])].slice(0, 30));
          await putFile(`lecture:${made.id}`, file).catch(() => {});
          return made;
        },
      });
      setSaved(readLocal<Saved[]>(LECT_KEY, []));
      setCur(s);
      logActivity("msgs");
      setMsg("");
    } catch (e) { setErr(humanFail((e as Error).message, lang)); } finally { setBusy(false); setProg(null); }
  };

  const audioRef = useRef<HTMLAudioElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  useEffect(() => {
    let url: string | null = null; let live = true;
    (async () => {
      const b = cur ? await getFile(`lecture:${cur.id}`).catch(() => undefined) : file ?? undefined;
      if (!live) return;
      url = b ? URL.createObjectURL(b) : null; setSrc(url);
    })();
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [cur?.id, file]);
  useEffect(() => { if (audioRef.current) audioRef.current.playbackRate = rate; }, [rate, src]);
  const jump = (t?: string) => { const a = audioRef.current, s = toSec(t); if (!a || isNaN(s)) return; a.currentTime = s; void a.play(); };
  const fmt = (x: number) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, "0")}`;
  const pg = (p?: number) => (p ? ` [${tr("ص", "p")} ${p}]` : "");
  const tm = (x?: string) => (x ? <button onClick={() => jump(x)} disabled={!src} className="ms-1 rounded-md bg-secondary px-1.5 font-mono text-xs text-primary hover:bg-primary hover:text-primary-foreground disabled:opacity-60">▶ {x}</button> : null);
  const activeIdx = cur ? cur.report.timeline.reduce((a, x, i) => (toSec(x.time) <= now ? i : a), -1) : -1;

  const toMd = (r: Report) => `## ${tr("الملخص", "Summary")}\n${r.summary}\n\n## 🎯 ${tr("نقاط التركيز", "High focus")}\n| ${tr("الموضوع", "Topic")} | ${tr("الصفحة", "Page")} | ${tr("التوقيت", "Time")} | ${tr("السبب", "Why")} |\n|---|---|---|---|\n${r.focus.map((x) => `| ${x.topic} | ${x.page ?? ""} | ${x.time ?? ""} | ${x.why} |`).join("\n")}\n\n## 🎯 ${tr("اللي ركّز عليه ونبّه عليه", "Stressed and warned about")}
${(r.emphasis ?? []).map((x) => `- ${x.point}${pg(x.page)}${x.time ? ` ⏱️ ${x.time}` : ""}${x.why ? ` — ${x.why}` : ""}`).join("\n")}

## 📌 ${tr("قال إنه جاي في الامتحان", "Said it is coming in the exam")}
${(r.examComing ?? []).map((x) => `- ${x.point}${pg(x.page)}${x.time ? ` ⏱️ ${x.time}` : ""}${x.quote ? ` — «${x.quote}»` : ""}`).join("\n")}

## 🚫 ${tr("قال إنه مش جاي", "Said it is not coming")}
${(r.notComing ?? []).map((x) => `- ${x.point}${pg(x.page)}${x.time ? ` ⏱️ ${x.time}` : ""}${x.quote ? ` — «${x.quote}»` : ""}`).join("\n")}

## ⏭️ ${tr("ما تم تجاوزه", "Skipped")}\n${r.skipped.map((x) => `- ${x.topic}${pg(x.page)}`).join("\n")}\n\n## 💡 ${tr("ملاحظات الدكتور خارج السلايدات", "Lecturer extra notes")}\n| ${tr("الملاحظة", "Note")} | ${tr("الصفحة", "Page")} | ${tr("التوقيت", "Time")} |\n|---|---|---|\n${r.notes.map((x) => `| ${x.note} | ${x.page ?? ""} | ${x.time ?? ""} |`).join("\n")}\n\n## ⚠️ ${tr("تلميحات الامتحان", "Exam clues")}\n${r.clues.map((x) => `- ${x.clue}${pg(x.page)}${x.time ? ` ⏱️ ${x.time}` : ""}`).join("\n")}\n\n## ⏱️ ${tr("الخط الزمني", "Timeline")}\n| ${tr("التوقيت", "Time")} | ${tr("الصفحة", "Page")} | ${tr("الموضوع", "Topic")} |\n|---|---|---|\n${r.timeline.map((x) => `| ${x.time} | ${x.page ?? ""} | ${x.topic} |`).join("\n")}`;

  const toCards = () => {
    if (!cur) return;
    // Cards hang off a file; with no file linked they would be saved into a deck nobody can open.
    if (!cur.docId) { setErr(tr("المحاضرة دي مش مربوطة بملف، فالكروت مش هتلاقيها في أي ديك. اربطها بملف الأول.", "This lecture is not linked to a file, so the cards would not show in any deck. Link it to a file first.")); return; }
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
      const qs = (Array.isArray(r.questions) ? r.questions : []).filter((q) => q && String(q.question ?? "").trim());
      if (!qs.length) throw new Error(tr("الموديل مرجّعش أسئلة من التلميحات دي — جرّب تاني.", "The model returned no questions from these hints — try again."));
      const key = cur.docId || "lecture";
      const all = readLocal<Record<string, unknown[]>>("studley.essays", {});
      all[key] = [...qs.map((q) => ({ ...q, id: uid(), source: "file" })), ...(all[key] ?? [])];
      writeLocal("studley.essays", all);
      setMsg(tr(`أُضيف ${qs.length} سؤال لبنك المقالي (التدريب الذكي)`, `${qs.length} essay questions added`));
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  const r = cur?.report;
  return (
    <div className="space-y-4">
      <PageTitle title={t("lecture")} sub={tr("ارفع تسجيل المحاضرة واختار السلايدات — هنطلعلك اللي الدكتور ركّز عليه.", "Upload a lecture recording and its slides.")} />
      <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border p-6 hover:bg-muted">
          <FileAudio className="h-5 w-5" /> {file ? file.name : tr("ارفع التسجيل (MP3 / M4A / WAV / AAC — ساعتين وأكتر)", "Upload recording (MP3 / M4A / WAV / AAC — a full two-hour lecture)")}
          <input type="file" accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <p className="text-sm text-muted-foreground">{tr("ملف المادة المقابل (اختياري لكن مهم للربط بأرقام الصفحات):", "Matching material (recommended):")}</p>
        <DocPicker value={docId} onChange={setDocId} allowNone />
        {!doc ? <p className="text-xs text-muted-foreground">{tr("بدون ملف: التفريغ والتحليل من التسجيل لوحده، ومن غير أرقام صفحات.", "No file: the transcript and the analysis come from the recording alone, with no slide pages.")}</p> : null}
        <Btn onClick={analyse} disabled={!file || busy}>{busy ? tr("جارٍ تحليل المحاضرة…", "Analysing…") : tr("حلّل المحاضرة", "Analyse lecture")}</Btn>
        {prog ? <Progress done={prog.done} total={prog.total} stage={prog.stage} /> : null}
        <ErrorNote error={err} />
        {msg && <p className="text-sm text-primary">{msg}</p>}
      </div>

      {saved.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {saved.map((s) => (
            <span key={s.id} className={`flex items-center gap-1 rounded-xl border px-3 py-1 text-sm ${cur?.id === s.id ? "border-primary bg-secondary" : "border-border"}`}>
              <button onClick={() => setCur(s)}>{s.title}</button>
              <button onClick={() => { const all = saved.filter((x) => x.id !== s.id); delFile(`lecture:${s.id}`).catch(() => {}); writeLocal(LECT_KEY, all); setSaved(all); if (cur?.id === s.id) setCur(all[0] ?? null); }}><Trash2 className="h-3 w-3" /></button>
            </span>
          ))}
        </div>
      )}

      {saved.some((s) => s.transcript?.length) ? (
        <Btn variant="outline" onClick={() => void extractAll()} disabled={!!qAll || busy}>
          {qAll ? <LiveTimer active stage={qAll} /> : tr("استخرج أسئلة الدكتور لكل المحاضرات المحفوظة", "Extract the doctor's questions for every saved lecture")}
        </Btn>
      ) : null}

      {r && cur && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Btn variant="outline" onClick={toEssays} disabled={busy || !r.clues.length}><PenLine className="h-4 w-4" /> {tr("حوّل التلميحات لأسئلة مقالية", "Clues → essays")}</Btn>
            <Btn variant="outline" onClick={toCards} disabled={!r.notes.length}><Layers className="h-4 w-4" /> {tr("الملاحظات → فلاش كاردز", "Notes → flashcards")}</Btn>
            <Btn variant="outline" onClick={() => printHtml(cur.title, toMd(r), lang === "ar" ? "rtl" : "ltr")}><Printer className="h-4 w-4" /> {tr("اطبع التقرير", "Print report")}</Btn>
          </div>
          <Questions
            cur={cur}
            busy={busy}
            jump={jump}
            onSave={(list, missing, pass, cover) => {
              const s: Saved = { ...cur, questions: list, ...(pass ? { qPass: pass } : {}), ...(cover ? { qCover: cover } : {}), ...(missing?.length ? { qMissing: missing } : { qMissing: undefined as unknown as QMissing[] }) };
              const all = readLocal<Saved[]>(LECT_KEY, []).map((x) => (x.id === s.id ? s : x));
              writeLocal(LECT_KEY, all);
              setSaved(all);
              setCur(s);
            }}
          />
          <Transcript cur={cur} busy={busy} jump={jump} now={now} onSave={(tx) => { const s = { ...cur, transcript: tx }; const all = readLocal<Saved[]>(LECT_KEY, []).map((x) => (x.id === s.id ? s : x)); writeLocal(LECT_KEY, all); setSaved(all); setCur(s); }} />
          {src && (
            <div className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-2xl border border-primary bg-card p-3 shadow">
              <audio ref={audioRef} src={src} onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
              <Btn variant="ghost" onClick={() => { const a = audioRef.current; if (a) a.currentTime = Math.max(0, a.currentTime - 10); }}><RotateCcw className="h-4 w-4" /> 10</Btn>
              <Btn onClick={() => { const a = audioRef.current; if (a) (a.paused ? a.play() : a.pause()); }}>{playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}</Btn>
              <Btn variant="ghost" onClick={() => { const a = audioRef.current; if (a) a.currentTime += 10; }}>10 <RotateCw className="h-4 w-4" /></Btn>
              <input type="range" min={0} max={audioRef.current?.duration || 0} step={1} value={now} onChange={(e) => { if (audioRef.current) audioRef.current.currentTime = Number(e.target.value); }} className="min-w-32 flex-1 accent-primary" />
              <span className="font-mono text-xs">{fmt(now)}</span>
              {[1, 1.25, 1.5, 2].map((v) => <button key={v} onClick={() => setRate(v)} className={`rounded-lg border px-2 py-0.5 text-xs ${rate === v ? "border-primary bg-secondary" : "border-border"}`}>{v}x</button>)}
              {activeIdx >= 0 && cur.report.timeline[activeIdx] && <p className="w-full text-xs text-muted-foreground">🔊 {tr("الدكتور دلوقتي في:", "Now:")} {cur.report.timeline[activeIdx]!.topic}{pg(cur.report.timeline[activeIdx]!.page)}</p>}
            </div>
          )}
          <Section title={tr("الملخص", "Summary")}><p>{r.summary}</p></Section>
          {(r.emphasis?.length ?? 0) > 0 && (
            <Section title={`🎯 ${tr("اللي ركّز عليه ونبّه عليه", "Stressed and warned about")}`}>
              {r.emphasis!.map((x, i) => <li key={i}><b>{x.point}</b>{pg(x.page)}{tm(x.time)}{x.why ? <span className="text-muted-foreground"> — {x.why}</span> : null}</li>)}
            </Section>
          )}
          {(r.examComing?.length ?? 0) > 0 && (
            <Section title={`📌 ${tr("قال إنه جاي في الامتحان", "Said it is coming in the exam")}`}>
              {r.examComing!.map((x, i) => <li key={i}><b>{x.point}</b>{pg(x.page)}{tm(x.time)}{x.quote ? <span className="text-muted-foreground"> — «{x.quote}»</span> : null}</li>)}
            </Section>
          )}
          {(r.notComing?.length ?? 0) > 0 && (
            <Section title={`🚫 ${tr("قال إنه مش جاي", "Said it is not coming")}`}>
              {r.notComing!.map((x, i) => <li key={i}><b>{x.point}</b>{pg(x.page)}{tm(x.time)}{x.quote ? <span className="text-muted-foreground"> — «{x.quote}»</span> : null}</li>)}
            </Section>
          )}
          <Section title={`🎯 ${tr("ركّز عليها الدكتور", "High focus")}`}>{r.focus.map((x, i) => <li key={i}><b>{x.topic}</b>{pg(x.page)}{tm(x.time)} — <span className="text-muted-foreground">{x.why}</span></li>)}</Section>
          <Section title={`⏭️ ${tr("عدّاها / قراءة فقط", "Skipped")}`}>{r.skipped.map((x, i) => <li key={i}>{x.topic}{pg(x.page)}</li>)}</Section>
          <Section title={`💡 ${tr("ملاحظات قالها ومش في السلايدات", "Extra notes")}`}>{r.notes.map((x, i) => <li key={i}>{x.note}{pg(x.page)}{tm(x.time)}</li>)}</Section>
          <Section title={`⚠️ ${tr("تلميحات الامتحان", "Exam clues")}`}>{r.clues.map((x, i) => <li key={i}>{x.clue}{pg(x.page)}{tm(x.time)}</li>)}</Section>
          <Section title={`⏱️ ${tr("الخط الزمني", "Timeline")}`}>{r.timeline.map((x, i) => <li key={i} className={i === activeIdx && playing ? "rounded-md bg-secondary font-semibold" : ""}>{tm(x.time)}{pg(x.page)} — {x.topic}</li>)}</Section>
        </div>
      )}
    </div>
  );
}

/** ملف أسئلة الدكتور: كل سؤال قاله، بوقته، وتحميله وطبعه. */
function Questions({ cur, busy, jump, onSave }: { cur: Saved; busy: boolean; jump: (t?: string) => void; onSave: (q: Question[], missing?: QMissing[], pass?: { first: number; second: number }, cover?: Saved["qCover"]) => void }) {
  const { tr, lang } = useI18n();
  const [work, setWork] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [prog, setProg] = useState("");
  const [docs] = useDocs();
  const qs = cur.questions ?? [];
  const missing = cur.qMissing ?? [];
  /** Reads the whole transcript, or only the parts that came back empty last time. */
  const run = async (only?: QMissing[]) => {
    if (!cur.transcript?.length) return;
    setWork(true);
    setErr(null);
    setProg("");
    try {
      const d = docs.find((x) => x.id === cur.docId);
      const out = await extractQuestions(cur.transcript, d ? docContext(d, 60000) : "", lang, {
        ...(only?.length ? { only } : {}),
        ...(only?.length ? { seed: cur.questions ?? [] } : {}),
        onProgress: ({ part, total, upTo }) =>
          setProg(tr(`بيقرا جزء ${part} من ${total}${upTo ? ` — لحد ${upTo}` : ""}…`, `Reading part ${part} of ${total}${upTo ? ` — up to ${upTo}` : ""}…`)),
        // Whatever is read so far is saved at once, so a part that stalls later cannot take it away.
        onPartial: (list) => onSave(list, missing),
      });
      onSave(out.questions, out.missing, { first: out.firstPass, second: out.secondPass }, { ...(out.lastSeg ? { lastSeg: out.lastSeg } : {}), ...(out.questions.length ? { lastQuestion: out.questions[out.questions.length - 1]!.time } : {}), parts: out.parts });
    } catch (e) {
      setErr(humanFail((e as Error).message, lang));
    } finally {
      setWork(false);
      setProg("");
    }
  };
  const asText = () =>
    qs
      .map((x, i) => `${i + 1}) ${x.q}${x.time ? `  [${x.time}]` : ""}${x.kind === "exam" ? `  (${tr("قال إنها جاية في الامتحان", "said it is coming in the exam")})` : ""}${x.answer ? `\n   ${tr("الإجابة", "Answer")}: ${x.answer}` : ""}`)
      .join("\n\n");
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([asText()], { type: "text/plain;charset=utf-8" }));
    a.download = `${cur.title}-questions.txt`;
    a.click();
  };
  const asMd = () =>
    `# ${tr("أسئلة الدكتور", "The doctor's questions")} — ${cur.title}\n\n` +
    qs.map((x, i) => `${i + 1}. **${x.q}**${x.time ? ` (${x.time})` : ""}${x.kind === "exam" ? ` ⭐ ${tr("قال إنها جاية في الامتحان", "said it is coming in the exam")}` : ""}${x.answer ? `\n   - ${x.answer}` : ""}`).join("\n");
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="font-bold">❓ {tr("أسئلة الدكتور", "The doctor's questions")}</h3>
        <Btn variant="outline" onClick={() => void run()} disabled={work || busy || !cur.transcript?.length}>
          {work ? <LiveTimer active stage={prog || tr("بجمع أسئلته…", "Collecting his questions…")} /> : qs.length ? tr("حدّث الأسئلة", "Refresh") : tr("استخرج أسئلة الدكتور", "Extract his questions")}
        </Btn>
        {qs.length ? (
          <>
            <Btn variant="ghost" onClick={() => void navigator.clipboard.writeText(asText())}>{tr("نسخ", "Copy")}</Btn>
            <Btn variant="ghost" onClick={download}>{tr("تحميل .txt", "Download .txt")}</Btn>
            <Btn variant="ghost" onClick={() => printHtml(cur.title, asMd(), lang === "ar" ? "rtl" : "ltr")}>{tr("اطبع / PDF", "Print / PDF")}</Btn>
          </>
        ) : null}
      </div>
      {work ? <p className="mb-2 rounded-lg bg-muted px-3 py-2 text-sm text-primary">{prog || tr("بيبدأ…", "Starting…")}</p> : null}
      <ErrorNote error={err} />
      {(() => {
        // Works from what is already saved, so a lecture extracted before this build shows it too.
        const lastSeg = cur.transcript?.[cur.transcript.length - 1]?.time ?? cur.qCover?.lastSeg;
        const lastQ = qs[qs.length - 1]?.time ?? cur.qCover?.lastQuestion;
        if (!lastSeg || !cur.transcript?.length) return null;
        const left = (secOf(lastSeg) || 0) - (secOf(lastQ) || 0);
        const from = lastQ ?? cur.transcript[0]!.time;
        if (left <= 120 && !missing.length) {
          // Nothing left in the transcript: if the lecture is longer, the transcript is the limit.
          return (
            <p className="mb-2 rounded-xl border border-border bg-muted p-3 text-sm text-muted-foreground">
              {tr(
                `الأسئلة وصلت لآخر التفريغ (${lastSeg}). لو المحاضرة أطول من كده، التفريغ نفسه محتاج يكمّل الأول — من «التفريغ الحرفي» تحت.`,
                `The questions reach the end of the transcript (${lastSeg}). If the lecture is longer, the transcript itself needs to be finished first — from "Full transcript" below.`,
              )}
            </p>
          );
        }
        return (
          <div className="mb-2 rounded-xl border border-primary/50 bg-secondary/40 p-3 text-sm">
            <p className="font-semibold">
              {tr(`فاضل من ${from} لـ ${lastSeg}`, `${from} to ${lastSeg} is still unread`)}
            </p>
            <p className="text-muted-foreground">{tr("يكمّل من آخر جزء وقف عنده، ويضيف على اللي موجود.", "Continues from the last part it reached and adds to what is already here.")}</p>
            <Btn variant="outline" onClick={() => void run([{ from, to: lastSeg }])} disabled={work || busy} className="mt-2">
              {tr("كمّل باقي الأجزاء", "Continue the rest")}
            </Btn>
          </div>
        );
      })()}
      {missing.length ? (
        <div className="mb-2 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-sm">
          <p className="font-semibold text-amber-700 dark:text-amber-400">
            {tr("الأسئلة دي مش كاملة: فيه أجزاء من المحاضرة مارجعتش.", "This list is not complete: some parts of the lecture did not come back.")}
          </p>
          <p className="text-muted-foreground">
            {tr("ناقص من ", "Missing from ")}
            {missing.map((m) => `${m.from} → ${m.to}`).join(" · ")}
          </p>
          <Btn variant="outline" onClick={() => void run(missing)} disabled={work || busy} className="mt-2">
            {tr("كمّل الأجزاء الناقصة", "Finish the missing parts")}
          </Btn>
        </div>
      ) : null}
      {!cur.transcript?.length ? (
        <p className="text-sm text-muted-foreground">{tr("الأسئلة بتتطلع من كلام الدكتور، ففرّغ المحاضرة الأول من القسم اللي تحت.", "The questions come from what he said, so transcribe the lecture first (section below).")}</p>
      ) : !qs.length ? (
        <p className="text-sm text-muted-foreground">{tr("لسه ما استخرجتش. دوس الزرار وهتلاقي كل سؤال قاله هنا.", "Not extracted yet. Tap the button and every question he asked shows up here.")}</p>
      ) : (
        <ol className="list-decimal space-y-2 ps-5 text-sm leading-7">
          {qs.map((x, i) => (
            <li key={i}>
              <b>{x.q}</b>
              {x.time ? <button onClick={() => jump(x.time)} className="ms-2 rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-primary">▶ {x.time}</button> : null}
              {x.kind === "exam" ? <span className="ms-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-xs text-amber-600 dark:text-amber-400">{tr("قال إنها جاية في الامتحان", "Said it is coming in the exam")}</span> : null}
              {x.kind === "hint" ? <span className="ms-2 rounded bg-sky-500/15 px-1.5 py-0.5 text-xs text-sky-600 dark:text-sky-400">{tr("نبّه إنها مهمة", "Flagged as important")}</span> : null}
              {x.page ? <span className="ms-2 text-xs text-muted-foreground">ص {x.page}</span> : null}
              {x.answer ? <p className="text-muted-foreground">{tr("إجابته", "His answer")}: {x.answer}</p> : null}
            </li>
          ))}
        </ol>
      )}
      {cur.qCover?.lastSeg ? (
        <p className="mt-2 text-xs text-muted-foreground">
          {tr(
            `التغطية: التفريغ بيوصل لحد ${cur.qCover.lastSeg} (${cur.qCover.parts ?? "?"} أجزاء)، وآخر سؤال عند ${cur.qCover.lastQuestion ?? "—"}.`,
            `Coverage: the transcript runs to ${cur.qCover.lastSeg} (${cur.qCover.parts ?? "?"} parts), last question at ${cur.qCover.lastQuestion ?? "—"}.`,
          )}
          {cur.qCover.lastQuestion && secOf(cur.qCover.lastQuestion) + 180 < secOf(cur.qCover.lastSeg) ? (
            <span className="text-amber-600 dark:text-amber-400">
              {" "}
              {tr("الأسئلة واقفة قبل آخر التفريغ — دوس «كمّل الأجزاء الناقصة» فوق.", "The questions stop before the end of the transcript — use the button above.")}
            </span>
          ) : null}
        </p>
      ) : null}
      {qs.length ? (
        <p className="mt-2 text-xs text-muted-foreground">
          {tr(`عدد الأسئلة: ${qs.length}`, `${qs.length} questions`)}
          {cur.qPass ? tr(` — التمريرة الأولى ${cur.qPass.first}، والتانية زوّدت ${cur.qPass.second}`, ` — first pass ${cur.qPass.first}, second pass added ${cur.qPass.second}`) : null}
        </p>
      ) : null}
    </div>
  );
}

function Transcript({ cur, busy, jump, now, onSave }: { cur: Saved; busy: boolean; jump: (t?: string) => void; now: number; onSave: (t: { time: string; text: string }[]) => void }) {
  const { tr, lang } = useI18n();
  const [work, setWork] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const tx = cur.transcript;
  const [docs] = useDocs();
  const [prog, setProg] = useState<{ done: number; total: number; stage: string } | null>(null);
  const run = async () => {
    setWork(true); setErr(null); setProg({ done: 0, total: 0, stage: tr("بجهّز التسجيل", "Preparing the recording") });
    try {
      const segs = await runJob({
        title: tr("تفريغ ", "Transcribing ") + cur.title,
        to: "/lecture",
        run: async (progress) => {
          const b = await getFile(`lecture:${cur.id}`);
          if (!b) throw new Error(tr("التسجيل غير محفوظ على هذا الجهاز", "Recording not stored on this device"));
          const out = await transcribeAll(b as File, docs.find((d) => d.id === cur.docId), lang, (d, t, stage) => {
            const line = stage === "preparing" ? tr("بجهّز التسجيل", "Preparing the recording") : tr("بيفرّغ كلام الدكتور", "Transcribing");
            setProg({ done: d, total: t, stage: line });
            progress(t ? `${d}/${t} — ${line}` : line);
          });
          if (!out.length) throw new Error(tr("مفيش كلام مسموع في التسجيل ده. اتأكد إن فيه صوت وجرّب تاني.", "No audible speech in this recording. Check it has sound and try again."));
          // onSave writes to storage, so the transcript lands even if he leaves the page.
          onSave(out);
          return out;
        },
      });
      void segs;
    } catch (e) { setErr(humanFail((e as Error).message, lang)); } finally { setWork(false); setProg(null); }
  };
  const all = tx?.map((s) => `[${s.time}] ${s.text}`).join("\n\n") ?? "";
  const download = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([all], { type: "text/plain" })); a.download = `${cur.title}-transcript.txt`; a.click(); };
  const list = tx?.filter((s) => !q || s.text.toLowerCase().includes(q.toLowerCase())) ?? [];
  const active = tx ? tx.reduce((a, s, i) => (toSec(s.time) <= now ? i : a), -1) : -1;
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="font-bold">🎙️ {tr("التفريغ الحرفي الكامل", "Full transcript")}</h3>
        <Btn variant="outline" onClick={run} disabled={work || busy}>{work ? <LiveTimer active stage={tr("بيفرّغ كلام الدكتور…", "Transcribing…")} /> : tx ? tr("إعادة التفريغ", "Re-transcribe") : tr("فرّغ المحاضرة كلمة بكلمة", "Transcribe verbatim")}</Btn>
        {tx && <><Btn variant="ghost" onClick={() => void navigator.clipboard.writeText(all)}>{tr("نسخ", "Copy")}</Btn><Btn variant="ghost" onClick={download}>{tr("تحميل .txt", "Download .txt")}</Btn></>}
      </div>
      {prog ? <Progress done={prog.done} total={prog.total} stage={prog.stage} /> : null}
      <ErrorNote error={err} />
      {tx && (
        <>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("ابحث في كلام الدكتور…", "Search transcript…")} className="mb-2 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm" />
          <div className="max-h-96 space-y-2 overflow-y-auto text-sm leading-7">
            {list.map((s) => (
              <p key={s.time + s.text.slice(0, 10)} onClick={() => jump(s.time)} className={`cursor-pointer rounded-lg p-2 hover:bg-muted ${tx[active] === s ? "bg-secondary" : ""}`}>
                <span className="me-2 font-mono text-xs text-primary">▶ {s.time}</span>{s.text}
              </p>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Progress({ done, total, stage }: { done: number; total: number; stage: string }) {
  const pct = total ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return (
    <div className="space-y-1">
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
      </div>
      <p className="text-xs text-muted-foreground">
        {stage} {total ? `— ${done}/${total} (${pct}%)` : ""}
      </p>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="rounded-2xl border border-border bg-card p-4"><h3 className="mb-2 font-bold">{title}</h3><ul className="list-disc space-y-1 ps-5 text-sm">{children}</ul></div>;
}
