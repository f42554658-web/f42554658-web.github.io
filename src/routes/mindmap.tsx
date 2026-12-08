import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Download, GraduationCap, Maximize2, Minus, Plus, Printer, Search, Sparkles, X } from "lucide-react";
import { Btn, DocPicker, ErrorNote, PageTitle, printHtml } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { ASK_KEY, AUTO_EXPLAIN_KEY, docContext, takeRouteDoc, useDocs, useLocal, writeLocal } from "@/lib/store";
import { geminiJSON, langHint } from "@/lib/gemini";
import { meta } from "@/lib/meta";

export const Route = createFileRoute("/mindmap")({
  head: () => meta("خريطة المفاهيم — Studley AI", "خرائط مفاهيم عصرية بفروع منحنية ملونة والتكبير والسحب وطي الفروع وتصدير صورة PNG."),
  component: MindMap,
});

type Node = { title: string; note?: string; page?: number; children?: Node[] };

/** The model, or an older saved map, can hand back a node with no title or a children field that is not a list. */
function saneNode(raw: unknown, depth = 0): Node | null {
  if (!raw || typeof raw !== "object" || depth > 8) return null;
  const o = raw as Record<string, unknown>;
  const title = String(o["title"] ?? "").trim();
  if (!title) return null;
  const node: Node = { title };
  const note = typeof o["note"] === "string" && o["note"].trim() ? o["note"] : undefined;
  if (note) node.note = note;
  const page = Number(o["page"]);
  if (Number.isFinite(page) && page > 0) node.page = Math.round(page);
  const kids = Array.isArray(o["children"])
    ? o["children"].map((c) => saneNode(c, depth + 1)).filter((c): c is Node => Boolean(c))
    : [];
  if (kids.length) node.children = kids;
  return node;
}

const NODE_W = 210;
const GAP_X = 120;
const LEAF_H = 56;
const LEAF_GAP = 18;
const ROOT_H = 64;
const HUES = [160, 42, 205, 265, 15, 320, 95, 185];

type Laid = { n: Node; depth: number; path: string; hue: number; x: number; y: number; h: number; open: boolean };
type Link = { x1: number; y1: number; x2: number; y2: number; hue: number };

/** Horizontal tree layout: leaves stack vertically, parents center on children. */
function layout(root: Node, openSet: Record<string, boolean>) {
  const nodes: Laid[] = [];
  const links: Link[] = [];
  let cursor = 0;
  const walk = (n: Node, depth: number, path: string, hue: number): Laid => {
    const open = (openSet[path] ?? depth < 2) && !!n.children?.length;
    const kids = open ? n.children! : [];
    const me: Laid = { n, depth, path, hue, x: depth * (NODE_W + GAP_X), y: 0, h: depth === 0 ? ROOT_H : LEAF_H, open };
    if (kids.length) {
      const ch = kids.map((c, i) => walk(c, depth + 1, `${path}.${i}`, depth === 0 ? HUES[i % HUES.length]! : hue));
      const ys = ch.map((c) => c.y + c.h / 2);
      me.y = (Math.min(...ys) + Math.max(...ys)) / 2 - me.h / 2;
      for (const c of ch) links.push({ x1: me.x + NODE_W, y1: me.y + me.h / 2, x2: c.x, y2: c.y + c.h / 2, hue: c.hue });
    } else {
      me.y = cursor;
      cursor += me.h + LEAF_GAP;
    }
    nodes.push(me);
    return me;
  };
  walk(root, 0, "0", HUES[0]!);
  const maxDepth = Math.max(...nodes.map((n) => n.depth), 0);
  return { nodes, links, height: Math.max(cursor, 160), width: (maxDepth + 1) * (NODE_W + GAP_X) };
}

function collect(n: Node, path = "0", out: string[] = []) {
  if (n.children?.length) {
    out.push(path);
    n.children.forEach((c, i) => collect(c, `${path}.${i}`, out));
  }
  return out;
}

function outline(n: Node, depth = 0): string {
  const line = `${"  ".repeat(depth)}- **${n.title}**${n.note ? ` — ${n.note}` : ""}${n.page ? ` (p. ${n.page})` : ""}`;
  return [line, ...(n.children ?? []).map((c) => outline(c, depth + 1))].join("\n");
}

