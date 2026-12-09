import { useEffect, useRef, useState } from "react";
import { Check, Eye, ImagePlus, Images, Play, Printer, Trash2, X } from "lucide-react";
import { Btn, ErrorNote, MicButton } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { logActivity, readLocal, uid, useDocs, writeLocal } from "@/lib/store";
import { getFile, putFile } from "@/lib/filestore";
import { pdfPageImages, pptxImages, type DocImage } from "@/lib/images";
import { geminiJSON, langHint } from "@/lib/gemini";

export const SPOTTER_KEY = "studley.spotter";
export type Specimen = {
  id: string; img: string; name: string; hallmark: string; similar: { name: string; diff: string }[];
  identifyQ: string; noteQ: string; noteA: string; misses: number; createdAt: number;
};

/** Downscale an image to keep localStorage small. */
function shrink(file: File, max = 900): Promise<string> {
  return new Promise((ok, bad) => {
    const r = new FileReader();
    r.onerror = () => bad(new Error("read failed"));
    r.onload = () => {
      const im = new Image();
      im.onerror = () => bad(new Error("bad image"));
      im.onload = () => {
        const s = Math.min(1, max / Math.max(im.width, im.height));
        const c = document.createElement("canvas");
        c.width = Math.round(im.width * s); c.height = Math.round(im.height * s);
        c.getContext("2d")!.drawImage(im, 0, 0, c.width, c.height);
        ok(c.toDataURL("image/jpeg", 0.78));
      };
      im.src = r.result as string;
    };
    r.readAsDataURL(file);
  });
}

type Graded = { id: string; idOk: boolean; noteScore: number; feedback: string };

