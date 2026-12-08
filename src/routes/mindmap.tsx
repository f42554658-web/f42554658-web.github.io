import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  Download,
  FlaskConical,
  GraduationCap,
  Lightbulb,
  ListChecks,
  Maximize2,
  Minus,
  Plus,
  Printer,
  Search,
  Sparkles,
  StickyNote,
  X,
} from "lucide-react";
import { Btn, DocPicker, ErrorNote, PageTitle, printHtml } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { ASK_KEY, AUTO_EXPLAIN_KEY, docContext, takeRouteDoc, useDocs, useLocal, writeLocal } from "@/lib/store";
import { geminiJSON, langHint } from "@/lib/gemini";
import { meta } from "@/lib/meta";
import {
  addChild,
  collectPaths,
  flatNodes,
  layout,
  moveNode,
  outline,
  removeAt,
  saneNode,
  saneOutline,
  treeFromOutline,
  updateAt,
  type Laid,
  type MapNode,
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
  const [q, setQ] = useState("");
  const innerRef = useRef<HTMLDivElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const panRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const frameRef = useRef(0);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number; cx: number; cy: number; px: number; py: number } | null>(null);
  const lastTap = useRef<{ at: number; x: number; y: number } | null>(null);
  const nav = useNavigate();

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
  const laid = useMemo(() => (map ? layout(map, openSet, { orientation: "h", rtl: lang === "ar" }) : null), [map, openSet, lang]);

  /** Zoom around a point of the viewport, so a pinch and a double tap grow where his fingers are. */
  const zoomAt = (next: number, cx: number, cy: number) => {
    const z0 = zoomRef.current;
    const z = clamp(next, 0.3, 2.5);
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
    const z = clamp(Math.min(w / Math.max(laid.width, 1), h / Math.max(laid.height, 1)), 0.3, 1.2);
    zoomRef.current = z;
    setZoom(z);
    panRef.current = { x: (box.clientWidth - laid.width * z) / 2, y: (box.clientHeight - laid.height * z) / 2 };
    apply();
  };

  useEffect(() => { setPickPath(null); setOpenSet({}); }, [docId]);
  useEffect(() => { apply(); }, [map, openSet]);
  // A map opens fitted. Folding a branch keeps the view where it is — the map must not jump
  // under his thumb — so the fit runs once per file, not on every layout change.
  const fittedFor = useRef<string>("");
  useEffect(() => {
    if (!laid || !docId) return;
    if (fittedFor.current === docId) return;
    fittedFor.current = docId;
    const id = requestAnimationFrame(() => fit());
    return () => cancelAnimationFrame(id);
  }, [laid, docId]);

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
    const el = innerRef.current;
    if (!el || !map) return;
    setBusy(true);
    setErr(null);
    try {
      const { toPng } = await import("html-to-image");
      const url = await toPng(el, { pixelRatio: 2, backgroundColor: "#ffffff" });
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

  const askTutor = (n: Laid) => {
    writeLocal(AUTO_EXPLAIN_KEY, "");
    writeLocal(ASK_KEY, tr(`اشرح لي مفهوم "${n.n.title}" بالتفصيل مع مثال${n.n.page ? ` (صفحة ${n.n.page})` : ""}.`, `Explain the concept "${n.n.title}" in detail with an example${n.n.page ? ` (page ${n.n.page})` : ""}.`));
    nav({ to: "/tutor" });
  };

  const branches = laid?.nodes.filter((n) => n.depth === 1) ?? [];
  const pick = laid?.nodes.find((n) => n.path === pickPath) ?? null;
  const setPick = (n: Laid | null) => {
    setPickPath(n ? n.path : null);
    setNameDraft(n ? n.n.title : "");
    setChildDraft("");
    setMoveTo("");
  };
  /** Every edit returns a new tree and is written to this file's own record. */
  const editMap = (fn: (tree: MapNode) => MapNode) => {
    if (!map || !docId) return;
    const next = fn(map);
    setMaps((p) => ({ ...p, [docId]: next }));
  };
  // The map is pinned to the frame's own top-left corner: an auto offset in an RTL page starts
  // from the right edge, which pushed the whole map outside the frame on a phone.

  return (
    <div>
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
          <Btn variant="outline" onClick={() => setAll(true)}>{tr("افرد الكل", "Expand all")}</Btn>
          <Btn variant="outline" onClick={() => setAll(false)}>{tr("اطوِ الكل", "Collapse all")}</Btn>
          <Btn variant="outline" onClick={exportPng} disabled={busy}><Download className="h-4 w-4" /> {tr("حفظ صورة PNG", "Save PNG")}</Btn>
          <Btn variant="outline" onClick={() => printHtml(doc?.title ?? "Mind map", outline(map), lang === "ar" ? "rtl" : "ltr")}><Printer className="h-4 w-4" /> {tr("اطبع / PDF", "Print / PDF")}</Btn>
          <div className="flex items-center gap-2 rounded-xl border border-input bg-card px-3 py-1.5">
            <Search className="h-4 w-4 text-muted-foreground" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("ابحث في المفاهيم…", "Search concepts…")} className="w-36 bg-transparent text-sm outline-none" />
          </div>
        </div>
      ) : null}
      {branches.length ? (
        <div className="mb-2 flex flex-nowrap gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0 lg:flex-wrap lg:overflow-visible">
          {branches.map((b) => (
            <button
              key={b.path}
              onClick={() => {
                setOpenSet((o) => ({ ...o, [b.path]: !(o[b.path] ?? b.depth < 1) }));
                setPick(b);
              }}
              className="flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs"
              style={{ borderColor: `hsl(${b.hue} 45% 62%)`, backgroundColor: `hsl(${b.hue} 60% 95%)`, color: `hsl(${b.hue} 55% 26%)` }}
            >
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: `hsl(${b.hue} 55% 52%)` }} />
              <span className="min-w-0 break-words text-start">{b.n.title}</span>
              {b.childCount ? <span className="shrink-0 opacity-70">{b.childCount}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div
          ref={boxRef}
          className="relative h-[70vh] min-h-[22rem] cursor-grab touch-none overflow-hidden rounded-3xl border border-border bg-card active:cursor-grabbing"
          onPointerDown={(e) => {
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
              const z = clamp(pinch.current.zoom * ratio, 0.3, 2.5);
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
          {map && laid ? (
            <div ref={innerRef} className="absolute p-4 will-change-transform" style={{ left: 0, top: 0, transform: `translate3d(${panRef.current.x}px, ${panRef.current.y}px, 0) scale(${zoom})`, transformOrigin: "top left" }}>
              <div className="relative" style={{ width: laid.width, height: laid.height }}>
                <svg className="absolute inset-0" width={laid.width} height={laid.height} aria-hidden>
                  {laid.links.map((l, i) => (
                    <path
                      key={i}
                      d={`M ${l.x1} ${l.y1} C ${l.x1 + (l.x2 - l.x1) / 2} ${l.y1}, ${l.x1 + (l.x2 - l.x1) / 2} ${l.y2}, ${l.x2} ${l.y2}`}
                      fill="none"
                      stroke={`hsl(${l.hue} 50% 62%)`}
                      strokeWidth={2.5}
                      strokeLinecap="round"
                    />
                  ))}
                </svg>
                {laid.nodes.map((n) => {
                  const hit = !!q && (n.n.title + (n.n.note ?? "") + (n.n.items ?? []).join(" ")).toLowerCase().includes(q.toLowerCase());
                  const isRoot = n.depth === 0;
                  const kind = n.n.kind ?? (isRoot ? "root" : "concept");
                  const Icon = ICONS[kind] ?? Sparkles;
                  const style: React.CSSProperties = isRoot
                    ? { left: n.x, top: n.y, width: n.w, height: n.h }
                    : { left: n.x, top: n.y, width: n.w, height: n.h, backgroundColor: `hsl(${n.hue} 60% 94%)`, border: `1.5px solid hsl(${n.hue} 45% 62%)`, color: `hsl(${n.hue} 55% 24%)` };
                  return (
                    <div key={n.path} style={style} className={`absolute flex items-center gap-1 rounded-2xl px-2.5 text-start shadow-sm ${isRoot ? "bg-primary text-primary-foreground" : ""} ${pick?.path === n.path ? "ring-2 ring-[var(--ring)] ring-offset-2" : ""} ${hit ? "outline-2 outline-accent-strong" : ""}`}>
                      {n.childCount ? (
                        <button
                          onClick={(e) => { e.stopPropagation(); setOpenSet((o) => ({ ...o, [n.path]: !n.open })); }}
                          className="grid h-6 w-6 shrink-0 place-items-center rounded-full hover:brightness-90"
                          aria-label={n.open ? tr("اطوِ الفرع", "Fold branch") : tr("افرد الفرع", "Unfold branch")}
                        >
                          <ChevronDown className={`h-4 w-4 transition ${n.open ? "" : lang === "ar" ? "rotate-90" : "-rotate-90"}`} />
                        </button>
                      ) : (
                        <Icon className="h-3.5 w-3.5 shrink-0 opacity-70" />
                      )}
                      <button onClick={() => setPick(n)} className="min-w-0 flex-1 py-1.5 text-start">
                        <span className={`line-clamp-3 block font-semibold ${isRoot ? "text-sm font-bold" : "text-[13px] leading-snug"}`} dir="auto">{n.n.title}</span>
                        {n.n.page || n.n.items?.length ? (
                          <span className="mt-0.5 flex items-center gap-1.5 text-[10px] opacity-70">
                            {n.n.page ? <span dir="ltr">p. {n.n.page}</span> : null}
                            {n.n.items?.length ? <span>{n.n.items.length} {tr("نقاط", "points")}</span> : null}
                          </span>
                        ) : null}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="grid h-full place-items-center px-6 text-center text-muted-foreground">{tr("ولّد خريطة للمستند المختار.", "Generate a map for the selected document.")}</p>
          )}
        </div>

        <div className="rounded-3xl border border-border bg-card p-4">
          {pick ? (
            <div>
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-lg font-bold" dir="auto">{pick.n.title}</h3>
                <button onClick={() => setPick(null)} className="rounded-lg p-1 hover:bg-muted"><X className="h-4 w-4" /></button>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {pick.n.page ? <span>{tr("صفحة", "Page")} {pick.n.page}</span> : null}
                {pick.n.kind ? <span className="rounded-full border border-border px-2 py-0.5">{tr({ root: "الموضوع", heading: "قسم", definition: "تعريف", list: "نقاط", example: "مثال", note: "ملاحظة", concept: "مفهوم" }[pick.n.kind] ?? "مفهوم", { root: "Topic", heading: "Section", definition: "Definition", list: "Points", example: "Example", note: "Note", concept: "Concept" }[pick.n.kind] ?? "Concept")}</span> : null}
                {pick.childCount ? <span>{pick.childCount} {tr("فرع", "branches")}</span> : null}
              </div>
              <p className="mt-3 text-sm leading-relaxed">{pick.n.note ?? tr("لا يوجد شرح مختصر لهذا الفرع.", "No short note for this branch.")}</p>
              {pick.n.items?.length ? (
                <ul className="mt-3 list-disc space-y-1 ps-5 text-sm">
                  {pick.n.items.map((it, i) => <li key={i} dir="auto">{it}</li>)}
                </ul>
              ) : null}
              {pick.n.children?.length ? (
                <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
                  {pick.n.children.map((c, i) => <li key={i} dir="auto">• {c.title}</li>)}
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
                  <Btn variant="outline" disabled={!nameDraft.trim() || nameDraft.trim() === pick.n.title} onClick={() => editMap((t) => updateAt(t, pick.path, (n) => ({ ...n, title: nameDraft.trim() })))}>{tr("حفظ", "Save")}</Btn>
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
                      editMap((t) => addChild(t, pick.path, { title, kind: "concept" }));
                      setChildDraft("");
                      setOpenSet((o) => ({ ...o, [pick.path]: true }));
                    }}
                  >{tr("أضف", "Add")}</Btn>
                </div>
                <div className="flex flex-wrap gap-2">
                  <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} className="min-w-0 flex-1 rounded-xl border border-input bg-card px-2 py-2 text-sm">
                    <option value="">{tr("انقل الفرع تحت…", "Move this branch under…")}</option>
                    {map
                      ? flatNodes(map)
                          .filter((n) => n.path !== pick.path && !n.path.startsWith(`${pick.path}.`))
                          .map((n) => <option key={n.path} value={n.path}>{`${"— ".repeat(n.depth)}${n.title}`}</option>)
                      : null}
                  </select>
                  <Btn variant="outline" disabled={!moveTo} onClick={() => { editMap((t) => moveNode(t, pick.path, moveTo)); setPick(null); }}>{tr("انقل", "Move")}</Btn>
                  <Btn variant="outline" disabled={pick.path === "0"} onClick={() => { editMap((t) => removeAt(t, pick.path)); setPick(null); }}>{tr("امسح", "Delete")}</Btn>
                </div>
              </div>
              <Btn className="mt-4 w-full" onClick={() => askTutor(pick)}><GraduationCap className="h-4 w-4" /> {tr("اسأل المدرس عن هذا المفهوم", "Ask the tutor about this")}</Btn>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{tr("اضغط أي مفهوم في الخريطة لتظهر تفاصيله هنا.", "Tap a concept on the map to see its details here.")}</p>
          )}
        </div>
      </div>
    </div>
  );
}
