import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Download, GraduationCap, Image as ImageIcon, ImagePlus, Mic, MicOff, Printer, ScreenShare, Send, Sparkles, Trash2, X } from "lucide-react";
import { Btn, DocMultiPicker, ErrorNote, Lightbox, Md, MicButton, PageTitle, ReadingSize, SpeakButton, printHtml, speakOut, stopSpeakOut, unlockAudio } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { ASK_KEY, AUTO_EXPLAIN_KEY, KEYS, MULTI_KEY, docContext, handRoute, logActivity, multiContext, readLocal, useDocs, useLocal, writeLocal, type ChatImage, type ChatMsg, type Doc } from "@/lib/store";
import { getDocImages, type DocImage } from "@/lib/docimages";
import { geminiStream, geminiJSON, langHint } from "@/lib/gemini";
import { meta } from "@/lib/meta";

export const Route = createFileRoute("/tutor")({
  head: () => meta("المدرس الذكي — Studley AI", "دردش مع محتوى محاضراتك واحصل على شروحات مع صور السلايدات الأصلية وكروت تلخيص بصرية قابلة للتحميل."),
  component: Tutor,
});

/** Smart routing: requests like "make me an exam" jump to the right page with the file ready. */
const INTENTS = [
  { re: /امتحان|امتحانات|exam/i, to: "/exam", ar: "امتحان شامل", en: "a full exam" },
  { re: /فلاش|بطاقة|بطاقات|كروت|flash/i, to: "/flashcards", ar: "بطاقات مراجعة", en: "flashcards" },
  { re: /كويز|اختبار سريع|أسئلة سريعة|quiz/i, to: "/quiz", ar: "كويز", en: "a quiz" },
  { re: /خريطة|خرائط|mind ?map/i, to: "/mindmap", ar: "خريطة مفاهيم", en: "a mind map" },
] as const;
const detectIntent = (q: string) => INTENTS.find((i) => i.re.test(q));

/** Page numbers cited in a reply, e.g. (p. 3), [Page 3], (صفحة 3), (slide 5). */
const pageRefs = (t: string) => {
  const s = new Set<number>();
  for (const m of t.matchAll(/\(p\.\s*(\d{1,3})\)|\[Page\s*(\d{1,3})\]|\(slide\s*(\d{1,3})\)|\(صفحة\s*(\d{1,3})\)/gi)) {
    const n = Number(m[1] ?? m[2] ?? m[3] ?? m[4]);
    if (n > 0) s.add(n);
  }
  return [...s].slice(0, 10);
};

type SummaryCards = { title: string; concepts: { t: string; d: string }[]; comparisons: { headers: string[]; rows: string[][] }; traps: string[] };

/** The slide pictures a reply cites, shown as tappable thumbnails under it. */
function MsgSlides({ doc, text }: { doc: Doc | undefined; text: string }) {
  const { tr } = useI18n();
  const pages = useMemo(() => (doc ? pageRefs(text) : []), [doc, text]);
  const [imgs, setImgs] = useState<DocImage[] | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);
  useEffect(() => {
    if (!doc || !pages.length) return;
    let alive = true;
    getDocImages(doc.id, doc.type)
      .then((r) => alive && setImgs(r))
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id, doc?.type, pages.length]);
  if (!doc || !pages.length) return null;
  const imgOf = (n: number) => imgs?.find((x) => x.page === n)?.img;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <span className="flex items-center gap-1 text-xs text-muted-foreground"><ImageIcon className="h-3.5 w-3.5" /> {tr("السلايدات المذكورة:", "Slides cited:")}</span>
      {pages.map((n) => {
        const src = imgOf(n);
        return src ? (
          <button key={n} onClick={() => setZoom(src)} className="group relative overflow-hidden rounded-lg border border-border" title={tr(`الصفحة ${n}`, `Page ${n}`)}>
            <img src={src} alt={`p. ${n}`} className="h-16 w-24 object-cover transition group-hover:scale-105" />
            <span className="absolute bottom-0 end-0 bg-black/60 px-1 text-[10px] text-white" dir="ltr">p. {n}</span>
          </button>
        ) : (
          <span key={n} className="grid h-16 w-24 animate-pulse place-items-center rounded-lg border border-border bg-muted text-xs text-muted-foreground" dir="ltr">p. {n}</span>
        );
      })}
      {zoom ? <Lightbox src={zoom} onClose={() => setZoom(null)} /> : null}
    </div>
  );
}

