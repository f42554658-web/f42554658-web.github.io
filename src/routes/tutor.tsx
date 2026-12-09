import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Download, FileText, GraduationCap, Image as ImageIcon, ImagePlus, Mic, MicOff, Paperclip, Printer, Send, Sparkles, Trash2, X } from "lucide-react";
import { Btn, DocMultiPicker, ErrorNote, FigureCard, FileFigureCard, Lightbox, LiveTimer, Md, MicButton, PageTitle, ReadingSize, SpeakButton, printHtml, describeSpeechError, speakOut, stopSpeakOut, unlockAudio } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { clarifyQuestion, resolvedLine, resolveMessage } from "@/lib/resolve";
import { ASK_KEY, AUTO_EXPLAIN_KEY, KEYS, MULTI_KEY, docContext, handRoute, logActivity, multiContext, readLocal, useDocs, useLocal, writeLocal, type ChatImage, type ChatMsg, type Doc, type Picture } from "@/lib/store";
import { getDocImages, type DocImage } from "@/lib/docimages";
import { geminiQuick, geminiStream, geminiJSON, langHint } from "@/lib/gemini";
import { addCitationPictures, findFigure, markerPage, splitAnswer, type Figure } from "@/lib/wikimedia";
import { retrievePassages, type Passage } from "@/lib/retrieve";
import { arDate, todayYmd } from "@/lib/today";
import { docLabel, docsForSection, sectionInText } from "@/lib/classify";
import { meta } from "@/lib/meta";
import { buildDoc, keepOriginal } from "@/lib/ingest";

const NO_DOC_KEY = "studley.noDoc";
/** Which extra files each chat thread carries, by chat key. */
const SUPP_KEY = "studley.supplements";
/** The chat he was last in, so a reload reopens it with its files attached. */
const LAST_CHAT_KEY = "studley.lastChat";

