import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, GraduationCap, Maximize2, Minus, Plus, Printer, Search, Sparkles, X } from "lucide-react";
import { Btn, DocPicker, ErrorNote, PageTitle, printHtml } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { ASK_KEY, AUTO_EXPLAIN_KEY, docContext, useDocs, useLocal, writeLocal } from "@/lib/store";
import { geminiJSON, langHint } from "@/lib/gemini";
import { meta } from "@/lib/meta";

export const Route = createFileRoute("/mindmap")({
  head: () => meta("خريطة المفاهيم — Studley AI", "خرائط مفاهيم تفاعلية بالتكبير والسحب وطي الفروع وشرح كل مفهوم مع رقم صفحته."),
  component: MindMap,
});

type Node = { title: string; note?: string; page?: number; children?: Node[] };

const TONES = ["bg-primary text-primary-foreground", "bg-accent text-accent-foreground", "bg-secondary text-secondary-foreground", "bg-muted text-foreground"];

function Branch({ n, depth, path, openSet, setOpen, onPick, q }: {
  n: Node; depth: number; path: string;
  openSet: Record<string, boolean>;
  setOpen: (p: string, v: boolean) => void;
  onPick: (n: Node) => void;
  q: string;
}) {
  const has = !!n.children?.length;
  const open = openSet[path] ?? depth < 2;
  const hit = !!q && (n.title + (n.note ?? "")).toLowerCase().includes(q.toLowerCase());
  return (
    <li className="relative">
      <div className="my-1 flex items-start gap-1">
        {has ? (
          <button onClick={() => setOpen(path, !open)} className="mt-2 rounded-full p-1 hover:bg-muted" aria-label="toggle">
            <ChevronDown className={`h-4 w-4 transition ${open ? "" : "-rotate-90 rtl:rotate-90"}`} />
          </button>
        ) : (
          <span className="w-6" />
        )}
        <button
          onClick={() => onPick(n)}
          className={`max-w-[22rem] rounded-2xl px-4 py-2 text-start shadow-sm transition hover:brightness-110 ${TONES[Math.min(depth, 3)]} ${hit ? "ring-2 ring-offset-2 ring-[var(--ring)]" : ""}`}
        >
          <span className={depth === 0 ? "text-lg font-bold" : "font-semibold"}>{n.title}</span>
          {n.note ? <span className="mt-0.5 block text-xs opacity-80">{n.note}</span> : null}
          {n.page ? <span className="mt-0.5 block text-[10px] opacity-70">p. {n.page}</span> : null}
        </button>
      </div>
      {has && open ? (
        <ul className="ms-6 border-s-2 border-border ps-4">
          {n.children!.map((c, i) => (
            <Branch key={i} n={c} depth={depth + 1} path={`${path}.${i}`} openSet={openSet} setOpen={setOpen} onPick={onPick} q={q} />
          ))}
        </ul>
      ) : null}
    </li>
  );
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
  const [pick, setPick] = useState<Node | null>(null);
  const [q, setQ] = useState("");
  // Panning writes the transform straight to the DOM inside one animation
  // frame, so dragging a big map never re-renders the branches.
  const innerRef = useRef<HTMLDivElement | null>(null);
  const panRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const frameRef = useRef(0);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const nav = useNavigate();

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

  const map = maps[docId];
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
      setMaps((p) => ({ ...p, [docId]: r }));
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

  const askTutor = (n: Node) => {
    writeLocal(AUTO_EXPLAIN_KEY, "");
    writeLocal(ASK_KEY, tr(`اشرح لي مفهوم "${n.title}" بالتفصيل مع مثال${n.page ? ` (صفحة ${n.page})` : ""}.`, `Explain the concept "${n.title}" in detail with an example${n.page ? ` (page ${n.page})` : ""}.`));
    nav({ to: "/tutor" });
  };

  return (
    <div>
      <PageTitle title={t("mindmap")} sub={tr("اسحب الخريطة، كبّر أو صغّر، واضغط أي مفهوم لتفاصيله.", "Drag the map, zoom in or out, and tap any concept for details.")}>
        <div className="flex flex-wrap gap-2">
          <DocPicker value={docId} onChange={setDocId} />
          <Btn onClick={gen} disabled={!docId || busy}><Sparkles className="h-4 w-4" /> {busy ? t("working") : t("generate")}</Btn>
        </div>
      </PageTitle>
      <ErrorNote error={err} />
      {map ? (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-border bg-card px-2 py-1">
            <button onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(2)))} className="rounded-lg p-1 hover:bg-muted"><Minus className="h-4 w-4" /></button>
            <span className="w-12 text-center text-sm">{Math.round(zoom * 100)}%</span>
            <button onClick={() => setZoom((z) => Math.min(2, +(z + 0.1).toFixed(2)))} className="rounded-lg p-1 hover:bg-muted"><Plus className="h-4 w-4" /></button>
            <button onClick={resetView} className="rounded-lg p-1 hover:bg-muted" title={tr("إعادة الضبط", "Reset")}><Maximize2 className="h-4 w-4" /></button>
          </div>
          <Btn variant="outline" onClick={() => setAll(true)}>{tr("افرد الكل", "Expand all")}</Btn>
          <Btn variant="outline" onClick={() => setAll(false)}>{tr("اطوِ الكل", "Collapse all")}</Btn>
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
          {map ? (
            <div ref={innerRef} className="absolute p-6 will-change-transform" style={{ transform: `translate3d(${panRef.current.x}px, ${panRef.current.y}px, 0) scale(${zoom})`, transformOrigin: "top left" }}>
              <ul><Branch n={map} depth={0} path="0" openSet={openSet} setOpen={(p, v) => setOpenSet((o) => ({ ...o, [p]: v }))} onPick={setPick} q={q} /></ul>
            </div>
          ) : (
            <p className="grid h-full place-items-center px-6 text-center text-muted-foreground">{tr("ولّد خريطة للمستند المختار.", "Generate a map for the selected document.")}</p>
          )}
        </div>

        <div className="rounded-3xl border border-border bg-card p-4">
          {pick ? (
            <div>
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-lg font-bold">{pick.title}</h3>
                <button onClick={() => setPick(null)} className="rounded-lg p-1 hover:bg-muted"><X className="h-4 w-4" /></button>
              </div>
              {pick.page ? <div className="mt-1 text-xs text-muted-foreground">{tr("صفحة", "Page")} {pick.page}</div> : null}
              <p className="mt-3 text-sm leading-relaxed">{pick.note ?? tr("لا يوجد شرح مختصر لهذا الفرع.", "No short note for this branch.")}</p>
              {pick.children?.length ? (
                <ul className="mt-3 list-disc space-y-1 ps-5 text-sm text-muted-foreground">
                  {pick.children.map((c, i) => <li key={i}>{c.title}</li>)}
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
