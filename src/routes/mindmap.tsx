import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { ChevronDown, Sparkles } from "lucide-react";
import { Btn, DocPicker, ErrorNote, PageTitle } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { docContext, useDocs, useLocal } from "@/lib/store";
import { geminiJSON, langHint } from "@/lib/gemini";
import { meta } from "@/lib/meta";

export const Route = createFileRoute("/mindmap")({
  head: () => meta("خريطة المفاهيم — Studley AI", "خرائط مفاهيم تفاعلية تلخّص الدروس بشكل شجري."),
  component: MindMap,
});

type Node = { title: string; note?: string; children?: Node[] };

const TONES = ["bg-primary text-primary-foreground", "bg-accent text-accent-foreground", "bg-secondary text-secondary-foreground", "bg-muted text-foreground"];

function Branch({ n, depth }: { n: Node; depth: number }) {
  const [open, setOpen] = useState(depth < 2);
  const has = !!n.children?.length;
  return (
    <li className="relative">
      <button onClick={() => has && setOpen(!open)} className={`my-1 inline-flex max-w-full items-start gap-2 rounded-2xl px-4 py-2 text-start shadow-sm ${TONES[Math.min(depth, 3)]}`}>
        {has ? <ChevronDown className={`mt-0.5 h-4 w-4 shrink-0 transition ${open ? "" : "-rotate-90 rtl:rotate-90"}`} /> : null}
        <span>
          <span className={depth === 0 ? "text-lg font-bold" : "font-semibold"}>{n.title}</span>
          {n.note ? <span className="block text-xs opacity-80">{n.note}</span> : null}
        </span>
      </button>
      {has && open ? (
        <ul className="ms-5 border-s-2 border-border ps-4">
          {n.children!.map((c, i) => <Branch key={i} n={c} depth={depth + 1} />)}
        </ul>
      ) : null}
    </li>
  );
}

function MindMap() {
  const { t, tr, lang } = useI18n();
  const [docId, setDocId] = useState("");
  const [docs] = useDocs();
  const [maps, setMaps] = useLocal<Record<string, Node>>("studley.mindmaps", {});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const gen = async () => {
    const doc = docs.find((d) => d.id === docId);
    if (!doc) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await geminiJSON<Node>({
        contents: `Build a hierarchical mind map of this lesson, covering EVERY concept, fact and detail in the whole file (every section and line) — as many branches and levels as needed, do not limit. Each node: {"title": short label, "note": optional one-line explanation with (p. N), "children": [...]}. Return the root node as JSON. ${langHint(lang)}\n\n${docContext(doc)}`,
      });
      setMaps((p) => ({ ...p, [docId]: r }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const map = maps[docId];
  return (
    <div>
      <PageTitle title={t("mindmap")} sub={tr("اضغط على أي فرع لفتحه أو إغلاقه.", "Tap any branch to expand or collapse.")}>
        <div className="flex flex-wrap gap-2">
          <DocPicker value={docId} onChange={setDocId} />
          <Btn onClick={gen} disabled={!docId || busy}><Sparkles className="h-4 w-4" /> {busy ? t("working") : t("generate")}</Btn>
        </div>
      </PageTitle>
      <ErrorNote error={err} />
      <div className="overflow-x-auto rounded-3xl border border-border bg-card p-6">
        {map ? <ul><Branch n={map} depth={0} /></ul> : <p className="text-center text-muted-foreground">{tr("ولّد خريطة للمستند المختار.", "Generate a map for the selected document.")}</p>}
      </div>
    </div>
  );
}