/** "file — ص 2، 5" per file, for the sources line under an answer. */
function sourceLabel(picked: Passage[]) {
  const byDoc = new Map<string, number[]>();
  for (const p of picked) {
    const pages = byDoc.get(p.docTitle) ?? [];
    if (!pages.includes(p.page)) pages.push(p.page);
    byDoc.set(p.docTitle, pages);
  }
  return [...byDoc.entries()].map(([title, pages]) => `${title} — ص ${pages.sort((a, b) => a - b).join("، ")}`);
}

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
function MsgSlides({ doc, text, excludePages }: { doc: Doc | undefined; text: string; excludePages?: number[] }) {
  const { tr } = useI18n();
  // A page already shown as a picture inside the answer is not repeated as a thumbnail.
  const pages = useMemo(() => (doc ? pageRefs(text).filter((n) => !excludePages?.includes(n)) : []), [doc, text, excludePages]);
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

/** One picture card, whichever kind of source it came from. */
function PictureCard({ pic }: { pic: Picture }) {
  return pic.kind === "file" ? <FileFigureCard fig={pic} /> : <FigureCard fig={pic.fig} />;
}

/** The nearest page citation to a marker, so a picture lands with the part it explains. */
function pageNear(text: string, at: number): number | undefined {
  let best: { d: number; n: number } | null = null;
  for (const m of text.matchAll(/\((?:ص|p\.?)\s*(\d{1,3})\)/g)) {
    const n = Number(m[1]);
    const d = Math.abs((m.index ?? 0) - at);
    if (!best || d < best.d) best = { d, n };
  }
  return best?.n;
}

/**
 * The pictures that go inside an answer. His own file wins: every page the answer cites gets
 * that page's picture right after the paragraph that cites it, so several pictures can appear
 * in one explanation. An open-source picture stands in only where the tutor asked for one and
 * his file has nothing for it. Never the same picture twice, and nothing when nothing matches.
 */
async function resolvePictures(answer: string, docs: Doc[]): Promise<{ text: string; pictures: (Picture | null)[] }> {
  const text = docs.length ? addCitationPictures(answer) : answer;
  const { markers } = splitAnswer(text);
  if (!markers.length) return { text: answer, pictures: [] };
  const used = new Set<string>();
  const out: (Picture | null)[] = [];
  for (const mk of markers) {
    // A marker the app wrote for one page of his file: only that page will do.
    const asked = markerPage(mk);
    const page = asked ?? pageNear(text, mk.at);
    let pic: Picture | null = null;
    if (docs.length && page) {
      for (const d of docs) {
        const imgs = await getDocImages(d.id, d.type).catch(() => [] as DocImage[]);
        const hit = imgs.find((x) => x.page === page && !used.has(x.img));
        if (hit) {
          used.add(hit.img);
          pic = { kind: "file", url: hit.img, page: hit.page, doc: d.title };
          break;
        }
      }
    }
    if (!pic && !asked) {
      const fig = await findFigure(mk).catch(() => null);
      if (fig && !used.has(fig.url)) {
        used.add(fig.url);
        pic = { kind: "web", fig };
      }
    }
    out.push(pic);
  }
  return { text, pictures: out };
}

function Tutor() {
  const { t, tr, lang } = useI18n();
  const nav = useNavigate();
  const [ids, setIds] = useState<string[]>([]);
  /** ملف مكمل: extra material attached to this conversation, never a replacement for the original. */
  const [sup, setSup] = useState<string[]>([]);
  // "بدون ملف": he chose to ask without a file, so answers are general knowledge and say so.
  const [noDoc, setNoDoc] = useLocal<boolean>(NO_DOC_KEY, false);
  const [docs, setDocs] = useDocs();
  const sel = useMemo(() => docs.filter((d) => ids.includes(d.id)), [docs, ids]);
  /** The supplementary files: linked to this chat, kept apart from the original file(s) above. */
  const supSel = useMemo(() => docs.filter((d) => sup.includes(d.id) && !ids.includes(d.id)), [docs, sup, ids]);
  const key = useMemo(() => [...ids].sort().join("+") || "none", [ids]);
  const [msgs, setMsgs] = useLocal<ChatMsg[]>(KEYS.chat(key), []);
  const [input, setInput] = useState("");
  const [images, setImages] = useState<ChatImage[]>([]);
  const [imageBusy, setImageBusy] = useState(false);
  const imageInput = useRef<HTMLInputElement | null>(null);
  const docInput = useRef<HTMLInputElement | null>(null);
  /** A lecture dropped into the chat: read with the library's own reader, then asked about here. */
  const [docBusy, setDocBusy] = useState<string | null>(null);
  const [docErr, setDocErr] = useState<string | null>(null);
  useEffect(() => {
    const all = readLocal<Record<string, string[]>>(SUPP_KEY, {});
    setSup(all[key] ?? []);
  }, [key]);
  // Reopening the tutor should land back in the conversation he was in, with its files still
  // attached: the selection lives in memory, so it is kept beside the chat itself.
  useEffect(() => {
    if (!ids.length && !sup.length) return;
    writeLocal(LAST_CHAT_KEY, { ids, sup });
  }, [ids, sup]);
  useEffect(() => {
    const last = readLocal<{ ids: string[]; sup: string[] }>(LAST_CHAT_KEY, { ids: [], sup: [] });
    if (last.ids.length) setIds(last.ids);
  }, []);
  const saveSup = (next: string[]) => {
    const clean = [...new Set(next)];
    setSup(clean);
    const all = readLocal<Record<string, string[]>>(SUPP_KEY, {});
    writeLocal(SUPP_KEY, { ...all, [key]: clean });
  };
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

  const switching = useRef(false);
  const send = async (override?: string) => {
    // Everything already on the device keeps working; an answer needs the network.
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setErr(
        tr(
          "مفيش نت — المدرس الذكي محتاج اتصال عشان يجاوب. باقي التطبيق شغال باللي محمّل عندك.",
          "No internet — the tutor needs a connection to answer. The rest of the app works with what is already loaded.",
        ),
      );
      return;
    }
    const q = (override ?? input).trim();
    const userText = q || tr("اشرح محتوى الصورة المرفقة.", "Explain the attached image.");
    // "سكشن 4" / "محاضرة 4" names one sitting of a subject. Pick it the way the assistant does:
    // one match switches the file, two ask which, none says so and leaves his choice alone.
    if (!switching.current) {
      const want = sectionInText(userText);
      if (want) {
        const matches = docsForSection(userText, docs);
        if (matches.length > 1) {
          const current = readLocal<ChatMsg[]>(KEYS.chat(key), []);
          setMsgs([
            ...current,
            { role: "user", text: userText },
            {
              role: "model",
              text: tr(
                `فيه ${matches.length} ملفات بـ${want.label}: ${matches.map((d) => docLabel(d)).join(" · ")}. اختار واحد من فوق وأنا أجاوب من الملف ده.`,
                `${matches.length} files carry ${want.label}: ${matches.map((d) => docLabel(d)).join(" · ")}. Pick one above and I will answer from it.`,
              ),
            },
          ]);
          setInput("");
          return;
        }
        if (!matches.length) {
          const current = readLocal<ChatMsg[]>(KEYS.chat(key), []);
          setMsgs([
            ...current,
            { role: "user", text: userText },
            {
              role: "model",
              text: tr(
                `مفيش ملف في مكتبتك مكتوب عليه ${want.label}، فسيبت اختيارك الحالي زي ما هو. لو الملف موجود، اختاره من فوق أو اكتب ${want.label} في اسمه في المكتبة.`,
                `No file in your library carries ${want.label}, so I left your current choice as it is. If the file exists, pick it above or put ${want.label} in its name in the library.`,
              ),
            },
          ]);
          setInput("");
          return;
        }
        const only = matches[0]!;
        if (!(ids.length === 1 && ids[0] === only.id)) {
          // Switching the file switches the chat thread, so the message is sent again inside it.
          switching.current = true;
          setIds([only.id]);
          setNoDoc(false);
          setInput("");
          setTimeout(() => {
            switching.current = false;
            void sendRef.current(userText);
          }, 0);
          return;
        }
      }
    }
    // Nothing selected and no section named: there is nothing to answer from yet.
    if ((!sel.length && !noDoc && !images.length) || (!q && !images.length)) return;
    const base = readLocal<ChatMsg[]>(KEYS.chat(key), []);
    const next: ChatMsg[] = [...base, { role: "user", text: userText, ...(images.length ? { images } : {}) }];
    setMsgs(next);
    setInput("");
    setImages([]);
    setIntent(detectIntent(q) ?? null);
    // What does this follow-up point at? Resolved from the saved chat, not left to the model to guess.
    const ref = resolveMessage(
      userText,
      base.map((m) => ({ role: m.role === "model" ? ("assistant" as const) : ("user" as const), text: m.text })),
      [],
    );
    const clarify = clarifyQuestion(ref);
    logActivity("msgs");
    if (clarify) {
      setMsgs([...next, { role: "model", text: clarify }]);
      return;
    }
    setBusy(true);
    setErr(null);
    const many = sel.length > 1;
    const general = noDoc && !sel.length;
    // Answer only from his own files: pull the passages that match this question, with their pages.
    const retrieved = sel.length
      ? retrievePassages(sel.map((d) => ({ id: d.id, title: d.title, pages: d.pages })), userText, many ? 60000 : 40000)
      : null;
    // A follow-up ("tell it as a story") shares no wording with the file, so it gets the whole file as before.
    const body = general
      ? "(no file in this chat — general mode)"
      : !sel.length
      ? tr("لا يوجد ملف مادة مختار. أجب اعتماداً على الصورة المرفقة فقط.", "No course document is selected. Answer using only the attached image.")
      : retrieved?.matched
        ? retrieved.text
        : many ? multiContext(sel, 300000) : docContext(sel[0]!, 200000);
    // The supplement is read the same way, but every file in it is titled «مكمل: …» so each page it
    // contributes keeps that marker in the heading, in the citation and in the sources line.
    const supDocs = supSel.map((d) => ({ ...d, title: `${tr("مكمل", "Supplement")}: ${d.title}` }));
    const supRetrieved = supDocs.length ? retrievePassages(supDocs.map((d) => ({ id: d.id, title: d.title, pages: d.pages })), userText, 30000) : null;
    const supBody = !supDocs.length
      ? ""
      : supRetrieved?.matched
        ? supRetrieved.text
        : multiContext(supDocs, 60000);
    const sources = [
      ...(retrieved?.picked.length ? sourceLabel(retrieved.picked) : []),
      ...(supRetrieved?.picked.length ? sourceLabel(supRetrieved.picked) : []),
    ];
    const scope = general
      ? `NO COURSE FILE IS SELECTED for this chat. Answer as a normal tutor, from general knowledge. Open every answer with one short line saying plainly that this is general knowledge and not from his files (Arabic: «ده كلام عام، مش من ملفاتك»). In this mode: never cite a page, never invent a page number, never say a claim came from his lecture, and never use «مش موجود في الملف» — that sentence belongs to file mode only. If he wants an answer tied to his own material, tell him in one line to pick the file in the picker above.`
      : !sel.length
      ? "No file is selected: answer from the attached image only, and say plainly when the image does not show something."
      : retrieved?.matched
        ? `The EXCERPTS below are the parts of the student's file(s) that match this question, cut from the full text with the page number in each heading.${many ? " Several files are included: treat them as one syllabus, connect and compare ideas across them, and cite every claim as (file title — ص N)." : ""}`
        : `The question shares no wording with the file, so the EXCERPTS below are the student's file(s) in full, with page markers. Read them before deciding, and follow the rules below even if the answer is not there.${many ? " Several files are included: treat them as one syllabus and cite every claim as (file title — ص N)." : ""}`;
    try {
      const ctrl = new AbortController();
      stopRef.current = ctrl;
      // A short question does not need the heavy model: lite answers it in about a second,
      // while flash can spend 12-25 seconds before its first word.
      const heavy = /(اشرح|فسّر|فسر|قارن|وضّح|وضح|لخّص|اختبرني|أسئلة|اسألني|خطط|خطة)/.test(userText);
      const fast = general || (userText.length <= 140 && !heavy);
      // A heavy explanation thinks for 12-90 seconds before its first word, so the page looks
      // frozen. A lite call writes the opening two lines in about a second; the full explanation
      // follows underneath it unchanged, so the answer starts moving right away.
      let intro = "";
      let streamed = "";
      const paint = (text: string) => setMsgs([...next, { role: "model", text, ...(sources ? { sources } : {}) }]);
      const introDone = fast
        ? Promise.resolve()
        : geminiQuick(
            `${userText}\n\nEXCERPTS (for grounding only):\n${body.slice(0, 2500)}`,
            `You write only the OPENING of a tutor's answer, in the student's language (Arabic unless the question is English). Two short lines, at most 45 words: the gist of the answer in plain words. No headings, no bullets, no page citations, no picture lines, no questions, no greeting, and never write "سأشرح" or "هشرح" on its own: state the actual gist. Use only what the excerpts say; never invent a fact.`,
            ctrl.signal,
          )
            .then((t) => {
              intro = t.replace(/```/g, "").trim();
              if (!intro || ctrl.signal.aborted) return;
              // Never replace an answer that already started: keep it under the opening lines.
              paint(streamed ? `${intro}\n\n${streamed}` : intro);
            })
            .catch(() => {});
      const withIntro = (t: string) => (intro ? `${intro}\n\n${t}` : t);
      const reply = await geminiStream({ signal: ctrl.signal, fast,
        system: `You are Studley, a patient, exam-focused tutor for one student. You answer ONLY from the EXCERPTS below, which come from the student's own files.
Today is ${todayYmd()} (${arDate(todayYmd())}) in Africa/Cairo. That is the student's real date: use it for anything about dates («النهاردة»، «فاضل كام يوم»، «بكرة»، «الأسبوع الجاي»), and never guess or state another date.
HARD RULES
1. Every factual claim must come from the excerpts. Never add outside knowledge, and never present general knowledge as if it came from the file.
2. Cite the page of each claim as (ص N), using the page number in the excerpt heading. If a claim spans pages, cite both.
3. If the excerpts do not contain the answer, your whole answer is "مش موجود في الملف" followed by one short line naming what is missing. Do not guess, do not answer from memory, do not fill the gap from general knowledge.
4. If the question is clearly general and not about the files (a greeting, who you are, how to study, a question about the app), answer it plainly in one or two lines and say plainly that this is not from the file.
5. If the question is about the subject but the excerpts only cover part of the file, say which pages you can see and that the rest of the file may hold the answer.
${resolvedLine(ref) ? `WHAT HIS MESSAGE REFERS TO (worked out from this chat — use it, never mention it): ${resolvedLine(ref)}\n` : ""}CONVERSATION: this is one continuous conversation with the same student. A short follow-up («وكمان؟», «ليه؟», «اشرحها تاني», «اللي فوق») refers to what you just said, so continue from there under the same rules and the same file grounding instead of starting fresh.
STYLE (keep it exam-focused): explain step by step from simple to deeper; **bold** every key term; ==highlight== critical exam points; ## headings and bullets; markdown tables for any comparison; end with one short check-for-understanding question.
PICTURES: a real picture is placed for you at each line below, from the student's own file when the file has the picture, otherwise from Wikipedia or Wikimedia Commons. You never describe a picture you cannot see.
Put a picture where it belongs: on its own line, immediately after the paragraph or bullet that it makes clear, never collected at the end of the answer.
[[صورة: وصف قصير بالعربي | standard English scientific name]]
- The part after | is the search term, so use the standard scientific name a textbook index would use (liver lobule histology, rumen stomach cow, nephron diagram), not a whole sentence.
- Use up to three of these lines in one answer, only when each one genuinely helps: anatomy, a structure, a specimen, a process with steps, a shape comparison. Never for a definition, a rule, a calculation, or anything the words already settle.
- Never write the same picture twice, and never mention the line, the picture or the search in your text.
- If no picture is needed, add nothing.
${scope}
${supBody ? `SUPPLEMENT FILE (ملف مكمل): the material below is NOT the student's original file. It is extra material he attached to this same conversation to fill gaps. Rules for it:
- The original excerpts above are the base of the answer: explain them first, in their own words, and cite them as (ص N) exactly as usual.
- Use the supplement only to complete what the original leaves out. When it holds a fact the original does not, say plainly that the original file does not cover it and the supplement does.
- Every claim taken from the supplement must carry its own citation, written exactly as (مكمل · ص N), with the page number from its heading. Never drop that marker, and never present supplement material as if it came from the original file.
- When the original and the supplement disagree, say so plainly instead of blending them.

SUPPLEMENT EXCERPTS:
${supBody}` : ""}
${langHint(lang)}

EXCERPTS:
${body}`,
        contents: next.slice(-12).map((m, i, recent) => ({
          role: m.role,
          parts: [
            { text: m.text },
            ...(i === recent.length - 1 ? (m.images ?? []).map((image) => ({ inline_data: { mime_type: image.mimeType, data: image.dataUrl.split(",")[1] ?? image.dataUrl } })) : []),
          ],
        })),
      }, (full) => { streamed = full; paint(withIntro(full)); });
      await introDone;
      const finalText = withIntro(reply || streamed);
      paint(finalText);
      // Pictures inside the answer, each where the tutor asked for it: the page he is
      // studying first, an open source second. Nothing is shown when nothing matches.
      void resolvePictures(finalText, sel)
        .then(({ text, pictures }) => {
          if (!pictures.some(Boolean)) return;
          setMsgs((cur) => {
            const last = cur[cur.length - 1];
            if (!last || last.role !== "model" || last.text !== finalText) return cur;
            return [...cur.slice(0, -1), { ...last, text, pictures }];
          });
        })
        .catch(() => {});
    } catch (e) {
      setErr((e as Error).message);
      // Put the question back so one tap retries it, instead of retyping from memory.
      if (!voiceRef.current) {
        setInput(userText);
        if (images.length) setImages(images);
      }
    } finally {
      stopRef.current = null;
      setBusy(false);
    }
  };

  /** Uploads a lecture inside the chat: read it, add it to the library, and select it for this chat. */
  const addFile = async (f: File | null | undefined) => {
    if (!f) return;
    setDocErr(null);
    setDocBusy(tr("أقرأ الملف…", "Reading the file…"));
    try {
      const d = await buildDoc(f, { lang, tr, setProg: setDocBusy });
      setDocs((p) => [d, ...p]);
      void keepOriginal(d.id, f);
      if (ids.length) {
        // This chat already stands on its own file: the new one is a supplement beside it, and the
        // thread — its messages and its link to the original — stays exactly as it is.
        saveSup([...sup, d.id]);
      } else {
        // No original yet, so this file is the base. What was already written here comes along.
        const carry = readLocal<ChatMsg[]>(KEYS.chat("none"), []);
        if (carry.length && !readLocal<ChatMsg[]>(KEYS.chat(d.id), []).length) writeLocal(KEYS.chat(d.id), carry);
        setIds([d.id]);
        setNoDoc(false);
      }
    } catch (e) {
      setDocErr((e as Error).message);
    } finally {
      setDocBusy(null);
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
  const busyRef = useRef(false);
  const stopRef = useRef<AbortController | null>(null);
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
      stopSpeakOut();
      setVoiceState("off");
      return;
    }
    if (!sel.length && !noDoc) {
      setErr(tr("اختار ملف من فوق، أو اختار «بدون ملف» لو عايز إجابة عامة.", "Choose a file above, or pick \"بدون ملف\" for a general answer."));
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
      void speakOut(last.text, lang, () => setVoiceState("speaking"))
        .then(() => {
          speakingRef.current = false;
          if (voiceRef.current && !busyRef.current) startListenRef.current();
        })
        .catch((e) => {
          speakingRef.current = false;
          stopListen();
          setVoice(false);
          voiceRef.current = false;
          setVoiceState("off");
          const raw = e instanceof Error ? e.message : String(e);
          const d = describeSpeechError(raw);
          setErr(`${lang === "ar" ? d.ar : d.en} ${raw.slice(0, 140)}`);
        });
      return;
    }
    if (!recRef.current) startListenRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice, busy, msgs]);

  useEffect(() => () => { stopListen(); stopSpeakOut(); }, []);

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
          <DocMultiPicker value={ids} onChange={(next) => { setIds(next); if (next.length) setNoDoc(false); }} noDoc={noDoc} onNoDoc={setNoDoc} />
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
                : noDoc
                  ? tr("وضع بدون ملف — الإجابة عامة ومش من ملفاتك.", "No-file mode: the answer is general knowledge, not from your files.")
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
                {(() => {
                  // The answer is cut at each marker so its picture sits with the part it explains.
                  const parts = splitAnswer(m.text);
                  const pics = m.pictures ?? [];
                  return parts.texts.map((seg, pi) => (
                    <Fragment key={pi}>
                      {seg.trim() ? <Md text={seg} /> : null}
                      {pics[pi] ? <PictureCard pic={pics[pi]!} /> : null}
                    </Fragment>
                  ));
                })()}
                {m.sources?.length ? <div className="mt-1 text-xs text-muted-foreground">{tr("من ملفاتك:", "From your files:")} {m.sources.join(" · ")}</div> : null}
                <MsgSlides
                  doc={sel.length === 1 ? sel[0] : undefined}
                  text={m.text}
                  excludePages={(m.pictures ?? []).filter((p): p is Extract<Picture, { kind: "file" }> => !!p && p.kind === "file").map((p) => p.page)}
                />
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
        {busy ? (
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <LiveTimer active={busy} stage={tr("بجهّز الإجابة…", "Working on the answer…")} />
            </div>
            <button
              type="button"
              onClick={() => stopRef.current?.abort()}
              className="rounded-lg border border-border px-3 py-1 text-xs text-muted-foreground"
            >
              {tr("وقف", "Stop")}
            </button>
          </div>
        ) : null}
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
                      : tr("بيتكلم…", "Speaking…")}
              </span>
            </>
          ) : (
            <span className="text-xs text-muted-foreground">{tr("تسأل بصوتك وتسمع الرد، من غير ما تلمس الشاشة.", "Ask with your voice and hear the answer without touching the screen.")}</span>
          )}
        </div>
        {sel.length || supSel.length ? (
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {sel.map((d) => (
              <span key={d.id} className="flex min-w-0 max-w-full items-center gap-1 rounded-full border border-border bg-muted px-2 py-1 text-xs">
                <FileText className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{d.title}</span>
                <button type="button" onClick={() => setIds((p) => p.filter((x) => x !== d.id))} className="shrink-0 text-muted-foreground" title={tr("شيل الملف الأصلي", "Remove original file")}><X className="h-3.5 w-3.5" /></button>
              </span>
            ))}
            {supSel.map((d) => (
              <span key={d.id} className="flex min-w-0 max-w-full items-center gap-1 rounded-full border border-amber-500/50 bg-amber-500/10 px-2 py-1 text-xs">
                <FileText className="h-3.5 w-3.5 shrink-0" />
                <span className="shrink-0 font-semibold text-amber-600 dark:text-amber-400">{tr("مكمل", "Supplement")}:</span>
                <span className="truncate">{d.title}</span>
                <button type="button" onClick={() => saveSup(sup.filter((x) => x !== d.id))} className="shrink-0 text-muted-foreground" title={tr("شيل الملف المكمل", "Remove supplement")}><X className="h-3.5 w-3.5" /></button>
              </span>
            ))}
          </div>
        ) : null}
        <div className="flex min-w-0 flex-wrap items-end gap-2">
        <input ref={imageInput} type="file" accept="image/*" multiple className="sr-only" onChange={(event) => void addImages(event.currentTarget.files)} />
        <input
          ref={docInput}
          type="file"
          accept="application/pdf,.pdf,.pptx,.pptm,.ppsx,.ppsm,.potx,.ppt,.pps,.pot,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-powerpoint,.docx,.txt,.md,image/*"
          className="sr-only"
          onChange={(event) => {
            // Read the file before clearing the input: clearing it empties the FileList too.
            const f = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            void addFile(f);
          }}
        />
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
        <Btn variant="outline" onClick={() => docInput.current?.click()} disabled={!!docBusy || busy} className="h-auto shrink-0 px-3" title={tr("إرفاق ملف", "Attach file")}><Paperclip className="h-5 w-5" /></Btn>
        <Btn variant="outline" onClick={() => imageInput.current?.click()} disabled={imageBusy || images.length >= 4} className="h-auto shrink-0 px-3" title={tr("إرفاق صورة", "Attach image")}><ImagePlus className="h-5 w-5" /></Btn>
        <MicButton onText={setInput} disabled={busy} />
        <Btn onClick={() => send()} disabled={busy || imageBusy || ((!sel.length && !noDoc && !images.length) || (!input.trim() && !images.length))} className="h-auto shrink-0 px-4"><Send className="h-5 w-5 rtl:-scale-x-100" /></Btn>
        </div>
        {imageBusy ? <p className="mt-1 text-xs text-muted-foreground">{tr("يتم تجهيز الصور على جهازك…", "Preparing images on your device…")}</p> : null}
        {docBusy ? <p className="mt-1 text-xs text-muted-foreground">{docBusy}</p> : null}
        {docErr ? <p className="mt-1 text-xs text-destructive">{docErr}</p> : null}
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
