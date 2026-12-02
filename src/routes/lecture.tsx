import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { FileAudio, Pause, Play, RotateCcw, RotateCw, Layers, PenLine, Printer, Trash2 } from "lucide-react";
import { Btn, DocPicker, ErrorNote, LiveTimer, PageTitle, printHtml } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { docContext, KEYS, logActivity, readLocal, uid, useDocs, writeLocal, type Card } from "@/lib/store";
import { geminiJSON, langHint } from "@/lib/gemini";
import { setJob } from "@/lib/examstyle";
import { newCard } from "@/lib/srs";
import { meta } from "@/lib/meta";
import { compressAudio, SAFE_BYTES } from "@/lib/audio-compress";
import { getFile, putFile, delFile } from "@/lib/filestore";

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
type Saved = { id: string; title: string; docId: string; createdAt: number; report: Report; transcript?: { time: string; text: string }[] };
const LECT_KEY = "studley.lectures";
const MAX = 300 * 1024 * 1024;
const toSec = (t?: string) => { if (!t) return NaN; const p = t.split(":").map(Number); return p.reduce((a, b) => a * 60 + b, 0); };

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
    if (file.size > MAX) { setErr(tr("الملف ضخم جداً (أكبر من 300MB).", "File too large (300MB+).")); return; }
    setBusy(true); setErr(null); setMsg("");
    setJob({ title: tr("تحليل المحاضرة", "Lecture"), prog: "…", to: "/lecture" });
    try {
      let audio: File = file;
      if (file.size > SAFE_BYTES) {
        setMsg(tr("جارٍ ضغط التسجيل على جهازك…", "Compressing recording locally…"));
        audio = await compressAudio(file, (p) => setMsg(tr(`جارٍ ضغط التسجيل على جهازك… ${Math.round(p * 100)}%`, `Compressing… ${Math.round(p * 100)}%`)));
        setMsg(tr(`اتضغط من ${(file.size / 1048576).toFixed(1)}MB إلى ${(audio.size / 1048576).toFixed(1)}MB — جارٍ التحليل…`, `Compressed to ${(audio.size / 1048576).toFixed(1)}MB — analysing…`));
        if (audio.size > SAFE_BYTES * 1.4) throw new Error(tr("التسجيل طويل جداً حتى بعد الضغط — قسّمه لجزئين.", "Still too long after compression — split it."));
      }
      const data = await toB64(audio);
      const report = await geminiJSON<Report>({
        contents: [{ role: "user", parts: [
          { inline_data: { mime_type: audio.type || "audio/mpeg", data } },
          { text: `This is a recorded university lecture${doc ? " and below is the matching course material with [Page N] markers (slides = pages)" : ""}. FIRST listen: if the audio has no clear intelligible human speech (silence, noise, music, unintelligible), return exactly {"no_speech":true} and nothing else. Everything (summary, focus, notes, clues, timeline) must come ONLY from what is actually SAID in the audio — never summarise the slides/material on their own; use the material only to map page numbers. Cross-reference what the lecturer SAID with the material. Return JSON {"summary":"3-5 lines","focus":[{"topic","page","time":"mm:ss","why":"repeated / long explanation / emphasised tone"}],"skipped":[{"topic","page"}] (slides passed quickly or said 'read only'/'not included'),"notes":[{"note":"explanation/example/formula the lecturer said that is NOT in the material","page","time"}],"clues":[{"clue":"explicit or implicit exam hint, quote it","time","page"}],"timeline":[{"time","page","topic"}]}. Use page numbers only from the material. ${langHint(lang)}${doc ? `\n\n${docContext(doc, 300000)}` : ""}` },
        ] }],
      });
      if ((report as unknown as { no_speech?: boolean }).no_speech || !report.summary) throw new Error(tr("لم يتم اكتشاف كلام في هذا التسجيل", "No speech detected in this recording"));
      const s: Saved = { id: uid(), title: file.name.replace(/[-_ ]\(?1\)?(?=\.[^.]+$)/, ""), docId, createdAt: Date.now(), report };
      const all = [s, ...readLocal<Saved[]>(LECT_KEY, [])].slice(0, 30);
      writeLocal(LECT_KEY, all); setSaved(all); setCur(s); logActivity("msgs");
      await putFile(`lecture:${s.id}`, audio).catch(() => {}); setMsg("");
      setJob({ title: tr("المحاضرة جاهزة", "Lecture ready"), prog: "", to: "/lecture", done: true });
    } catch (e) { setErr((e as Error).message); setJob({ title: tr("فشل تحليل المحاضرة", "Lecture failed"), prog: "", to: "/lecture", error: (e as Error).message }); } finally { setBusy(false); }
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

  const toMd = (r: Report) => `## ${tr("الملخص", "Summary")}\n${r.summary}\n\n## 🎯 ${tr("نقاط التركيز", "High focus")}\n| ${tr("الموضوع", "Topic")} | ${tr("الصفحة", "Page")} | ${tr("التوقيت", "Time")} | ${tr("السبب", "Why")} |\n|---|---|---|---|\n${r.focus.map((x) => `| ${x.topic} | ${x.page ?? ""} | ${x.time ?? ""} | ${x.why} |`).join("\n")}\n\n## ⏭️ ${tr("ما تم تجاوزه", "Skipped")}\n${r.skipped.map((x) => `- ${x.topic}${pg(x.page)}`).join("\n")}\n\n## 💡 ${tr("ملاحظات الدكتور خارج السلايدات", "Lecturer extra notes")}\n| ${tr("الملاحظة", "Note")} | ${tr("الصفحة", "Page")} | ${tr("التوقيت", "Time")} |\n|---|---|---|\n${r.notes.map((x) => `| ${x.note} | ${x.page ?? ""} | ${x.time ?? ""} |`).join("\n")}\n\n## ⚠️ ${tr("تلميحات الامتحان", "Exam clues")}\n${r.clues.map((x) => `- ${x.clue}${pg(x.page)}${x.time ? ` ⏱️ ${x.time}` : ""}`).join("\n")}\n\n## ⏱️ ${tr("الخط الزمني", "Timeline")}\n| ${tr("التوقيت", "Time")} | ${tr("الصفحة", "Page")} | ${tr("الموضوع", "Topic")} |\n|---|---|---|\n${r.timeline.map((x) => `| ${x.time} | ${x.page ?? ""} | ${x.topic} |`).join("\n")}`;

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
              <button onClick={() => { const all = saved.filter((x) => x.id !== s.id); delFile(`lecture:${s.id}`).catch(() => {}); writeLocal(LECT_KEY, all); setSaved(all); if (cur?.id === s.id) setCur(all[0] ?? null); }}><Trash2 className="h-3 w-3" /></button>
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

