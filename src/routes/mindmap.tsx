import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Brain,
  Check,
  ChevronDown,
  Download,
  FlaskConical,
  GraduationCap,
  Lightbulb,
  ListChecks,
  Maximize2,
  Minus,
  Network,
  Plus,
  Printer,
  Rows3,
  Search,
  Sparkles,
  StickyNote,
  Undo2,
  X,
  BookOpen,
} from "lucide-react";
import { Btn, DocPicker, ErrorNote, PageTitle, printHtml } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { ASK_KEY, AUTO_EXPLAIN_KEY, docContext, takeRouteDoc, useDocs, useLocal, writeLocal } from "@/lib/store";
import { geminiJSON, langHint } from "@/lib/gemini";
import { meta } from "@/lib/meta";
import {
  addChild,
  hueFor,
  collectPaths,
  flatNodes,
  layoutPoster,
  moveNode,
  nodeAt,
  outline,
  removeAt,
  saneNode,
  saneOutline,
  treeFromOutline,
  updateAt,
  POSTER,
  type MapNode,
  type PGroup,
} from "@/lib/mindmap";

export const Route = createFileRoute("/mindmap")({
  head: () => meta("خريطة المفاهيم — Studley AI", "خرائط مفاهيم من هيكل الدرس نفسه: فروع للأقسام والتعريفات والنقاط والأمثلة، بفروع ملونة وطي وتكبير وتصدير صورة PDF."),
  component: MindMap,
});

const ICONS = {
  root: Sparkles,
  heading: BookOpen,
  definition: Lightbulb,
  list: ListChecks,
  example: FlaskConical,
  note: StickyNote,
  concept: Sparkles,
} as const;

/** The cloud in the middle of the poster: one closed path, drawn with a thick ink outline. */
const CLOUD =
  "M 62 180 C 36 180 16 164 16 142 C 16 126 25 113 39 107 C 37 90 50 74 68 71 C 74 55 90 44 109 44 " +
  "C 128 44 145 54 153 70 C 160 64 169 61 178 61 C 196 61 211 73 216 89 C 233 92 246 106 246 123 " +
  "C 246 141 234 156 217 161 C 214 173 202 182 188 182 C 182 182 176 180 171 177 C 160 187 145 193 128 193 " +
  "C 108 193 90 186 79 174 C 73 178 68 180 62 180 Z";