function Tutor() {
  const { t, tr, lang } = useI18n();
  const nav = useNavigate();
  const [ids, setIds] = useState<string[]>([]);
  const [docs] = useDocs();
  const sel = useMemo(() => docs.filter((d) => ids.includes(d.id)), [docs, ids]);
  const key = useMemo(() => [...ids].sort().join("+") || "none", [ids]);
  const [msgs, setMsgs] = useLocal<ChatMsg[]>(KEYS.chat(key), []);
  const [input, setInput] = useState("");
  const [images, setImages] = useState<ChatImage[]>([]);
  const [imageBusy, setImageBusy] = useState(false);
  const imageInput = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [intent, setIntent] = useState<(typeof INTENTS)[number] | null>(null);
  const [cards, setCards] = useState<SummaryCards | null>(null);
  const [cardsBusy, setCardsBusy] = useState(false);
  const [cardErr, setCardErr] = useState<string | null>(null);
  const card1Ref = useRef<HTMLDivElement | null>(null);
  const card2Ref = useRef<HTMLDivElement | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, busy]);
  useEffect(() => { taRef.current?.focus(); }, [key, busy]);
  useEffect(() => { setIntent(null); setCards(null); setCardErr(null); }, [key]);

  const [pending, setPending] = useState<string | null>(null);
  useEffect(() => {
    const auto = readLocal<string>(AUTO_EXPLAIN_KEY, "");
    const multi = readLocal<string[]>(MULTI_KEY, []);
    const ask = readLocal<string>(ASK_KEY, "");
    if (auto) {
      writeLocal(AUTO_EXPLAIN_KEY, "");
      setIds([auto]);
      setPending(auto);
    } else if (multi.length) {
      writeLocal(MULTI_KEY, []);
      setIds(multi);
    }
    if (ask) {
      writeLocal(ASK_KEY, "");
      setInput(ask);
    }
  }, []);
  useEffect(() => {
    if (pending && sel.length === 1 && sel[0]?.id === pending && !busy) {
      setPending(null);
      if (!readLocal<ChatMsg[]>(KEYS.chat(pending), []).length)
        send(tr("اشرح لي هذا الملف كاملاً جزءاً جزءاً.", "Explain this whole file to me section by section."));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, sel]);

  // Live screen sharing: one capture session stays open, frames are sampled every couple of seconds,
  // and every question he asks (typed or by voice) carries the frame from right then.
  const [live, setLive] = useState(false);
  const [liveErr, setLiveErr] = useState<string | null>(null);
  const [preview, setPreview] = useState("");
  const liveRef = useRef(false);
  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const frameRef = useRef("");
  useEffect(() => { liveRef.current = live; }, [live]);

  const grabFrame = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return frameRef.current;
    const scale = Math.min(1, 1024 / Math.max(v.videoWidth, v.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(v.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(v.videoHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) return frameRef.current;
    context.drawImage(v, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.62);
  };

  const stopLive = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    videoRef.current = null;
    frameRef.current = "";
    setPreview("");
    setLive(false);
    liveRef.current = false;
  };

  const startLive = async () => {
    const md = navigator.mediaDevices as MediaDevices & { getDisplayMedia?: (c: DisplayMediaStreamOptions) => Promise<MediaStream> };
    if (!md?.getDisplayMedia) {
      setLiveErr(tr("المتصفح ده مش بيسمح بمشاركة الشاشة. استخدم زر إرفاق صورة وصوّر الشاشة بدلها.", "This browser does not allow screen sharing. Use the attach-image button and photograph the screen instead."));
      return;
    }
    setLiveErr(null);
    try {
      const stream = await md.getDisplayMedia({ video: { frameRate: 2 }, audio: false });
      streamRef.current = stream;
      const video = document.createElement("video");
      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;
      await video.play();
      videoRef.current = video;
      stream.getVideoTracks()[0]?.addEventListener("ended", () => stopLive());
      const shot = grabFrame();
      if (shot) { frameRef.current = shot; setPreview(shot); }
      setLive(true);
      liveRef.current = true;
    } catch (e) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if ((e as Error).name !== "NotAllowedError") setLiveErr(tr("تعذر بدء مشاركة الشاشة. جرّب تاني.", "Could not start screen sharing. Please try again."));
    }
  };

  useEffect(() => {
    if (!live) return;
    const id = window.setInterval(() => {
      const shot = grabFrame();
      if (shot) { frameRef.current = shot; setPreview(shot); }
    }, 2000);
    return () => window.clearInterval(id);
  }, [live]);

  useEffect(() => () => { streamRef.current?.getTracks().forEach((track) => track.stop()); }, []);

  const send = async (override?: string) => {
    const q = (override ?? input).trim();
    const liveShot = liveRef.current ? grabFrame() : "";
    if (!q && !images.length && !liveShot) return;
    if (!sel.length && !images.length && !liveShot) return;
    const userText = q || (liveShot ? tr("اشرح اللي في الشاشة دي.", "Explain what is on this screen.") : tr("اشرح محتوى الصورة المرفقة.", "Explain the attached image."));
    const base = readLocal<ChatMsg[]>(KEYS.chat(key), []);
    const next: ChatMsg[] = [...base, { role: "user", text: userText, ...(images.length ? { images } : {}) }];
    setMsgs(next);
    setInput("");
    setImages([]);
    setIntent(detectIntent(q) ?? null);
    logActivity("msgs");
    setBusy(true);
    setErr(null);
    const many = sel.length > 1;
    const body = sel.length ? (many ? multiContext(sel, 300000) : docContext(sel[0]!, 200000)) : tr("لا يوجد ملف مادة مختار. أجب اعتماداً على الصورة المرفقة فقط.", "No course document is selected. Answer using only the attached image.");
    try {
      const reply = await geminiStream({
        system: `You are Studley, a patient Socratic tutor. Answer ONLY from the provided material and attached images.${liveShot ? " The last attached image is a live screenshot of the screen taken seconds ago: answer about what he is looking at right now, and say plainly if it is too small or unclear to read." : ""} Explain step by step, from simple to deeper. ${many ? 'Several files are provided together: treat them as one syllabus, connect and compare ideas across them, point out overlaps and contradictions, and cite every claim as (file title — p. N).' : sel.length ? `Cite sources as (${sel[0]!.type === "youtube" ? "section" : "p."} N) using the [Page N] markers.` : "If an image is unclear, say so rather than guessing."} If the answer isn't in the material or image, say so. When asked to explain: go through it section by section in order, explain every idea simply with examples, mark the most important terms/definitions/rules in **bold** and critical exam points with ==highlight==, use headings (##) and bullets, use markdown tables for any comparison, and cite pages when available. Always use **bold** for key terms and ==...== for must-remember facts. End with one short check-for-understanding question and invite the student to ask about any part they did not understand. ${langHint(lang)}\n\nMATERIAL:\n${body}`,
        contents: next.slice(-8).map((m, i, recent) => ({
          role: m.role,
          parts: [
            { text: m.text },
            ...(i === recent.length - 1
              ? [
                  ...(m.images ?? []).map((image) => ({ inline_data: { mime_type: image.mimeType, data: image.dataUrl.split(",")[1] ?? image.dataUrl } })),
                  ...(liveShot ? [{ inline_data: { mime_type: "image/jpeg", data: liveShot.split(",")[1] ?? liveShot } }] : []),
                ]
              : []),
          ],
        })),
      }, (full) => setMsgs([...next, { role: "model", text: full }]));
      setMsgs([...next, { role: "model", text: reply }]);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // Hands-free voice mode: ask by voice, hear the answer, and the mic reopens by itself.
  const [voice, setVoice] = useState(false);
  const [voiceState, setVoiceState] = useState<"off" | "listening" | "thinking" | "preparing" | "speaking">("off");
  const voiceRef = useRef(false);
  const stateRef = useRef<"off" | "listening" | "thinking" | "preparing" | "speaking">("off");
  const spokenRef = useRef("");
  const recRef = useRef<any>(null);
  const heardRef = useRef("");
  const silenceRef = useRef<number | null>(null);
  const [heard, setHeard] = useState("");
  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => { voiceRef.current = voice; }, [voice]);
  useEffect(() => { stateRef.current = voiceState; }, [voiceState]);

  const speakingRef = useRef(false);
  const bargeRef = useRef<any>(null);
  const busyRef = useRef(false);
  useEffect(() => { busyRef.current = busy; }, [busy]);

  const stopListen = () => {
    const rec = recRef.current;
    recRef.current = null;
    clearSilence();
    try { rec?.abort?.(); } catch { try { rec?.stop?.(); } catch { /* ignore */ } }
  };

  const clearSilence = () => {
    if (silenceRef.current) {
      window.clearTimeout(silenceRef.current);
      silenceRef.current = null;
    }
  };

  /** Sends the whole sentence he just said, not the first word of it. */
  const submitHeard = () => {
    clearSilence();
    const text = heardRef.current.trim();
    heardRef.current = "";
    setHeard("");
    stopListen();
    if (!text) return;
    setVoiceState("thinking");
    void sendRef.current(text);
  };
  const submitHeardRef = useRef(submitHeard);
  submitHeardRef.current = submitHeard;

  /** Two seconds without a new word means he finished talking. */
  const armSilence = () => {
    clearSilence();
    silenceRef.current = window.setTimeout(() => submitHeardRef.current(), 2000);
  };

  const stopBarge = () => {
    const rec = bargeRef.current;
    bargeRef.current = null;
    try { rec?.abort?.(); } catch { try { rec?.stop?.(); } catch { /* ignore */ } }
  };

  /** While the answer is being spoken, keep an ear open: talking over it cuts it off and asks the new question. */
  const startBarge = () => {
    if (bargeRef.current) return;
    const w = window as any;
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) return;
    const rec = new SR();
    bargeRef.current = rec;
    rec.lang = lang === "ar" ? "ar-EG" : "en-US";
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (e: any) => {
      const text = Array.from(e.results as ArrayLike<any>).map((r: any) => r[0]?.transcript ?? "").join(" ").trim();
      if (!text) return;
      speakingRef.current = false;
      stopBarge();
      stopSpeakOut();
      setVoiceState("thinking");
      void sendRef.current(text);
    };
    rec.onend = () => {
      bargeRef.current = null;
      if (speakingRef.current && voiceRef.current) window.setTimeout(() => { if (speakingRef.current && voiceRef.current) startBargeRef.current(); }, 300);
    };
    rec.onerror = () => { bargeRef.current = null; };
    try { rec.start(); } catch { bargeRef.current = null; }
  };
  const startBargeRef = useRef(startBarge);
  startBargeRef.current = startBarge;

  const startListen = () => {
    if (recRef.current) return;
    const w = window as any;
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) {
      setErr(tr("المتصفح ده مش بيدعم الإدخال الصوتي. جرّب Chrome أو Safari.", "This browser does not support voice input. Try Chrome or Safari."));
      setVoice(false);
      voiceRef.current = false;
      setVoiceState("off");
      return;
    }
    heardRef.current = "";
    setHeard("");
    const rec = new SR();
    recRef.current = rec;
    rec.lang = lang === "ar" ? "ar-EG" : "en-US";
    rec.interimResults = true;
    rec.continuous = true;
    rec.onresult = (e: any) => {
      let text = "";
      for (let i = 0; i < e.results.length; i++) text += `${e.results[i]?.[0]?.transcript ?? ""} `;
      heardRef.current = text.trim();
      setHeard(heardRef.current);
      armSilence();
    };
    rec.onerror = (e: any) => {
      recRef.current = null;
      if (e?.error === "not-allowed" || e?.error === "service-not-allowed") {
        setErr(tr("الميكروفون مرفوض. اسمح للموقع بالميك من إعدادات المتصفح.", "Microphone access was refused. Allow the microphone for this site in the browser settings."));
        setVoice(false);
        voiceRef.current = false;
        setVoiceState("off");
        return;
      }
      if (voiceRef.current) setVoiceState("listening");
    };
    rec.onend = () => {
      recRef.current = null;
      // Android closes the recognizer on silence: reopen it while we are still waiting for him.
      if (voiceRef.current && !speakingRef.current && !busyRef.current) {
        window.setTimeout(() => {
          if (voiceRef.current && !recRef.current && !speakingRef.current && !busyRef.current) startListenRef.current();
        }, 250);
      }
    };
    try {
      rec.start();
      setVoiceState("listening");
    } catch {
      recRef.current = null;
    }
  };
  const startListenRef = useRef(startListen);
  startListenRef.current = startListen;

  const toggleVoice = () => {
    if (voice) {
      setVoice(false);
      voiceRef.current = false;
      speakingRef.current = false;
      stopListen();
      stopBarge();
      stopSpeakOut();
      setVoiceState("off");
      return;
    }
    if (!sel.length) {
      setErr(tr("اختار ملف من فوق الأول عشان وضع الصوت يبقى له حاجة يجاوب منها.", "Choose a file above first so voice mode has something to answer from."));
      return;
    }
    setErr(null);
    unlockAudio();
    setVoice(true);
    voiceRef.current = true;
  };

  useEffect(() => {
    if (!voice || busy) return;
    const last = [...msgs].reverse().find((m) => m.role === "model" && m.text.trim());
    if (last && last.text !== spokenRef.current) {
      spokenRef.current = last.text;
      setVoiceState("preparing");
      speakingRef.current = true;
      startBargeRef.current();
      void speakOut(last.text, lang, () => setVoiceState("speaking"))
        .then(() => {
          speakingRef.current = false;
          stopBarge();
          if (voiceRef.current && !busyRef.current) startListenRef.current();
        })
        .catch(() => {
          speakingRef.current = false;
          stopBarge();
          stopListen();
          setVoice(false);
          voiceRef.current = false;
          setVoiceState("off");
          setErr(tr("الصوت مطلعش من التليفون، فوقفت وضع الصوت. اتأكد إن مفتاح Gemini متسجل وإن صوت الموبايل مش على الصامت.", "The sound did not play on the phone, so voice mode stopped. Check the Gemini key is set and the phone is not on silent."));
        });
      return;
    }
    if (!recRef.current) startListenRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice, busy, msgs]);

  useEffect(() => () => { stopListen(); stopBarge(); stopSpeakOut(); }, []);

  const addImages = async (files: FileList | null) => {
    if (!files?.length) return;
    setImageBusy(true);
    setErr(null);
    try {
      const selected = Array.from(files).filter((file) => file.type.startsWith("image/")).slice(0, Math.max(0, 4 - images.length));
      for (const file of selected) {
        const bitmap = await createImageBitmap(file);
        const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext("2d");
        if (!context) { bitmap.close(); throw new Error("IMAGE_PROCESSING_FAILED"); }
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.76));
        if (!blob) throw new Error("IMAGE_PROCESSING_FAILED");
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("IMAGE_PROCESSING_FAILED"));
          reader.onerror = () => reject(new Error("IMAGE_PROCESSING_FAILED"));
          reader.readAsDataURL(blob);
        });
        setImages((current) => [...current, { dataUrl, mimeType: "image/jpeg" }]);
      }
    } catch {
      setErr(tr("تعذر تجهيز الصورة. جرّب صورة أخرى.", "Could not prepare the image. Please try another one."));
    } finally {
      setImageBusy(false);
      if (imageInput.current) imageInput.current.value = "";
    }
  };

  const goIntent = () => {
    if (!intent || !sel.length) return;
    handRoute(intent.to, sel[0]!.id);
    nav({ to: intent.to });
  };

  const genCards = async () => {
    if (!sel.length || cardsBusy) return;
    setCardsBusy(true);
    setCardErr(null);
    try {
      const body = sel.length > 1 ? multiContext(sel) : docContext(sel[0]!);
      const r = await geminiJSON<SummaryCards>({
        contents:
          `Create visual revision cards that summarize this material for exam night. Return JSON {"title": short material title, "concepts": [{"t": "key concept in 2-5 words", "d": "one-line explanation"}] with 8-12 items covering the WHOLE material, "comparisons": {"headers": ["وجه المقارنة", ...], "rows": [[...]]} the most exam-relevant comparison table (2-4 columns, 3-6 rows), "traps": ["exam trap or easily confused point"] with 4-6 items}. Put the page citation like (p. 3) inside each concept description and each comparison row. ${langHint(lang)}\n\n${body}`,
      });
      setCards(r);
    } catch (e) {
      setCardErr((e as Error).message);
    } finally {
      setCardsBusy(false);
    }
  };

  const savePng = async (ref: HTMLDivElement | null, name: string) => {
    if (!ref) return;
    try {
      const { toPng } = await import("html-to-image");
      const url = await toPng(ref, { pixelRatio: 2, backgroundColor: "#ffffff" });
      const a = document.createElement("a");
      a.href = url;
      a.download = `${name}.png`;
      a.click();
    } catch (e) {
      setCardErr((e as Error).message);
    }
  };

  const printCards = () => {
    if (!cards) return;
    const md = [
      `## ${cards.title}`,
      ...cards.concepts.map((c) => `- **${c.t}** — ${c.d}`),
      "",
      `| ${cards.comparisons.headers.join(" | ")} |`,
      `| ${cards.comparisons.headers.map(() => "---").join(" | ")} |`,
      ...cards.comparisons.rows.map((r) => `| ${r.join(" | ")} |`),
      "",
      "## " + tr("فخاخ الامتحان", "Exam traps"),
      ...cards.traps.map((x) => `- ${x}`),
    ].join("\n");
    printHtml(cards.title, md, lang === "ar" ? "rtl" : "ltr");
  };

  const cardHead = (title: string, ref: HTMLDivElement | null, name: string) => (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-display text-lg font-bold">{title}</h3>
      <div className="flex gap-2">
        <Btn variant="outline" onClick={() => void savePng(ref, name)}><Download className="h-4 w-4" /> PNG</Btn>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-[calc(100vh-11rem)] flex-col lg:min-h-[calc(100vh-8rem)]">
      <PageTitle title={t("tutor")} sub={sel.length > 1 ? tr(`تذاكر ${sel.length} ملفات معاً في نفس المحادثة.`, `Studying ${sel.length} files together in one chat.`) : undefined}>
        <div className="flex w-full min-w-0 flex-wrap items-start gap-2">
          <DocMultiPicker value={ids} onChange={setIds} />
          {msgs.length ? <Btn variant="ghost" onClick={() => setMsgs([])}><Trash2 className="h-4 w-4" /></Btn> : null}
        </div>
      </PageTitle>
      {intent && sel.length ? (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-2xl border border-accent-strong/50 bg-accent px-4 py-3 text-accent-foreground">
          <Sparkles className="h-5 w-5 shrink-0" />
          <span className="text-sm font-semibold">
            {tr(`فهمت طلبك! أقدر أجهّز لك ${intent.ar} من الملف المختار.`, `Got it! I can set up ${intent.en} for the selected file.`)}
          </span>
          <Btn onClick={goIntent}>{tr("انتقل الآن", "Go now")}</Btn>
          <button onClick={() => setIntent(null)} className="text-xs underline opacity-80">{tr("إلغاء", "Dismiss")}</button>
        </div>
      ) : null}
      <div className="flex-1 space-y-4 overflow-y-auto rounded-3xl border border-border bg-card p-4">
        {!msgs.length ? (
          <div className="grid h-full place-items-center text-center text-muted-foreground">
            <div>
              <GraduationCap className="mx-auto mb-3 h-10 w-10 text-primary" />
              {sel.length
                ? tr("اسأل أي سؤال عن ملفاتك المختارة وسأشرحه لك خطوة بخطوة.", "Ask anything about your selected files and I'll explain step by step.")
                : tr("اختر ملفاً أو أكثر من القائمة للبدء.", "Pick one or more files from the list to begin.")}
              {sel.length ? (
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  <Btn onClick={() => send(sel.length > 1 ? tr("اشرح لي كل هذه الملفات معاً بترتيب منطقي.", "Explain all these files together in a logical order.") : tr("اشرح لي هذا الملف كاملاً جزءاً جزءاً.", "Explain this whole file to me section by section."))}>
                    {sel.length > 1 ? tr("اشرح كل الملفات معاً", "Explain all files together") : tr("اشرح الملف كاملاً", "Explain the whole file")}
                  </Btn>
                  {sel.length > 1 ? (
                    <Btn variant="outline" onClick={() => send(tr("اربط بين أفكار هذه الملفات ووضّح التشابه والاختلاف بينها.", "Connect the ideas across these files and highlight similarities and differences."))}>
                      {tr("اربط بين الملفات", "Connect the files")}
                    </Btn>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : ""}>
            {m.role === "user" ? (
              <div className="max-w-[85%] space-y-2 rounded-2xl bg-primary px-4 py-2.5 text-primary-foreground">
                {m.text ? <div className="whitespace-pre-wrap">{m.text}</div> : null}
                {m.images?.length ? <div className="flex flex-wrap gap-2">{m.images.map((image, imageIndex) => <img key={imageIndex} src={image.dataUrl} alt={tr("صورة مرفقة", "Attached image")} className="h-24 max-w-full rounded-lg object-cover" />)}</div> : null}
              </div>
            ) : (
              <div className="max-w-[95%]">
                <Md text={m.text} />
                <MsgSlides doc={sel.length === 1 ? sel[0] : undefined} text={m.text} />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <SpeakButton text={m.text} />
                  <ReadingSize />
                  {!busy ? (
                    <>
                      <button onClick={() => send(tr("احكِ لي آخر شرح كقصة ممتعة بشخصيات وأحداث تثبّت المفاهيم في ذهني، واربط كل حدث بالمفهوم العلمي الحقيقي ورقم الصفحة.", "Retell your last explanation as a fun story with characters and events that lock the concepts in my memory; map every event to the real concept and page."))} className="rounded-full border border-border bg-background px-3 py-1 text-sm hover:bg-muted">📖 {tr("احكِها كقصة", "Tell it as a story")}</button>
                      <button onClick={() => send(tr("اشرح آخر فكرة بتشبيه واقعي من الحياة اليومية، ثم وضّح أين ينطبق التشبيه وأين ينكسر.", "Explain the last idea with a real-life analogy, then show where the analogy holds and where it breaks."))} className="rounded-full border border-border bg-background px-3 py-1 text-sm hover:bg-muted">💡 {tr("تشبيه من الواقع", "Real-life analogy")}</button>
                    </>
                  ) : null}
                </div>
              </div>
            )}
          </div>
        ))}
        {msgs.length && !busy ? (
          <div className="flex flex-wrap gap-2">
            {[tr("مش فاهم، اشرح أبسط", "I don't get it, simpler please"), tr("اديني مثال", "Give me an example"), tr("كمّل الشرح", "Continue"), tr("لخّص أهم النقاط", "Summarize key points")].map((c) => (
              <button key={c} onClick={() => send(c)} className="rounded-full border border-border bg-background px-3 py-1 text-sm hover:bg-muted">{c}</button>
            ))}
          </div>
        ) : null}
        {busy ? <div className="animate-pulse text-muted-foreground">{t("working")}</div> : null}
        <div ref={endRef} />
      </div>
      <ErrorNote error={err} />
      {sel.length && msgs.length ? (
        <div className="mt-3">
          <Btn variant="outline" disabled={cardsBusy} onClick={genCards}>
            <Sparkles className="h-4 w-4" /> {cardsBusy ? t("working") : cards ? tr("أعد توليد كروت التلخيص", "Regenerate summary cards") : tr("ولّد كروت التلخيص البصرية", "Generate visual summary cards")}
          </Btn>
        </div>
      ) : null}
      <ErrorNote error={cardErr} />
      {cards ? (
        <div className="mt-3 space-y-4">
          <div className="flex flex-wrap gap-2">
            <Btn variant="outline" onClick={printCards}><Printer className="h-4 w-4" /> {tr("اطبع الكروت", "Print cards")}</Btn>
          </div>
          {/* Card 1: concept infographic */}
          <div ref={card1Ref} className="w-full max-w-2xl rounded-3xl border-2 border-primary/25 bg-background p-5 shadow-sm">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-xs font-semibold text-muted-foreground">Studley AI</span>
              <span className="text-xs text-muted-foreground" dir="ltr">🧠</span>
            </div>
            {cardHead(cards.title || t("tutor"), card1Ref.current, "studley-concepts")}
            <div className="grid gap-2 sm:grid-cols-2">
              {cards.concepts.map((c, i) => (
                <div key={i} className="flex items-start gap-2 rounded-2xl border border-border bg-card p-3">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground" dir="ltr">{i + 1}</span>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-primary">{c.t}</div>
                    <div className="text-xs leading-relaxed text-foreground/90">{c.d}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
          {/* Card 2: comparisons + traps */}
          <div ref={card2Ref} className="w-full max-w-2xl rounded-3xl border-2 border-accent-strong/40 bg-background p-5 shadow-sm">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-xs font-semibold text-muted-foreground">Studley AI</span>
              <span className="text-xs text-muted-foreground" dir="ltr">⚖️</span>
            </div>
            {cardHead(tr("جدول المقارنات وفخاخ الامتحان", "Comparisons & exam traps"), card2Ref.current, "studley-comparisons")}
            <div className="chat-table overflow-x-auto rounded-xl" dangerouslySetInnerHTML={{ __html: tableHtml(cards.comparisons) }} />
            <div className="mt-4">
              <div className="mb-2 text-sm font-bold text-accent-foreground">⚠️ {tr("فخاخ الامتحان", "Exam traps")}</div>
              <ul className="space-y-1.5">
                {cards.traps.map((x, i) => (
                  <li key={i} className="flex items-start gap-2 rounded-xl bg-accent px-3 py-2 text-sm text-accent-foreground">
                    <span className="font-bold" dir="ltr">#{i + 1}</span>
                    <span>{x}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      ) : null}
      <div className="mt-3 min-w-0">
        {images.length ? (
          <div className="mb-2 flex max-w-full gap-2 overflow-x-auto pb-1">
            {images.map((image, index) => (
              <div key={index} className="relative h-16 w-16 shrink-0">
                <img src={image.dataUrl} alt={tr("معاينة الصورة", "Image preview")} className="h-full w-full rounded-lg object-cover" />
                <button type="button" onClick={() => setImages((current) => current.filter((_, i) => i !== index))} className="absolute -end-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-destructive text-destructive-foreground" title={tr("إزالة الصورة", "Remove image")} aria-label={tr("إزالة الصورة", "Remove image")}><X className="h-3 w-3" /></button>
              </div>
            ))}
          </div>
        ) : null}
        {live || liveErr ? (
          <div className={`mb-2 flex flex-wrap items-center gap-2 rounded-2xl border p-2 ${live ? "border-destructive/50 bg-destructive/10" : "border-border bg-card"}`}>
            {live ? (
              <>
                <span className="flex items-center gap-1.5 text-xs font-semibold text-destructive">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-destructive" />
                  {tr("الشاشة بتتبعت لايف", "Screen sharing live")}
                </span>
                {preview ? <img src={preview} alt={tr("آخر لقطة من الشاشة", "Latest frame of your screen")} className="h-10 w-16 rounded-md border border-border object-cover" /> : null}
                <span className="min-w-0 flex-1 text-[11px] text-muted-foreground">{tr("اسأل بصوتك أو بالكتابة في أي لحظة، وهيوصل مع السؤال آخر لقطة من الشاشة.", "Ask by voice or by typing at any moment; the latest frame goes with the question.")}</span>
                <button type="button" onClick={stopLive} className="rounded-full bg-destructive px-3 py-1 text-xs font-semibold text-destructive-foreground">{tr("إيقاف", "Stop")}</button>
              </>
            ) : (
              <span className="text-xs text-muted-foreground">{liveErr}</span>
            )}
          </div>
        ) : null}
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <Btn type="button" variant={voice ? "primary" : "outline"} onClick={toggleVoice} className="h-auto px-3 py-2">
            {voice ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            {voice ? tr("إيقاف وضع الصوت", "Stop voice mode") : tr("وضع الصوت", "Voice mode")}
          </Btn>
          {voice ? (
            <>
              {voiceState === "listening" && heard ? (
                <>
                  <span className="min-w-0 max-w-full truncate rounded-full bg-muted px-2 py-1 text-xs">{tr("سمعت:", "Heard:")} {heard}</span>
                  <button type="button" onClick={() => submitHeard()} className="rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground">{tr("ابعت", "Send")}</button>
                </>
              ) : null}
              <span className="text-xs text-muted-foreground">
                {voiceState === "listening"
                  ? tr("بيسمعك… اتكلم عادي", "Listening… just talk")
                  : voiceState === "thinking"
                    ? tr("بيفكر…", "Thinking…")
                    : voiceState === "preparing"
                      ? tr("بيحضّر الصوت…", "Preparing the voice…")
                      : tr("بيتكلم… قول أي حاجة تقطعه", "Speaking… say anything to cut in")}
              </span>
              {voiceState === "speaking" ? (
                <button type="button" onClick={() => { stopSpeakOut(); startListenRef.current(); }} className="rounded-full border border-border bg-background px-3 py-1 text-xs hover:bg-muted">
                  {tr("اسأل دلوقتي", "Ask now")}
                </button>
              ) : null}
            </>
          ) : (
            <span className="text-xs text-muted-foreground">{tr("تسأل بصوتك وتسمع الرد، من غير ما تلمس الشاشة.", "Ask with your voice and hear the answer without touching the screen.")}</span>
          )}
        </div>
        <div className="flex min-w-0 flex-wrap items-end gap-2">
        <input ref={imageInput} type="file" accept="image/*" multiple className="sr-only" onChange={(event) => void addImages(event.currentTarget.files)} />
        <textarea
          ref={taRef}
          rows={2}
          value={input}
          disabled={busy}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          placeholder={tr("اكتب سؤالك…", "Type your question…")}
          className="min-w-0 flex-1 basis-full resize-none rounded-2xl border border-input bg-card px-4 py-3 sm:basis-0"
        />
        <Btn variant="outline" onClick={() => imageInput.current?.click()} disabled={imageBusy || images.length >= 4} className="h-auto shrink-0 px-3" title={tr("إرفاق صورة", "Attach image")}><ImagePlus className="h-5 w-5" /></Btn>
        <Btn variant="outline" onClick={() => (live ? stopLive() : void startLive())} disabled={imageBusy} className={`h-auto shrink-0 px-3 ${live ? "border-destructive text-destructive" : ""}`} title={live ? tr("إيقاف مشاركة الشاشة", "Stop sharing your screen") : tr("شارك شاشتك لايف", "Share your screen live")}><ScreenShare className="h-5 w-5" /></Btn>
        <MicButton onText={setInput} disabled={busy} />
        <Btn onClick={() => send()} disabled={busy || imageBusy || ((!sel.length && !images.length) || (!input.trim() && !images.length))} className="h-auto shrink-0 px-4"><Send className="h-5 w-5 rtl:-scale-x-100" /></Btn>
        </div>
        {imageBusy ? <p className="mt-1 text-xs text-muted-foreground">{tr("يتم تجهيز الصور على جهازك…", "Preparing images on your device…")}</p> : null}
      </div>
    </div>
  );
}

/** Comparisons object → HTML table string (header row styled by .chat-table). */
function tableHtml(c: SummaryCards["comparisons"]): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const head = `<thead><tr>${c.headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>`;
  const body = `<tbody>${c.rows.map((r) => `<tr>${r.map((cell) => `<td>${esc(cell)}</td>`).join("")}</tr>`).join("")}</tbody>`;
  return `<table>${head}${body}</table>`;
}