function Transcript({ cur, busy, jump, now, onSave }: { cur: Saved; busy: boolean; jump: (t?: string) => void; now: number; onSave: (t: { time: string; text: string }[]) => void }) {
  const { tr } = useI18n();
  const [work, setWork] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const tx = cur.transcript;
  const run = async () => {
    setWork(true); setErr(null);
    try {
      const b = await getFile(`lecture:${cur.id}`);
      if (!b) throw new Error(tr("التسجيل غير محفوظ على هذا الجهاز", "Recording not stored on this device"));
      const data = await toB64(b as File);
      const r = await geminiJSON<{ segments: { time: string; text: string }[] }>({
        contents: [{ role: "user", parts: [
          { inline_data: { mime_type: b.type || "audio/mpeg", data } },
          { text: `Transcribe this lecture VERBATIM, every word the speaker says, in the original spoken language (Egyptian Arabic / English terms as spoken). Split into paragraphs of ~30-60 seconds, each starting with its timestamp mm:ss. Return JSON {"segments":[{"time":"mm:ss","text":"..."}]}.` },
        ] }],
      });
      onSave(r.segments ?? []);
    } catch (e) { setErr((e as Error).message); } finally { setWork(false); }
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

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="rounded-2xl border border-border bg-card p-4"><h3 className="mb-2 font-bold">{title}</h3><ul className="list-disc space-y-1 ps-5 text-sm">{children}</ul></div>;
}