const INK = "#1d2a44";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function MindMap() {
  const { t, tr, lang } = useI18n();
  const [docId, setDocId] = useState("");
  const [docs] = useDocs();
  const [maps, setMaps] = useLocal<Record<string, MapNode>>("studley.mindmaps", {});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [openSet, setOpenSet] = useState<Record<string, boolean>>({});
  const [pickPath, setPickPath] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [childDraft, setChildDraft] = useState("");
  const [moveTo, setMoveTo] = useState("");
  // Which branch he was reading, per file: coming back to a map must land where he left it.
  const [focusMap, setFocusMap] = useLocal<Record<string, string>>("studley.mindmap.focus", {});
  // The last few trees, so a mis-tap on a phone cannot cost him a branch.
  const [undoMap, setUndoMap] = useLocal<Record<string, MapNode[]>>("studley.mindmap.undo", {});
  const [q, setQ] = useState("");
  // Review: the map quizzes him — a branch name first, its rows only when he asks for them.
  const [review, setReview] = useState(false);
  const [revAt, setRevAt] = useState(0);
  const [revShown, setRevShown] = useState(false);
  // The map always draws the desktop composition, on every device. A small screen pans the
  // map instead of getting a squeezed version of it: `small` only changes how the view opens.
  const [small, setSmall] = useState(false);
  // The frame's real size. The fit waits for it: measuring a box that has not been laid out
  // yet is what left the map at 100% and cut off on the right of the frame.
  const [boxSize, setBoxSize] = useState({ w: 0, h: 0 });
  const innerRef = useRef<HTMLDivElement | null>(null);
  // The map itself, without the pan and zoom wrapper: what an export must capture.
  const contentRef = useRef<HTMLDivElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const justOpened = useRef<string>("");
  const panRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const frameRef = useRef(0);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number; cx: number; cy: number; px: number; py: number } | null>(null);
  const lastTap = useRef<{ at: number; x: number; y: number } | null>(null);
  const nav = useNavigate();
  const rtl = lang === "ar";
  const dir = rtl ? "rtl" : "ltr";

  useEffect(() => {
    const d = takeRouteDoc("/mindmap");
    if (d) setDocId(d);
  }, []);

  const apply = () => {
    const el = innerRef.current;
    if (el) el.style.transform = `translate3d(${panRef.current.x}px, ${panRef.current.y}px, 0) scale(${zoomRef.current})`;
  };
  const schedule = () => {
    if (frameRef.current) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      apply();
    });
  };
  useEffect(() => {
    zoomRef.current = zoom;
    apply();
  }, [zoom]);

  const map = docId ? saneNode(maps[docId]) : null;
  const doc = docs.find((d) => d.id === docId);
  const laid = useMemo(() => (map ? layoutPoster(map, openSet, { rtl, narrow: false }) : null), [map, openSet, rtl]);

  /** Zoom around a point of the viewport, so a pinch and a double tap grow where his fingers are. */
  const zoomAt = (next: number, cx: number, cy: number) => {
    const z0 = zoomRef.current;
    const z = clamp(next, 0.3, 4);
    if (z === z0) return;
    const p = panRef.current;
    panRef.current = { x: cx - (cx - p.x) * (z / z0), y: cy - (cy - p.y) * (z / z0) };
    zoomRef.current = z;
    setZoom(z);
    apply();
  };

  /** Fit the whole map in the frame — the first thing a phone needs after generating. */
  const fit = () => {
    const box = boxRef.current;
    if (!box || !laid) return;
    const w = box.clientWidth - 32;
    const h = box.clientHeight - 32;
    // A small screen keeps the cards at full size and pans: shrinking the whole poster to fit
    // the width is what made it unreadable. It opens on the cloud, at the top of the map.
    const z = small ? 0.7 : clamp(Math.min(w / Math.max(laid.width, 1), h / Math.max(laid.height, 1)), 0.3, 1.2);
    zoomRef.current = z;
    setZoom(z);
    const overX = box.clientWidth - laid.width * z;
    panRef.current = small
      ? { x: box.clientWidth / 2 - (laid.root.x + laid.root.w / 2) * z, y: box.clientHeight / 2 - (laid.root.y + laid.root.h / 2) * z }
      : { x: overX / 2, y: (box.clientHeight - laid.height * z) / 2 };
    apply();
  };

  // How the view opens, not how the map is drawn: a narrow frame pans, a wide one fits.
  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === "undefined") {
      setSmall(typeof window !== "undefined" && window.innerWidth < 768);
      setBoxSize({ w: el?.clientWidth ?? window.innerWidth, h: el?.clientHeight ?? window.innerHeight });
      return;
    }
    const measure = () => {
      setSmall(el.clientWidth < 620);
      setBoxSize({ w: el.clientWidth, h: el.clientHeight });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [map ? "map" : "empty"]);
  useEffect(() => { setPickPath(null); setOpenSet({}); }, [docId]);
  useEffect(() => { apply(); }, [map, openSet]);

  /** Bring one branch into the middle of the frame at a size its rows can be read at. */
  const centerOn = (path: string) => {
    const box = boxRef.current;
    const g = laid?.groups.find((x) => x.path === path);
    if (!box || !g) return;
    const z = clamp((box.clientWidth - 44) / Math.max(g.w, 1), 0.3, 1.1);
    zoomRef.current = z;
    setZoom(z);
    const h = (g.cardH ?? 0) + 54;
    panRef.current = { x: box.clientWidth / 2 - (g.x + g.w / 2) * z, y: box.clientHeight / 2 - (g.headerY + h / 2) * z };
    apply();
  };
  useEffect(() => {
    const path = justOpened.current;
    if (!path || !small) return;
    justOpened.current = "";
    const id = requestAnimationFrame(() => centerOn(path));
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [laid, small]);
  // A map opens fitted. Folding a branch keeps the view where it is — the map must not jump
  // under his thumb — so the fit runs once per file, not on every layout change.
  const fittedFor = useRef<string>("");
  useEffect(() => {
    if (!laid || !docId || boxSize.w === 0 || boxSize.h === 0) return;
    const key = `${docId}:${small ? "small" : "wide"}`;
    if (fittedFor.current === key) return;
    fittedFor.current = key;
    fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [laid, docId, boxSize.w, boxSize.h, small]);

  const gen = async () => {
    if (!doc) return;
    setBusy(true);
    setErr(null);
    try {
      // Pass one: the lesson's own structure — its headings, definitions, points and examples.
      const raw = await geminiJSON<unknown>({
        contents: `Read this lesson and return the structure it actually has, not a summary.
For every heading the lesson itself uses, in the lesson's order: the page it starts on, the terms it defines there, its own bullet points, and any worked example.
Return JSON only: {"title":"the lesson's title","sections":[{"heading":"...","page":3,"definitions":[{"term":"...","meaning":"..."}],"points":["..."],"examples":["..."]}]}
Rules: use the lesson's own wording for headings and terms; leave a field out when the lesson has none of it; at most 14 sections, 8 definitions, 10 points and 5 examples each; never invent a heading that is not in the lesson. ${langHint(lang)}

${docContext(doc, 220000)}`,
      });
      const outlineRead = saneOutline(raw);
      if (outlineRead.sections.length >= 2) {
        const tree = treeFromOutline(outlineRead, doc.title.replace(/\.[a-z0-9]+$/i, ""), {
          points: tr("النقاط الأساسية", "Key points"),
          more: tr("المزيد", "More"),
        });
        setMaps((p) => ({ ...p, [docId]: tree }));
        setOpenSet({});
        return;
      }
      // A file with no headings of its own: fall back to the concept tree.
      const tree = await geminiJSON<unknown>({
        contents: `Build a hierarchical mind map of this lesson, 3-4 levels deep, 4-7 branches at top level. Each node: {"title": short label, "note": one-line explanation, "page": page number as a plain number, "children": [...]}. Mark a node's kind: "heading", "definition", "list", "example" or "concept". Return the root node as JSON only. ${langHint(lang)}\n\n${docContext(doc)}`,
      });
      const clean = saneNode(tree);
      if (!clean) throw new Error(tr("الخريطة رجعت فاضية من الموديل. جرّب تاني.", "The model returned an empty map. Try again."));
      setMaps((p) => ({ ...p, [docId]: clean }));
      setOpenSet({});
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const setAll = (v: boolean) => {
    if (!map) return;
    const o: Record<string, boolean> = {};
    collectPaths(map).forEach((p) => (o[p] = v));
    o["0"] = true;
    setOpenSet(o);
  };

  const exportPng = async () => {
    // The whole map, never the part of it that happens to be on screen.
    const el = contentRef.current;
    if (!el || !map || !laid) return;
    setBusy(true);
    setErr(null);
    try {
      const { toPng } = await import("html-to-image");
      const url = await toPng(el, { pixelRatio: 2, backgroundColor: "#ffffff", width: laid.width, height: laid.height, style: { transform: "none", transformOrigin: "top left" } });
      const a = document.createElement("a");
      a.href = url;
      a.download = `${doc?.title ?? "mindmap"}.png`;
      a.click();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const askTutor = (n: MapNode) => {
    writeLocal(AUTO_EXPLAIN_KEY, "");
    writeLocal(ASK_KEY, tr(`اشرح لي مفهوم "${n.title}" بالتفصيل مع مثال${n.page ? ` (صفحة ${n.page})` : ""}.`, `Explain the concept "${n.title}" in detail with an example${n.page ? ` (page ${n.page})` : ""}.`));
    nav({ to: "/tutor" });
  };

  const reviewItems = useMemo(() => {
    if (!map) return [] as { path: string; title: string; hue: number; rows: { title: string; note?: string; items: string[] }[] }[];
    return (map.children ?? []).map((b, i) => ({
      path: `0.${i}`,
      title: b.title,
      hue: hueFor(i),
      rows: (b.children ?? []).map((c) => ({ title: c.title, ...(c.note ? { note: c.note } : {}), items: c.items ?? [] })),
    }));
  }, [map]);

  /** The map as it looks, on an A4 sheet — the poster, not a text outline. */
  const exportPdf = async () => {
    // One A4 sheet, landscape, holding the whole map scaled to fit: never the
    // panned viewport, and never a crop at the edges.
    const el = contentRef.current;
    if (!el || !map || !laid) return;
    setBusy(true);
    setErr(null);
    try {
      const { toPng } = await import("html-to-image");
      const url = await toPng(el, { pixelRatio: 2, backgroundColor: "#ffffff", width: laid.width, height: laid.height, style: { transform: "none", transformOrigin: "top left" } });
      const w = window.open("", "_blank");
      if (!w) throw new Error(tr("المتصفح منع نافذة الطباعة. اسمح بالنوافذ المنبثقة وجرّب تاني.", "The browser blocked the print window. Allow pop-ups and try again."));
      const d = w.document;
      d.title = doc?.title ?? "mind map";
      const style = d.createElement("style");
      style.textContent =
        // The sheet turns the way the map is shaped, so the picture fills the page.
        `@page{size:A4 ${laid.width >= laid.height ? "landscape" : "portrait"};margin:6mm}html,body{margin:0;padding:0;height:100%;background:#fff}` +
        "body{display:flex;align-items:center;justify-content:center;overflow:hidden}" +
        "img{display:block;max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain;-webkit-print-color-adjust:exact;print-color-adjust:exact}" +
        "@media print{html,body{height:100%;overflow:hidden}img{page-break-inside:avoid;break-inside:avoid}}";
      d.head.appendChild(style);
      const img = d.createElement("img");
      img.src = url;
      d.body.appendChild(img);
      d.close();
      w.focus();
      // Print only once the picture is decoded, or the sheet comes out blank.
      const go = () => setTimeout(() => w.print(), 200);
      if (img.complete) go();
      else img.onload = go;
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const groups = laid?.groups ?? [];
  const pick = map && pickPath ? nodeAt(map, pickPath) : null;
  const focusPath = docId ? focusMap[docId] ?? null : null;
  const setFocusPath = (p: string | null) => {
    if (!docId) return;
    setFocusMap((m) => {
      const next = { ...m };
      if (p === null) delete next[docId];
      else next[docId] = p;
      return next;
    });
  };
  const focusNode = map && focusPath ? nodeAt(map, focusPath)?.node ?? null : null;
  const trail =
    map && focusPath
      ? focusPath
          .split(".")
          .map((_, i, arr) => arr.slice(0, i + 1).join("."))
          .map((p) => ({ path: p, node: nodeAt(map, p)?.node }))
          .filter((t): t is { path: string; node: MapNode } => Boolean(t.node))
      : [];
  const setPick = (path: string | null) => {
    setPickPath(path);
    setNameDraft(path && map ? nodeAt(map, path)?.node.title ?? "" : "");
    setChildDraft("");
    setMoveTo("");
  };
  const toggleOpen = (path: string, open: boolean) => setOpenSet((o) => ({ ...o, [path]: !open }));
  /** Every edit returns a new tree and is written to this file's own record. */
  const editMap = (fn: (tree: MapNode) => MapNode) => {
    if (!map || !docId) return;
    const next = fn(map);
    setUndoMap((u) => ({ ...u, [docId]: [...(u[docId] ?? []), map].slice(-6) }));
    setMaps((p) => ({ ...p, [docId]: next }));
  };
  const undo = () => {
    if (!docId) return;
    const stack = undoMap[docId] ?? [];
    const last = stack[stack.length - 1];
    if (!last) return;
    setMaps((p) => ({ ...p, [docId]: last }));
    setUndoMap((u) => ({ ...u, [docId]: stack.slice(0, -1) }));
    setPickPath(null);
  };
  const hit = (text: string) => !!q && text.toLowerCase().includes(q.toLowerCase());

  /** The rows of one branch card, laid out at the heights the layout reserved for them. */
  const cardRows = (g: PGroup) => {
    const cw = g.w;
    const compact = cw < 220;
    let y = compact ? 10 : 14;
    return g.entries.map((e, i) => {
      const top = y;
      y += e.h + (compact ? 5 : 6);
      if (e.type === "row") {
        const on = hit(e.title);
        return (
          <button
            key={`${g.path}-${i}`}
            onClick={() => setPick(e.path)}
            className={`absolute flex items-start gap-1.5 overflow-hidden rounded-[14px] px-2 py-1 text-start ${pickPath === e.path ? "ring-2 ring-offset-1 ring-[var(--ring)]" : ""} ${on ? "outline-2 outline-offset-1 outline-[var(--accent-strong)]" : ""}`}
            style={{ left: compact ? 8 : 12, width: cw - (compact ? 16 : 24), top, minHeight: e.h, backgroundColor: `hsl(${g.hue} 64% 90%)`, color: `hsl(${g.hue} 48% 20%)` }}
          >
            <span className={`mt-0.5 grid shrink-0 place-items-center rounded-full ${compact ? "h-4 w-4" : "h-5 w-5"}`} style={{ backgroundColor: `hsl(${g.hue} 62% 45%)` }}>
              <Check className={compact ? "h-3 w-3 text-white" : "h-3.5 w-3.5 text-white"} strokeWidth={3.5} />
            </span>
            <span
              className={`min-w-0 flex-1 overflow-hidden font-bold ${compact ? "text-[11.5px] leading-[16px]" : "text-[14px] leading-[20px]"}`}
              dir="auto"
            >
              {e.title}
              {e.page ? <span className={`ms-1 font-semibold opacity-60 ${compact ? "text-[9px]" : "text-[11px]"}`} dir="ltr">· p.{e.page}</span> : null}
            </span>
          </button>
        );
      }
      if (e.type === "item") {
        return (
          <div
            key={`${g.path}-${i}`}
            className={`absolute flex items-start gap-1.5 overflow-hidden px-1.5 ${compact ? "text-[11px] leading-[15px]" : "text-[13px] leading-[18px]"}`}
            style={{ left: compact ? 8 : 14, width: cw - (compact ? 16 : 28), top, color: `hsl(${g.hue} 38% 26%)` }}
          >
            <span className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: `hsl(${g.hue} 55% 52%)` }} />
            <span className="min-w-0 flex-1 font-semibold" dir="auto">{e.text}</span>
          </div>
        );
      }
      return (
        <button
          key={`${g.path}-${i}`}
          onClick={() => setPick(e.path)}
          className={`absolute flex items-start gap-1.5 overflow-hidden px-1.5 text-start font-semibold ${compact ? "text-[11px] leading-[15px]" : "text-[13px] leading-[18px]"}`}
          style={{ left: compact ? 14 : 26, width: cw - (compact ? 22 : 40), top, color: `hsl(${g.hue} 40% 30%)` }}
        >
          <span className="mt-[5px] shrink-0 opacity-70">•</span>
          <span className="min-w-0 flex-1" dir="auto">{e.title}</span>
        </button>
      );
    });
  };

  return (
    <div className="min-w-0 max-w-full">
      <PageTitle title={t("mindmap")} sub={tr("الخريطة بتتبني من عناوين الدرس نفسه: تعريفاته ونقاطه وأمثلته. اسحب، كبّر بإصبعين، واضغط أي فرع لطي أو تفاصيل.", "The map is built from the lesson's own headings, definitions, points and examples. Drag, pinch to zoom, tap a branch to fold it.")}>
        <div className="flex flex-wrap gap-2">
          <DocPicker value={docId} onChange={setDocId} />
          <Btn onClick={gen} disabled={!docId || busy}><Sparkles className="h-4 w-4" /> {busy ? tr("بيرسم الخريطة…", "Drawing the map…") : t("generate")}</Btn>
        </div>
      </PageTitle>
      <ErrorNote error={err} />
      {map ? (
        <div className="mb-2 flex flex-nowrap items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0 lg:flex-wrap lg:overflow-visible">
          <div className="flex shrink-0 items-center gap-1 rounded-xl border border-border bg-card px-2 py-1">
            <button onClick={() => zoomAt(zoomRef.current - 0.15, (boxRef.current?.clientWidth ?? 0) / 2, (boxRef.current?.clientHeight ?? 0) / 2)} className="rounded-lg p-1 hover:bg-muted" aria-label={tr("تصغير", "Zoom out")}><Minus className="h-4 w-4" /></button>
            <span className="w-12 text-center text-sm tabular-nums" dir="ltr">{Math.round(zoom * 100)}%</span>
            <button onClick={() => zoomAt(zoomRef.current + 0.15, (boxRef.current?.clientWidth ?? 0) / 2, (boxRef.current?.clientHeight ?? 0) / 2)} className="rounded-lg p-1 hover:bg-muted" aria-label={tr("تكبير", "Zoom in")}><Plus className="h-4 w-4" /></button>
            <button onClick={fit} className="rounded-lg p-1 hover:bg-muted" title={tr("ملاءمة الشاشة", "Fit to screen")} aria-label={tr("ملاءمة الشاشة", "Fit to screen")}><Maximize2 className="h-4 w-4" /></button>
          </div>
          <Btn variant="outline" onClick={() => setFocusPath(focusPath === null ? pickPath ?? "0" : null)}>
            {focusPath === null ? <Rows3 className="h-4 w-4" /> : <Network className="h-4 w-4" />}
            {focusPath === null ? tr("عرض الفرع", "Branch view") : tr("الخريطة كاملة", "Whole map")}
          </Btn>
          <Btn variant="outline" onClick={() => setAll(true)}>{tr("افرد الكل", "Expand all")}</Btn>
          <Btn variant="outline" onClick={() => setAll(false)}>{tr("اطوِ الكل", "Collapse all")}</Btn>
          <Btn variant="outline" onClick={undo} disabled={!(undoMap[docId] ?? []).length}><Undo2 className="h-4 w-4" /> {tr("تراجع", "Undo")}</Btn>
          <Btn variant={review ? "primary" : "outline"} onClick={() => { setReview((v) => !v); setRevAt(0); setRevShown(false); }}>
            <GraduationCap className="h-4 w-4" /> {review ? tr("رجوع للخريطة", "Back to map") : tr("مراجعة", "Review")}
          </Btn>
          <Btn variant="outline" onClick={exportPng} disabled={busy}><Download className="h-4 w-4" /> {tr("حفظ صورة PNG", "Save PNG")}</Btn>
          <Btn variant="outline" onClick={exportPdf} disabled={busy}><Printer className="h-4 w-4" /> {tr("حفظ PDF", "Save PDF")}</Btn>
          <div className="flex items-center gap-2 rounded-xl border border-input bg-card px-3 py-1.5">
            <Search className="h-4 w-4 text-muted-foreground" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("ابحث في المفاهيم…", "Search concepts…")} className="w-36 bg-transparent text-sm outline-none" />
          </div>
        </div>
      ) : null}
      {groups.length ? (
        <div className="mb-2 flex flex-nowrap gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0 lg:flex-wrap lg:overflow-visible">
          {groups.map((b) => (
            <button
              key={b.path}
              onClick={() => { toggleOpen(b.path, b.open); setPick(b.path); }}
              className="flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold text-white"
              style={{ backgroundColor: `hsl(${b.hue} 62% 48%)` }}
            >
              <span className="min-w-0 break-words text-start" dir="auto">{b.title}</span>
              {b.childCount ? <span className="shrink-0 opacity-80">{b.childCount}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div
          ref={boxRef}
          className="relative h-[70vh] min-h-[22rem] w-full min-w-0 cursor-grab touch-none overflow-hidden rounded-3xl border border-border bg-card active:cursor-grabbing"
          onPointerDown={(e) => {
            // A tap on a branch label belongs to the label: capturing the pointer here would
            // swallow its click and leave the phone with a map that cannot be opened.
            if ((e.target as HTMLElement | null)?.closest?.("button")) return;
            pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            e.currentTarget.setPointerCapture(e.pointerId);
            if (pointers.current.size === 2) {
              const [a, b] = [...pointers.current.values()];
              const box = boxRef.current!.getBoundingClientRect();
              const cx = ((a!.x + b!.x) / 2 - box.left);
              const cy = ((a!.y + b!.y) / 2 - box.top);
              pinch.current = {
                dist: Math.hypot(a!.x - b!.x, a!.y - b!.y) || 1,
                zoom: zoomRef.current,
                cx,
                cy,
                px: panRef.current.x,
                py: panRef.current.y,
              };
              drag.current = null;
            } else {
              drag.current = { x: e.clientX, y: e.clientY, px: panRef.current.x, py: panRef.current.y };
            }
          }}
          onPointerMove={(e) => {
            if (!pointers.current.has(e.pointerId)) return;
            pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            const two = [...pointers.current.values()];
            if (pinch.current && two.length >= 2) {
              const [a, b] = two;
              const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y) || 1;
              const ratio = dist / pinch.current.dist;
              const z = clamp(pinch.current.zoom * ratio, 0.3, 4);
              const box = boxRef.current!.getBoundingClientRect();
              const cx = (a!.x + b!.x) / 2 - box.left;
              const cy = (a!.y + b!.y) / 2 - box.top;
              // Keep the point under his fingers still while the map grows around it.
              panRef.current = {
                x: cx - (pinch.current.cx - pinch.current.px) * (z / pinch.current.zoom),
                y: cy - (pinch.current.cy - pinch.current.py) * (z / pinch.current.zoom),
              };
              zoomRef.current = z;
              setZoom(z);
              schedule();
              return;
            }
            const d = drag.current;
            if (!d) return;
            panRef.current = { x: d.px + (e.clientX - d.x), y: d.py + (e.clientY - d.y) };
            schedule();
          }}
          onPointerUp={(e) => {
            const wasPinch = Boolean(pinch.current);
            pointers.current.delete(e.pointerId);
            if (pointers.current.size < 2) pinch.current = null;
            drag.current = null;
            try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already gone */ }
            if (wasPinch) return;
            // Double tap grows the map where he tapped; a second double tap puts it back.
            const box = boxRef.current?.getBoundingClientRect();
            if (!box) return;
            const now = Date.now();
            const x = e.clientX - box.left;
            const y = e.clientY - box.top;
            const last = lastTap.current;
            if (last && now - last.at < 320 && Math.hypot(x - last.x, y - last.y) < 30) {
              zoomAt(zoomRef.current > 1.15 ? 1 : 1.9, x, y);
              lastTap.current = null;
            } else {
              lastTap.current = { at: now, x, y };
            }
          }}
          onPointerCancel={(e) => {
            pointers.current.delete(e.pointerId);
            if (pointers.current.size < 2) pinch.current = null;
            drag.current = null;
          }}
          onWheel={(e) => {
            if (!e.ctrlKey && !e.metaKey) return;
            e.preventDefault();
            const box = boxRef.current!.getBoundingClientRect();
            zoomAt(zoomRef.current - e.deltaY * 0.002, e.clientX - box.left, e.clientY - box.top);
          }}
        >
          {map && review ? (
            <div className="flex h-full min-h-0 flex-col p-4">
              {reviewItems.length ? (
                <>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>{tr("فرع", "Branch")} {Math.min(revAt + 1, reviewItems.length)}/{reviewItems.length}</span>
                    <span>{tr("افتكر اللي تحت الفرع، وبعدين اعرضه.", "Recall what sits under the branch, then reveal it.")}</span>
                  </div>
                  {(() => {
                    const it = reviewItems[revAt % reviewItems.length]!;
                    return (
                      <div className="min-h-0 flex-1 overflow-y-auto">
                        <div className="mb-3 rounded-2xl px-4 py-3 text-center text-lg font-extrabold text-white" style={{ backgroundColor: `hsl(${it.hue} 68% 48%)` }} dir="auto">
                          {it.title}
                        </div>
                        {revShown ? (
                          <div className="rounded-2xl p-3" style={{ backgroundColor: `hsl(${it.hue} 78% 96.5%)`, border: `2px solid hsl(${it.hue} 55% 84%)` }}>
                            {it.rows.length ? it.rows.map((r, i) => (
                              <div key={i} className="mb-1.5 rounded-[14px] px-2.5 py-1.5" style={{ backgroundColor: `hsl(${it.hue} 64% 90%)`, color: `hsl(${it.hue} 48% 20%)` }}>
                                <div className="flex items-start gap-2">
                                  <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full" style={{ backgroundColor: `hsl(${it.hue} 62% 45%)` }}>
                                    <Check className="h-3.5 w-3.5 text-white" strokeWidth={3.5} />
                                  </span>
                                  <span className="min-w-0 flex-1 text-[13.5px] font-bold leading-[19px]" dir="auto">{r.title}</span>
                                </div>
                                {r.items.length ? (
                                  <ul className="mt-1 list-disc space-y-0.5 ps-8 text-[12.5px]" dir="auto">
                                    {r.items.map((x, j) => <li key={j}>{x}</li>)}
                                  </ul>
                                ) : null}
                                {r.note ? <div className="mt-1 ps-8 text-[12px] opacity-80" dir="auto">{r.note}</div> : null}
                              </div>
                            )) : <p className="text-sm text-muted-foreground">{tr("الفرع ده مفيهوش بنود.", "This branch has no items.")}</p>}
                          </div>
                        ) : (
                          <button onClick={() => setRevShown(true)} className="grid w-full place-items-center rounded-2xl border-2 border-dashed border-border py-10 text-sm font-bold text-muted-foreground">
                            {tr("اعرض اللي تحته", "Reveal what is under it")}
                          </button>
                        )}
                      </div>
                    );
                  })()}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Btn onClick={() => { setRevAt((x) => x + 1); setRevShown(false); }}>{tr("الفرع اللي بعده", "Next branch")}</Btn>
                    <Btn variant="outline" onClick={() => { setRevAt(0); setRevShown(false); }}>{tr("من الأول", "Start over")}</Btn>
                    <Btn variant="outline" onClick={() => { setReview(false); setRevShown(false); }}>{tr("رجوع للخريطة", "Back to map")}</Btn>
                  </div>
                </>
              ) : (
                <p className="grid h-full place-items-center text-sm text-muted-foreground">{tr("الخريطة مفيهاش فروع للمراجعة.", "The map has no branches to review.")}</p>
              )}
            </div>
          ) : map && laid && focusNode ? (
            <div className="flex h-full min-h-0 flex-col">
              <div className="flex flex-wrap items-center gap-1 border-b border-border px-2 py-2 text-xs">
                <button onClick={() => setFocusPath(null)} className="rounded-full border border-border px-2 py-0.5 font-semibold">{tr("الخريطة", "Map")}</button>
                {trail.map((t, i) => (
                  <span key={t.path} className="flex min-w-0 items-center gap-1">
                    <span className="opacity-40">›</span>
                    <button onClick={() => setFocusPath(t.path)} className={`max-w-[9rem] truncate rounded-full px-2 py-0.5 ${i === trail.length - 1 ? "bg-primary text-primary-foreground" : "border border-border"}`} dir="auto">{t.node.title}</button>
                  </span>
                ))}
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-3">
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {focusNode.page ? <span>{tr("صفحة", "Page")} {focusNode.page}</span> : null}
                  {focusNode.children?.length ? <span>{focusNode.children.length} {tr("فرع", "branches")}</span> : null}
                </div>
                {focusNode.note ? <p className="mb-3 text-sm leading-relaxed" dir="auto">{focusNode.note}</p> : null}
                {focusNode.items?.length ? (
                  <ul className="mb-3 list-disc space-y-1 ps-5 text-sm">
                    {focusNode.items.map((it, i) => <li key={i} dir="auto">{it}</li>)}
                  </ul>
                ) : null}
                <div className="grid gap-2">
                  {(focusNode.children ?? []).map((c, i) => {
                    const Icon = ICONS[c.kind ?? "concept"] ?? Sparkles;
                    const path = `${focusPath}.${i}`;
                    return (
                      <button
                        key={path}
                        onClick={() => {
                          setPickPath(path);
                          setNameDraft(c.title);
                          if (c.children?.length) setFocusPath(path);
                        }}
                        className="flex min-w-0 items-start gap-2 rounded-2xl border border-border bg-card px-3 py-2 text-start"
                      >
                        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold" dir="auto">{c.title}</span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                            {c.page ? <span>{tr("صفحة", "Page")} {c.page}</span> : null}
                            {c.children?.length ? <span>{c.children.length} {tr("فرع", "branches")}</span> : null}
                            {c.items?.length ? <span>{c.items.length} {tr("نقاط", "points")}</span> : null}
                            {c.note ? <span className="line-clamp-1 max-w-full" dir="auto">{c.note}</span> : null}
                          </span>
                        </span>
                        {c.children?.length ? <ChevronDown className="mt-1 h-4 w-4 shrink-0 -rotate-90 opacity-50" /> : null}
                      </button>
                    );
                  })}
                  {!focusNode.children?.length && !focusNode.items?.length ? (
                    <p className="text-sm text-muted-foreground">{tr("ده آخر فرع في الخريطة.", "This is the end of this branch.")}</p>
                  ) : null}
                </div>
              </div>
            </div>
          ) : map && laid ? (
            <div
              ref={innerRef}
              className="absolute will-change-transform"
              style={{ left: 0, top: 0, transform: `translate3d(${panRef.current.x}px, ${panRef.current.y}px, 0) scale(${zoom})`, transformOrigin: "top left", fontFamily: "var(--font-poster)" }}
            >
              <div ref={contentRef} className="relative" style={{ width: laid.width, height: laid.height }} dir={dir}>
                <svg className="absolute inset-0" width={laid.width} height={laid.height} aria-hidden>
                  {laid.links.map((l, i) => {
                    const mx = (l.x1 + l.x2) / 2;
                    return (
                      <path
                        key={i}
                        d={`M ${l.x1} ${l.y1} C ${mx} ${l.y1}, ${mx} ${l.y2}, ${l.x2} ${l.y2}`}
                        fill="none"
                        stroke={`hsl(${l.hue} 72% 52%)`}
                        strokeWidth={13}
                        strokeLinecap="round"
                      />
                    );
                  })}
                </svg>

                {/* The lesson itself, in the cloud the poster puts in the middle. */}
                <div className="absolute" style={{ left: laid.root.x, top: laid.root.y, width: laid.root.w, height: laid.root.h }}>
                  <svg viewBox="0 0 268 208" className="absolute inset-0 h-full w-full" preserveAspectRatio="none" aria-hidden>
                    <path d={CLOUD} fill="#ffffff" stroke={INK} strokeWidth={6} strokeLinejoin="round" />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
                    <Brain className="mb-1 h-7 w-7" style={{ color: INK }} strokeWidth={2.4} />
                    <span
                      className="break-words text-center font-extrabold leading-tight"
                      style={{ color: INK, fontSize: map.title.length > 40 ? 14 : map.title.length > 26 ? 16 : map.title.length > 16 ? 18 : 20 }}
                      dir="auto"
                    >
                      {map.title}
                    </span>
                    <span className="mt-1.5 rounded-full px-3 py-[1px] text-[11px] font-extrabold" style={{ backgroundColor: "#ffd93d", color: INK }}>
                      {tr("خريطة مفاهيم", "Mind map")}
                    </span>
                  </div>
                </div>

                {laid.groups.map((g) => {
                  const Icon = ICONS[g.kind] ?? BookOpen;
                  const bg = `hsl(${g.hue} 68% 48%)`;
                  return (
                    <div key={g.path}>
                      {g.open && g.cardH ? (
                        <div
                          className="absolute rounded-[26px]"
                          style={{ left: g.x, top: g.cardY, width: g.w, height: g.cardH, backgroundColor: `hsl(${g.hue} 78% 96.5%)`, border: `2px solid hsl(${g.hue} 55% 84%)` }}
                        >
                          {cardRows(g)}
                        </div>
                      ) : null}
                      <div
                        className="absolute flex items-center gap-1.5 rounded-full shadow-sm"
                        style={{ left: g.headerX, top: g.headerY, width: g.headerW, height: g.w < 220 ? 54 : POSTER.headerH, backgroundColor: bg, color: "#ffffff" }}
                      >
                        <button
                          onClick={() => {
                            setFocusPath(g.path);
                            setPick(g.path);
                            // On a small screen the details panel sits below the map, so the branch
                            // also opens on the map itself, under its own label.
                            if (small) {
                              justOpened.current = g.open ? "" : g.path;
                              toggleOpen(g.path, g.open);
                            }
                          }}
                          className={`min-w-0 flex-1 text-start font-extrabold ${g.w < 220 ? "px-2 pe-0 text-[13px] leading-[16px]" : "px-3 text-[14.5px] leading-[18px]"}`}
                          dir="auto"
                        >
                          <span className="line-clamp-3 break-words">{g.title}</span>
                        </button>
                        {g.childCount ? (
                          <button
                            onClick={() => toggleOpen(g.path, g.open)}
                            className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/25"
                            aria-label={g.open ? tr("اطوِ الفرع", "Fold branch") : tr("افرد الفرع", "Unfold branch")}
                          >
                            <ChevronDown className={`h-3.5 w-3.5 transition ${g.open ? "" : rtl ? "rotate-90" : "-rotate-90"}`} />
                          </button>
                        ) : null}
                        {/* On a phone the name gets the whole label: the icon steps aside so nothing is cut. */}
                        {g.w < 220 ? null : (
                          <span className="me-1 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white" style={{ color: bg }}>
                            <Icon className="h-[18px] w-[18px]" strokeWidth={2.4} />
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="grid h-full place-items-center px-6 text-center text-muted-foreground">{tr("ولّد خريطة للمستند المختار.", "Generate a map for the selected document.")}</p>
          )}
        </div>

        <div ref={panelRef} className="min-w-0 overflow-hidden rounded-3xl border border-border bg-card p-4">
          {pick ? (
            <div>
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-lg font-bold" dir="auto">{pick.node.title}</h3>
                <button onClick={() => setPick(null)} className="rounded-lg p-1 hover:bg-muted"><X className="h-4 w-4" /></button>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {pick.node.page ? <span>{tr("صفحة", "Page")} {pick.node.page}</span> : null}
                {pick.node.kind ? <span className="rounded-full border border-border px-2 py-0.5">{tr({ root: "الموضوع", heading: "قسم", definition: "تعريف", list: "نقاط", example: "مثال", note: "ملاحظة", concept: "مفهوم" }[pick.node.kind] ?? "مفهوم", { root: "Topic", heading: "Section", definition: "Definition", list: "Points", example: "Example", note: "Note", concept: "Concept" }[pick.node.kind] ?? "Concept")}</span> : null}
                {pick.node.children?.length ? <span>{pick.node.children.length} {tr("فرع", "branches")}</span> : null}
              </div>
              <p className="mt-3 text-sm leading-relaxed">{pick.node.note ?? tr("لا يوجد شرح مختصر لهذا الفرع.", "No short note for this branch.")}</p>
              {pick.node.items?.length ? (
                <ul className="mt-3 list-disc space-y-1 ps-5 text-sm">
                  {pick.node.items.map((it, i) => <li key={i} dir="auto">{it}</li>)}
                </ul>
              ) : null}
              {pick.node.children?.length ? (
                <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
                  {pick.node.children.map((c, i) => <li key={i} dir="auto">• {c.title}</li>)}
                </ul>
              ) : null}
              <div className="mt-4 space-y-2 rounded-2xl border border-border p-3">
                <div className="flex gap-2">
                  <input
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    className="min-w-0 flex-1 rounded-xl border border-input bg-card px-3 py-2 text-sm"
                    placeholder={tr("اسم الفرع", "Branch name")}
                    dir="auto"
                  />
                  <Btn variant="outline" disabled={!nameDraft.trim() || nameDraft.trim() === pick.node.title} onClick={() => editMap((t) => updateAt(t, (pickPath ?? "0"), (n) => ({ ...n, title: nameDraft.trim() })))}>{tr("حفظ", "Save")}</Btn>
                </div>
                <div className="flex gap-2">
                  <input
                    value={childDraft}
                    onChange={(e) => setChildDraft(e.target.value)}
                    className="min-w-0 flex-1 rounded-xl border border-input bg-card px-3 py-2 text-sm"
                    placeholder={tr("فرع جديد تحت ده", "New branch under this")}
                    dir="auto"
                  />
                  <Btn
                    variant="outline"
                    disabled={!childDraft.trim()}
                    onClick={() => {
                      const title = childDraft.trim();
                      editMap((t) => addChild(t, (pickPath ?? "0"), { title, kind: "concept" }));
                      setChildDraft("");
                      setOpenSet((o) => ({ ...o, [(pickPath ?? "0")]: true }));
                    }}
                  >{tr("أضف", "Add")}</Btn>
                </div>
                <div className="flex flex-wrap gap-2">
                  <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} className="min-w-0 max-w-full flex-1 rounded-xl border border-input bg-card px-2 py-2 text-sm">
                    <option value="">{tr("انقل الفرع تحت…", "Move this branch under…")}</option>
                    {map
                      ? flatNodes(map)
                          .filter((n) => n.path !== (pickPath ?? "0") && !n.path.startsWith(`${(pickPath ?? "0")}.`))
                          .map((n) => <option key={n.path} value={n.path}>{`${"— ".repeat(n.depth)}${n.title}`}</option>)
                      : null}
                  </select>
                  <Btn variant="outline" disabled={!moveTo} onClick={() => { editMap((t) => moveNode(t, (pickPath ?? "0"), moveTo)); setPick(null); }}>{tr("انقل", "Move")}</Btn>
                  <Btn variant="outline" disabled={(pickPath ?? "0") === "0"} onClick={() => { editMap((t) => removeAt(t, (pickPath ?? "0"))); setPick(null); }}>{tr("امسح", "Delete")}</Btn>
                </div>
              </div>
              <Btn className="mt-4 w-full" onClick={() => askTutor(pick.node)}><GraduationCap className="h-4 w-4" /> {tr("اسأل المدرس عن هذا المفهوم", "Ask the tutor about this")}</Btn>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{tr("اضغط أي مفهوم في الخريطة لتظهر تفاصيله هنا.", "Tap a concept on the map to see its details here.")}</p>
          )}
        </div>
      </div>
    </div>
  );
}