export function Spotter() {
  const { lang, tr } = useI18n();
  const [list, setList] = useState<Specimen[]>(() => readLocal(SPOTTER_KEY, []));
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [secs, setSecs] = useState(45);
  const [run, setRun] = useState<Specimen[] | null>(null);
  const [onlyWeak, setOnlyWeak] = useState(false);
  const save = (n: Specimen[]) => {
    try { writeLocal(SPOTTER_KEY, n); setList(n); } catch { setErr(tr("مساحة المتصفح امتلأت — احذف بعض الصور.", "Browser storage full — delete some images.")); }
  };

  const add = async (files: File[] | null) => {
    if (!files?.length) return;
    const imgs: string[] = [];
    for (const f of files) { try { imgs.push(await shrink(f)); } catch { /* skip */ } }
    await addImgs(imgs);
  };

  const addImgs = async (imgs: string[]) => {
    if (!imgs.length) return;
    setErr(null);
    let cur = readLocal<Specimen[]>(SPOTTER_KEY, []);
    for (const [i, img] of imgs.entries()) {
      setBusy(tr(`تحليل الصورة ${i + 1} من ${imgs.length}…`, `Analysing image ${i + 1}/${imgs.length}…`));
      try {
        const r = await geminiJSON<Omit<Specimen, "id" | "img" | "misses" | "createdAt">>({
          contents: [{ role: "user", parts: [
            { inline_data: { mime_type: "image/jpeg", data: img.split(",")[1]! } },
            { text: `You are a practical (OSPE/spotter) exam examiner. Identify this specimen/slide/diagram precisely. Return JSON {"name":"exact scientific name (+ common name)","hallmark":"the ONE visual feature that identifies it at a glance","similar":[{"name":"look-alike","diff":"the single visual difference"}],"identifyQ":"typical identify question for this station","noteQ":"typical short sub-question (function/feature/clinical note)","noteA":"concise model answer"}. ${langHint(lang)}` },
          ] }],
        });
        cur = [{ ...r, similar: r.similar ?? [], id: uid(), img, misses: 0, createdAt: Date.now() }, ...cur];
        save(cur);
      } catch (e) { setErr((e as Error).message); }
    }
    setBusy("");
  };

  const print = (withAns: boolean) => {
    const w = window.open("", "_blank");
    if (!w) return;
    const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
    w.document.write(`<html dir="${lang === "ar" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><title>Spotter Atlas</title><style>body{font-family:system-ui,sans-serif;padding:20px}.s{page-break-inside:avoid;border:1px solid #ccc;border-radius:8px;padding:12px;margin-bottom:14px;display:flex;gap:14px}img{max-width:320px;max-height:260px;border-radius:6px}.l{border-bottom:1px solid #999;height:26px}table{border-collapse:collapse;width:100%;margin-top:6px}td,th{border:1px solid #bbb;padding:4px;font-size:13px}th{background:#e8efe9}</style></head><body><h2>${withAns ? tr("أطلس المراجعة العملية", "Practical review atlas") : tr("ورقة تدريب العملي", "Spotter practice sheet")}</h2>${list.map((s, i) => `<div class="s"><img src="${s.img}"><div style="flex:1"><b>${i + 1}.</b> ${esc(s.identifyQ)}${withAns ? `<p><b>${esc(s.name)}</b></p><p>🎯 ${esc(s.hallmark)}</p><p><b>${esc(s.noteQ)}</b><br>${esc(s.noteA)}</p>${s.similar.length ? `<table><tr><th>${tr("يشبه", "Look-alike")}</th><th>${tr("الفرق الحاسم", "Decisive difference")}</th></tr>${s.similar.map((x) => `<tr><td>${esc(x.name)}</td><td>${esc(x.diff)}</td></tr>`).join("")}</table>` : ""}` : `<div class="l"></div><p>${esc(s.noteQ)}</p><div class="l"></div><div class="l"></div>`}</div></div>`).join("")}</body></html>`);
    w.document.close(); setTimeout(() => w.print(), 400);
  };

  const start = () => {
    const pool = onlyWeak ? list.filter((s) => s.misses > 0) : list;
    if (pool.length) setRun([...pool].sort(() => Math.random() - 0.5).slice(0, 20));
  };

  if (run) return <Exam items={run} secs={secs} onExit={(res) => {
    if (res) {
      const all = readLocal<Specimen[]>(SPOTTER_KEY, []).map((s) => {
        const g = res.find((x) => x.id === s.id);
        return g ? { ...s, misses: g.idOk ? Math.max(0, s.misses - 1) : s.misses + 1 } : s;
      });
      save(all);
    } else setRun(null);
  }} onClose={() => setRun(null)} />;

  const weak = list.filter((s) => s.misses > 0);
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
        <p className="text-sm text-muted-foreground">{tr("ارفع صور العينات والشرائح (صوّرها بالموبايل أو من السلايدات). كل صورة تتحلل وتتحوّل لمحطة امتحان.", "Upload specimen/slide images. Each becomes an exam station.")}</p>
        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border p-6 hover:bg-muted">
          <ImagePlus className="h-5 w-5" /> {tr("ارفع صور العملي", "Upload images")}
          <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => { const fs = e.target.files ? Array.from(e.target.files) : []; e.target.value = ""; if (fs.length) void add(fs); }} disabled={!!busy} />
        </label>
        {busy && <p className="text-sm text-primary">{busy}</p>}
        <ErrorNote error={err} />
      </div>
      <Album onAdd={addImgs} busy={!!busy} />


      {list.length > 0 && (
        <div className="rounded-2xl border border-border bg-card p-4 flex flex-wrap items-center gap-2">
          <span className="text-sm">{tr("وقت المحطة:", "Station time:")}</span>
          {[30, 45, 60].map((s) => <button key={s} onClick={() => setSecs(s)} className={`rounded-lg border px-3 py-1 text-sm ${secs === s ? "border-primary bg-secondary" : "border-border"}`}>{s}s</button>)}
          <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={onlyWeak} onChange={(e) => setOnlyWeak(e.target.checked)} disabled={!weak.length} /> {tr(`المتلخبط فيها فقط (${weak.length})`, `Confusions only (${weak.length})`)}</label>
          <Btn onClick={start}><Play className="h-4 w-4" /> {tr("ابدأ محاكاة العملي", "Start spotter exam")}</Btn>
          <Btn variant="outline" onClick={() => print(true)}><Printer className="h-4 w-4" /> {tr("أطلس المراجعة", "Review atlas")}</Btn>
          <Btn variant="outline" onClick={() => print(false)}><Printer className="h-4 w-4" /> {tr("ورقة تدريب", "Practice sheet")}</Btn>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {list.map((s) => (
          <div key={s.id} className="rounded-2xl border border-border bg-card p-3 space-y-2">
            <img src={s.img} alt={s.name} className="max-h-56 w-full rounded-xl object-contain bg-muted" />
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm text-muted-foreground">{s.misses > 0 ? tr(`⚠️ اتلخبطت فيها ${s.misses}×`, `⚠️ missed ${s.misses}×`) : ""}</span>
              <div className="flex gap-1">
                <Btn variant="ghost" onClick={() => setOpen({ ...open, [s.id]: !open[s.id] })}><Eye className="h-4 w-4" /> {open[s.id] ? tr("إخفاء", "Hide") : tr("إظهار", "Reveal")}</Btn>
                <Btn variant="ghost" onClick={() => save(list.filter((x) => x.id !== s.id))}><Trash2 className="h-4 w-4" /></Btn>
              </div>
            </div>
            {open[s.id] && (
              <div className="space-y-1 text-sm">
                <p className="font-bold">{s.name}</p>
                <p>🎯 <b>{tr("العلامة الحاسمة:", "Hallmark:")}</b> {s.hallmark}</p>
                <p><b>{s.noteQ}</b> — {s.noteA}</p>
                {s.similar.map((x, i) => <p key={i} className="text-muted-foreground">↔ {x.name}: {x.diff}</p>)}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function Exam({ items, secs, onExit, onClose }: { items: Specimen[]; secs: number; onExit: (r: Graded[] | null) => void; onClose: () => void }) {
  const { lang, tr } = useI18n();
  const [i, setI] = useState(0);
  const [left, setLeft] = useState(secs);
  const ans = useRef<Record<string, { id: string; note: string }>>({});
  const [idA, setIdA] = useState("");
  const [noteA, setNoteA] = useState("");
  const [graded, setGraded] = useState<Graded[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const done = i >= items.length;

  const next = () => {
    const s = items[i];
    if (s) ans.current[s.id] = { id: idA, note: noteA };
    setIdA(""); setNoteA(""); setLeft(secs); setI((x) => x + 1);
  };
  useEffect(() => {
    if (done) return;
    if (left <= 0) { next(); return; }
    const t = setTimeout(() => setLeft((x) => x - 1), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, done]);

  const grade = async () => {
    setBusy(true); setErr(null);
    try {
      const payload = items.map((s) => ({ id: s.id, correctName: s.name, noteQ: s.noteQ, modelNote: s.noteA, studentName: ans.current[s.id]?.id ?? "", studentNote: ans.current[s.id]?.note ?? "" }));
      const r = await geminiJSON<{ results: Graded[] }>({
        contents: `Grade these practical spotter answers. Be tolerant of spelling mistakes and synonyms; idOk true only if the specimen is correctly identified. noteScore 0-10. feedback: one short line. Return JSON {"results":[{"id","idOk","noteScore","feedback"}]}. ${langHint(lang)}\n${JSON.stringify(payload)}`,
      });
      setGraded(r.results); onExit(r.results); logActivity("answered", items.length);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  if (done) {
    const score = graded ? graded.filter((g) => g.idOk).length : 0;
    return (
      <div className="space-y-3">
        {!graded ? (
          <div className="rounded-2xl border border-border bg-card p-6 text-center space-y-3">
            <p>{tr("خلصت المحطات! صحّح إجاباتك:", "Stations done! Grade your answers:")}</p>
            <Btn onClick={grade} disabled={busy}>{busy ? tr("جارٍ التصحيح…", "Grading…") : tr("صحّح الآن", "Grade now")}</Btn>
            <ErrorNote error={err} />
          </div>
        ) : (
          <>
            <div className="rounded-2xl border border-primary bg-secondary p-4 text-center text-lg font-bold">{tr(`تعرّفت على ${score} من ${items.length}`, `Identified ${score}/${items.length}`)}</div>
            {items.map((s) => { const g = graded.find((x) => x.id === s.id); const a = ans.current[s.id]; return (
              <div key={s.id} className="flex gap-3 rounded-2xl border border-border bg-card p-3 text-sm">
                <img src={s.img} alt="" className="h-24 w-24 rounded-lg object-cover" />
                <div className="space-y-1">
                  <p>{g?.idOk ? <Check className="inline h-4 w-4 text-primary" /> : <X className="inline h-4 w-4 text-destructive" />} <b>{s.name}</b> — {tr("إجابتك:", "You:")} {a?.id || "—"}</p>
                  {!g?.idOk && <p>🎯 {s.hallmark}</p>}
                  <p>{s.noteQ}: {g?.noteScore ?? 0}/10 — {g?.feedback}</p>
                </div>
              </div>); })}
            <Btn onClick={onClose}>{tr("رجوع", "Back")}</Btn>
          </>
        )}
      </div>
    );
  }

  const s = items[i]!;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-sm">{tr(`محطة ${i + 1} من ${items.length}`, `Station ${i + 1}/${items.length}`)}</span>
        <span className={`rounded-lg px-3 py-1 font-mono text-lg font-bold ${left <= 10 ? "bg-destructive text-destructive-foreground" : "bg-secondary"}`}>{left}s</span>
      </div>
      <img src={s.img} alt="" className="max-h-[55vh] w-full rounded-2xl object-contain bg-muted" />
      <div className="rounded-2xl border border-border bg-card p-3 space-y-2">
        <p className="text-sm font-semibold">{s.identifyQ}</p>
        <div className="flex gap-2"><input value={idA} onChange={(e) => setIdA(e.target.value)} className="flex-1 rounded-xl border border-border bg-background px-3 py-2" /><MicButton onText={(t) => setIdA((x) => (x + " " + t).trim())} /></div>
        <p className="text-sm font-semibold">{s.noteQ}</p>
        <div className="flex gap-2"><input value={noteA} onChange={(e) => setNoteA(e.target.value)} className="flex-1 rounded-xl border border-border bg-background px-3 py-2" /><MicButton onText={(t) => setNoteA((x) => (x + " " + t).trim())} /></div>
        <div className="flex gap-2"><Btn onClick={next}>{tr("المحطة التالية", "Next station")}</Btn><Btn variant="ghost" onClick={onClose}>{tr("إنهاء", "Quit")}</Btn></div>
      </div>
    </div>
  );
}

/** Course image album: pulls pictures straight out of library files (PPTX media / PDF pages). */
function Album({ onAdd, busy }: { onAdd: (imgs: string[]) => Promise<void>; busy: boolean }) {
  const { tr } = useI18n();
  const [docs] = useDocs();
  const [docId, setDocId] = useState("");
  const [imgs, setImgs] = useState<DocImage[]>([]);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [msg, setMsg] = useState("");
  const [need, setNeed] = useState(false);
  const doc = docs.find((d) => d.id === docId);

  const extract = async (blob: Blob) => {
    setMsg(tr("جارٍ استخراج الصور…", "Extracting images…")); setImgs([]); setSel(new Set());
    try {
      const isPpt = doc?.type === "pptx" || (blob instanceof File && /\.(pptx|pptm|ppsx|ppsm|potx|ppt|pps|pot)$/i.test(blob.name));
      const out = isPpt ? await pptxImages(blob) : await pdfPageImages(blob, (i, n) => setMsg(tr(`صفحة ${i} من ${n}…`, `Page ${i}/${n}…`)));
      setImgs(out); setMsg(out.length ? "" : tr("مفيش صور في الملف ده.", "No images found."));
    } catch (e) { setMsg((e as Error).message); }
  };
  const load = async () => {
    if (!doc) return;
    const f = await getFile(doc.id).catch(() => undefined);
    if (f) { setNeed(false); extract(f); } else setNeed(true);
  };
  const relink = async (f?: File) => {
    if (!f || !doc) return;
    await putFile(doc.id, f).catch(() => {});
    setNeed(false); extract(f);
  };
  const toggle = (i: number) => { const s = new Set(sel); s.has(i) ? s.delete(i) : s.add(i); setSel(s); };
  const files = docs.filter((d) => d.type === "pdf" || d.type === "pptx");

  return (
    <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
      <h3 className="flex items-center gap-2 font-bold"><Images className="h-5 w-5" /> {tr("ألبوم صور المنهج — اسحب الصور من ملفاتك", "Course album — pull images from your files")}</h3>
      <div className="flex flex-wrap items-center gap-2">
        <select value={docId} onChange={(e) => { setDocId(e.target.value); setImgs([]); setNeed(false); }} className="rounded-xl border border-border bg-background px-3 py-2 text-sm">
          <option value="">{tr("اختار ملف PDF أو PPTX من المكتبة", "Pick a PDF/PPTX from library")}</option>
          {files.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
        </select>
        <Btn onClick={load} disabled={!doc || busy}>{tr("استخرج الصور", "Extract images")}</Btn>
      </div>
      {need && (
        <label className="block cursor-pointer rounded-xl border-2 border-dashed border-border p-4 text-center text-sm hover:bg-muted">
          {tr("الملف ده اترفع قبل الميزة دي — اختاره من جهازك مرة واحدة بس وهيتحفظ للمرات الجاية.", "This file was added before this feature — pick it once from your device.")}
          <input type="file" accept=".pdf,.pptx,.pptm,.ppsx,.ppt,.pps,.pot" className="hidden" onChange={(e) => relink(e.target.files?.[0])} />
        </label>
      )}
      {msg && <p className="text-sm text-primary">{msg}</p>}
      {imgs.length > 0 && (
        <>
          <div className="flex flex-wrap gap-2">
            <Btn variant="outline" onClick={() => setSel(sel.size === imgs.length ? new Set() : new Set(imgs.map((_, i) => i)))}>{sel.size === imgs.length ? tr("إلغاء الكل", "Clear") : tr("اختار الكل", "Select all")}</Btn>
            <Btn onClick={async () => { await onAdd([...sel].sort((a, b) => a - b).map((i) => imgs[i]!.img)); setSel(new Set()); }} disabled={!sel.size || busy}>{tr(`حوّل ${sel.size} صورة لمحطات عملي`, `Add ${sel.size} to spotter`)}</Btn>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {imgs.map((x, i) => (
              <button key={i} onClick={() => toggle(i)} className={`relative rounded-xl border-2 p-1 ${sel.has(i) ? "border-primary" : "border-border"}`}>
                <img src={x.img} alt="" className="h-32 w-full rounded-lg bg-muted object-contain" />
                <span className="absolute bottom-1 start-1 rounded bg-background/90 px-1 text-xs">{doc?.type === "pptx" ? tr("شريحة", "Slide") : tr("ص", "p")} {x.page}</span>
                {sel.has(i) && <Check className="absolute end-1 top-1 h-5 w-5 rounded-full bg-primary p-0.5 text-primary-foreground" />}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