function MindMap() {
  const { t, tr, lang } = useI18n();
  const [docId, setDocId] = useState("");
  const [docs] = useDocs();
  const [maps, setMaps] = useLocal<Record<string, Node>>("studley.mindmaps", {});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [openSet, setOpenSet] = useState<Record<string, boolean>>({});
  const [pick, setPick] = useState<Laid | null>(null);
  const [q, setQ] = useState("");
  // Panning writes the transform straight to the DOM inside one animation
  // frame, so dragging a big map never re-renders the branches.
  const innerRef = useRef<HTMLDivElement | null>(null);
  const panRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const frameRef = useRef(0);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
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
  const resetView = () => {
    panRef.current = { x: 0, y: 0 };
    zoomRef.current = 1;
    setZoom(1);
    apply();
  };

  const map = docId ? saneNode(maps[docId]) : null;
  const doc = docs.find((d) => d.id === docId);
  useEffect(() => { setPick(null); setOpenSet({}); resetView(); }, [docId]);
  useEffect(() => { apply(); }, [map, openSet]);

  const gen = async () => {
    if (!doc) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await geminiJSON<Node>({
        contents: `Build a hierarchical mind map of this lesson, 3-4 levels deep, 4-7 branches at top level. Each node: {"title": short label, "note": one-line explanation of the concept, "page": the page number it comes from as a plain number, "children": [...]}. Return the root node as JSON only. ${langHint(lang)}\n\n${docContext(doc)}`,
      });
      const clean = saneNode(r);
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
    collect(map).forEach((p) => (o[p] = v));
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

  const laid = map ? layout(map, openSet) : null;

  return (
    <div>
      <PageTitle title={t("mindmap")} sub={tr("اسحب الخريطة، كبّر أو صغّر، واضغط أي مفهوم لتفاصيله.", "Drag the map, zoom in or out, and tap any concept for details.")}>
        <div className="flex flex-wrap gap-2">
          <DocPicker value={docId} onChange={setDocId} />
          <Btn onClick={gen} disabled={!docId || busy}><Sparkles className="h-4 w-4" /> {busy ? tr("بيرسم الخريطة…", "Drawing the map…") : t("generate")}</Btn>
        </div>
      </PageTitle>
      <ErrorNote error={err} />
      {map ? (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-border bg-card px-2 py-1">
            <button onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(2)))} className="rounded-lg p-1 hover:bg-muted"><Minus className="h-4 w-4" /></button>
            <span className="w-12 text-center text-sm tabular-nums" dir="ltr">{Math.round(zoom * 100)}%</span>
            <button onClick={() => setZoom((z) => Math.min(2, +(z + 0.1).toFixed(2)))} className="rounded-lg p-1 hover:bg-muted"><Plus className="h-4 w-4" /></button>
            <button onClick={resetView} className="rounded-lg p-1 hover:bg-muted" title={tr("إعادة الضبط", "Reset")}><Maximize2 className="h-4 w-4" /></button>
          </div>
          <Btn variant="outline" onClick={() => setAll(true)}>{tr("افرد الكل", "Expand all")}</Btn>
          <Btn variant="outline" onClick={() => setAll(false)}>{tr("اطوِ الكل", "Collapse all")}</Btn>
          <Btn variant="outline" onClick={exportPng} disabled={busy}><Download className="h-4 w-4" /> {tr("حفظ صورة PNG", "Save PNG")}</Btn>
          <Btn variant="outline" onClick={() => printHtml(doc?.title ?? "Mind map", outline(map), lang === "ar" ? "rtl" : "ltr")}><Printer className="h-4 w-4" /> {tr("اطبع", "Print")}</Btn>
          <div className="flex items-center gap-2 rounded-xl border border-input bg-card px-3 py-1.5">
            <Search className="h-4 w-4 text-muted-foreground" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("ابحث في المفاهيم…", "Search concepts…")} className="w-40 bg-transparent text-sm outline-none" />
          </div>
        </div>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div
          className="relative h-[34rem] cursor-grab touch-none overflow-hidden rounded-3xl border border-border bg-card active:cursor-grabbing"
          onPointerDown={(e) => {
            drag.current = { x: e.clientX, y: e.clientY, px: panRef.current.x, py: panRef.current.y };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            panRef.current = { x: d.px + (e.clientX - d.x), y: d.py + (e.clientY - d.y) };
            schedule();
          }}
          onPointerUp={(e) => { drag.current = null; e.currentTarget.releasePointerCapture(e.pointerId); }}
          onPointerCancel={() => { drag.current = null; }}
          onWheel={(e) => {
            if (!e.ctrlKey) return;
            e.preventDefault();
            setZoom((z) => Math.min(2, Math.max(0.4, +(z - e.deltaY * 0.002).toFixed(2))));
          }}
        >
          {map && laid ? (
            <div ref={innerRef} className="absolute p-6 will-change-transform" style={{ transform: `translate3d(${panRef.current.x}px, ${panRef.current.y}px, 0) scale(${zoom})`, transformOrigin: "top left" }}>
              <div className="relative" style={{ width: laid.width, height: laid.height }} dir="ltr">
                <svg className="absolute inset-0" width={laid.width} height={laid.height} aria-hidden>
                  {laid.links.map((l, i) => (
                    <path
                      key={i}
                      d={`M ${l.x1} ${l.y1} C ${l.x1 + GAP_X / 2} ${l.y1}, ${l.x2 - GAP_X / 2} ${l.y2}, ${l.x2} ${l.y2}`}
                      fill="none"
                      stroke={`hsl(${l.hue} 50% 62%)`}
                      strokeWidth={2.5}
                      strokeLinecap="round"
                    />
                  ))}
                </svg>
                {laid.nodes.map((n) => {
                  const hit = !!q && (n.n.title + (n.n.note ?? "")).toLowerCase().includes(q.toLowerCase());
                  const isRoot = n.depth === 0;
                  const style: React.CSSProperties = isRoot
                    ? { left: n.x, top: n.y, width: NODE_W, height: n.h }
                    : { left: n.x, top: n.y, width: NODE_W, height: n.h, backgroundColor: `hsl(${n.hue} 60% 93%)`, border: `1.5px solid hsl(${n.hue} 45% 62%)`, color: `hsl(${n.hue} 55% 24%)` };
                  return (
                    <button
                      key={n.path}
                      onClick={() => setPick(n)}
                      style={style}
                      className={`absolute flex items-center gap-1 rounded-2xl px-3 text-start shadow-sm transition hover:brightness-105 ${isRoot ? "bg-primary text-primary-foreground" : ""} ${pick?.path === n.path ? "ring-2 ring-[var(--ring)] ring-offset-2" : ""} ${hit ? "outline-2 outline-accent-strong" : ""}`}
                    >
                      {n.n.children?.length ? (
                        <span
                          onClick={(e) => { e.stopPropagation(); setOpenSet((o) => ({ ...o, [n.path]: !n.open })); }}
                          className="grid h-5 w-5 shrink-0 cursor-pointer place-items-center rounded-full hover:brightness-90"
                          aria-label="toggle"
                        >
                          <ChevronDown className={`h-3.5 w-3.5 transition ${n.open ? "" : "-rotate-90"}`} />
                        </span>
                      ) : null}
                      <span className="min-w-0 flex-1">
                        <span className={`line-clamp-2 block font-semibold ${isRoot ? "text-base font-bold" : "text-[13px]"}`}>{n.n.title}</span>
                        {n.n.page ? <span className="block text-[10px] opacity-70" dir="ltr">p. {n.n.page}</span> : null}
                      </span>
                    </button>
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
                <h3 className="text-lg font-bold">{pick.n.title}</h3>
                <button onClick={() => setPick(null)} className="rounded-lg p-1 hover:bg-muted"><X className="h-4 w-4" /></button>
              </div>
              {pick.n.page ? <div className="mt-1 text-xs text-muted-foreground">{tr("صفحة", "Page")} {pick.n.page}</div> : null}
              <p className="mt-3 text-sm leading-relaxed">{pick.n.note ?? tr("لا يوجد شرح مختصر لهذا الفرع.", "No short note for this branch.")}</p>
              {pick.n.children?.length ? (
                <ul className="mt-3 list-disc space-y-1 ps-5 text-sm text-muted-foreground">
                  {pick.n.children.map((c, i) => <li key={i}>{c.title}</li>)}
                </ul>
              ) : null}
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
