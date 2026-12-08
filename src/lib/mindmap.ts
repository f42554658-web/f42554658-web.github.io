/**
 * Mind maps: reading a map out of a lesson's own structure, laying it out, and the tree helpers
 * the page and the editor share.
 *
 * The map is built from the headings the lesson actually has — its definitions, its bullet lists
 * and its examples become typed branches — instead of asking the model for "3-4 levels, 4-7
 * branches", which produced a flat three-branch summary of any file.
 *
 * Pure functions, no imports: the page, the review mode and the editor all use them.
 */

export type NodeKind = "root" | "heading" | "concept" | "definition" | "list" | "example" | "note";

const KINDS: NodeKind[] = ["root", "heading", "concept", "definition", "list", "example", "note"];

export type MapNode = {
  title: string;
  note?: string;
  page?: number;
  kind?: NodeKind;
  /** The lesson's own bullet points, kept as a list rather than squeezed into the title. */
  items?: string[];
  children?: MapNode[];
};

/** A node from the model, or from an older saved map, with every field checked. */
export function saneNode(raw: unknown, depth = 0): MapNode | null {
  if (!raw || typeof raw !== "object" || depth > 10) return null;
  const o = raw as Record<string, unknown>;
  const title = String(o["title"] ?? "").trim().slice(0, 200);
  if (!title) return null;
  const node: MapNode = { title };
  const note = typeof o["note"] === "string" ? o["note"].trim().slice(0, 400) : "";
  if (note) node.note = note;
  const page = Number(o["page"]);
  if (Number.isFinite(page) && page > 0) node.page = Math.round(page);
  const kind = String(o["kind"] ?? "") as NodeKind;
  if (KINDS.includes(kind) && depth > 0) node.kind = kind;
  if (Array.isArray(o["items"])) {
    const items = o["items"].map((x) => String(x ?? "").trim().slice(0, 300)).filter(Boolean).slice(0, 20);
    if (items.length) node.items = items;
  }
  const kids = Array.isArray(o["children"])
    ? o["children"].map((c) => saneNode(c, depth + 1)).filter((c): c is MapNode => Boolean(c))
    : [];
  if (kids.length) node.children = kids;
  return node;
}

export type OutlineSection = {
  heading: string;
  page?: number;
  definitions: { term: string; meaning?: string }[];
  points: string[];
  examples: string[];
};
export type Outline = { title?: string; sections: OutlineSection[] };

const str = (v: unknown, max = 300) => String(v ?? "").trim().slice(0, max);
const list = (v: unknown, max: number, each = 300): string[] =>
  Array.isArray(v) ? v.map((x) => str(x, each)).filter(Boolean).slice(0, max) : [];

/**
 * The lesson's own structure as the model read it: headings in order, with what sits under each.
 * Nothing is invented — a section without definitions simply has none.
 */
export function saneOutline(raw: unknown): Outline {
  const o = (raw ?? {}) as Record<string, unknown>;
  const sections = Array.isArray(o["sections"]) ? o["sections"] : [];
  const out: OutlineSection[] = [];
  for (const s of sections.slice(0, 14)) {
    if (!s || typeof s !== "object") continue;
    const r = s as Record<string, unknown>;
    const heading = str(r["heading"] ?? r["title"] ?? r["name"], 200);
    if (!heading) continue;
    const page = Number(r["page"]);
    const defs = Array.isArray(r["definitions"]) ? r["definitions"] : [];
    out.push({
      heading,
      ...(Number.isFinite(page) && page > 0 ? { page: Math.round(page) } : {}),
      definitions: defs
        .map((d) => {
          if (typeof d === "string") return { term: str(d, 160) };
          const q = (d ?? {}) as Record<string, unknown>;
          const term = str(q["term"] ?? q["title"] ?? q["name"], 160);
          const meaning = str(q["meaning"] ?? q["definition"] ?? q["note"], 300);
          return term ? { term, ...(meaning ? { meaning } : {}) } : null;
        })
        .filter((d): d is { term: string; meaning?: string } => Boolean(d))
        .slice(0, 8),
      points: list(r["points"] ?? r["bullets"] ?? r["list"], 10),
      examples: list(r["examples"] ?? r["example"], 5),
    });
  }
  const title = str(o["title"] ?? o["lesson"], 200);
  return { ...(title ? { title } : {}), sections: out };
}

/** The map itself: one branch per heading, with definitions, points and examples under it. */
export function treeFromOutline(o: Outline, fallbackTitle: string, labels: { points: string; more: string }): MapNode {
  const root: MapNode = { title: o.title?.trim() || fallbackTitle, kind: "root", children: [] };
  for (const s of o.sections) {
    const branch: MapNode = { title: s.heading, kind: "heading" };
    if (s.page) branch.page = s.page;
    const kids: MapNode[] = [];
    for (const d of s.definitions) {
      const n: MapNode = { title: d.term, kind: "definition" };
      if (d.meaning) n.note = d.meaning;
      if (s.page) n.page = s.page;
      kids.push(n);
    }
    if (s.points.length) {
      const n: MapNode = { title: labels.points, kind: "list", items: s.points };
      if (s.page) n.page = s.page;
      kids.push(n);
    }
    for (const e of s.examples) {
      const n: MapNode = { title: e, kind: "example" };
      if (s.page) n.page = s.page;
      kids.push(n);
    }
    if (kids.length) branch.children = kids;
    root.children!.push(branch);
  }
  return root;
}

export type Orientation = "h" | "v";
export type Laid = {
  n: MapNode;
  depth: number;
  path: string;
  hue: number;
  x: number;
  y: number;
  w: number;
  h: number;
  open: boolean;
  childCount: number;
};
export type Link = { x1: number; y1: number; x2: number; y2: number; hue: number };

export const NODE_W = 208;
const GAP_X = 96;
const GAP_Y = 14;
const V_GAP = 56;
const V_LEVEL_MIN = 104;
const ROOT_W = 232;

export const HUES = [160, 42, 205, 265, 15, 320, 95, 185, 240, 60];

/** A taller box for a longer title, so two nodes never run into each other. */
export function nodeHeight(n: MapNode, w = NODE_W): number {
  const perLine = Math.max(10, Math.floor((w - 34) / 7));
  const lines = Math.min(3, Math.max(1, Math.ceil(n.title.length / perLine)));
  const extra = (n.page ? 13 : 0) + (n.items?.length ? 14 : 0);
  return Math.max(46, Math.min(104, 28 + lines * 17 + extra));
}

const hueAt = (i: number) => HUES[i % HUES.length]!;

/** Every branch path that has children, so "collapse all" can reach all of them. */
export function collectPaths(n: MapNode, path = "0", out: string[] = []): string[] {
  if (n.children?.length) {
    out.push(path);
    n.children.forEach((c, i) => collectPaths(c, `${path}.${i}`, out));
  }
  return out;
}

/** The node at a path like "0.2.1", with its parent path, for editing. */
export function nodeAt(root: MapNode, path: string): { node: MapNode; parent: MapNode | null; index: number } | null {
  const parts = path.split(".").map((p) => Number(p));
  let node: MapNode = root;
  let parent: MapNode | null = null;
  let index = 0;
  for (let i = 1; i < parts.length; i++) {
    const next = node.children?.[parts[i]!];
    if (!next) return null;
    parent = node;
    index = parts[i]!;
    node = next;
  }
  return { node, parent, index };
}

export function layout(
  root: MapNode,
  openSet: Record<string, boolean>,
  opts: { orientation: Orientation; rtl?: boolean } = { orientation: "h" },
): { nodes: Laid[]; links: Link[]; width: number; height: number } {
  const nodes: Laid[] = [];
  const links: Link[] = [];
  const isOpen = (path: string, depth: number, n: MapNode) => (openSet[path] ?? depth < 1) && Boolean(n.children?.length);

  if (opts.orientation === "v") {
    // Top-down: children side by side under the parent, each subtree as wide as its own content.
    const levelH: number[] = [];
    const measure = (n: MapNode, depth: number, path: string, hue: number): { w: number; kids: { w: number; at: number }[] } => {
      const w = depth === 0 ? ROOT_W : NODE_W;
      const open = isOpen(path, depth, n);
      const h = nodeHeight(n, w);
      levelH[depth] = Math.max(levelH[depth] ?? 0, h);
      if (!open) return { w, kids: [] };
      const kids = n.children!.map((c, i) => measure(c, depth + 1, `${path}.${i}`, depth === 0 ? hueAt(i) : hue));
      const total = kids.reduce((s, k) => s + k.w, 0) + Math.max(0, kids.length - 1) * GAP_X;
      return { w: Math.max(w, total), kids: kids.map((k) => ({ w: k.w, at: 0 })) };
    };
    const yAt = (depth: number) => {
      let y = 0;
      for (let d = 0; d < depth; d++) y += (levelH[d] ?? 0) + V_GAP;
      return y;
    };
    const place = (n: MapNode, depth: number, path: string, hue: number, left: number, width: number): Laid => {
      const open = isOpen(path, depth, n);
      const w = depth === 0 ? ROOT_W : NODE_W;
      const h = nodeHeight(n, w);
      const me: Laid = { n, depth, path, hue, x: left + (width - w) / 2, y: yAt(depth), w, h, open, childCount: n.children?.length ?? 0 };
      nodes.push(me);
      if (open) {
        const kids = n.children!;
        const measured = kids.map((c, i) => ({ c, i, m: measure(c, depth + 1, `${path}.${i}`, depth === 0 ? hueAt(i) : hue) }));
        const total = measured.reduce((s, k) => s + k.m.w, 0) + Math.max(0, kids.length - 1) * GAP_X;
        let x = left + (width - total) / 2;
        for (const k of measured) {
          const child = place(k.c, depth + 1, `${path}.${k.i}`, depth === 0 ? hueAt(k.i) : hue, x, k.m.w);
          links.push({ x1: me.x + me.w / 2, y1: me.y + me.h, x2: child.x + child.w / 2, y2: child.y, hue: child.hue });
          x += k.m.w + GAP_X;
        }
      }
      return me;
    };
    const rootMeasure = measure(root, 0, "0", hueAt(0));
    place(root, 0, "0", hueAt(0), 0, rootMeasure.w);
    const width = Math.max(...nodes.map((n) => n.x + n.w), 0);
    const height = Math.max(...nodes.map((n) => n.y + n.h), 0);
    return { nodes, links, width: Math.round(width), height: Math.round(height) };
  }

  // Sideways: leaves stack vertically, each parent centres on its children.
  let cursor = 0;
  const walk = (n: MapNode, depth: number, path: string, hue: number): Laid => {
    const open = isOpen(path, depth, n);
    const w = depth === 0 ? ROOT_W : NODE_W;
    const h = nodeHeight(n, w);
    const me: Laid = { n, depth, path, hue, x: depth * (NODE_W + GAP_X), y: 0, w, h, open, childCount: n.children?.length ?? 0 };
    if (open) {
      const kids = n.children!.map((c, i) => walk(c, depth + 1, `${path}.${i}`, depth === 0 ? hueAt(i) : hue));
      const tops = kids.map((c) => c.y);
      const bottoms = kids.map((c) => c.y + c.h);
      me.y = (Math.min(...tops) + Math.max(...bottoms)) / 2 - h / 2;
      for (const c of kids) links.push({ x1: me.x + me.w, y1: me.y + h / 2, x2: c.x, y2: c.y + c.h / 2, hue: c.hue });
    } else {
      me.y = cursor;
      cursor += h + GAP_Y;
    }
    nodes.push(me);
    return me;
  };
  walk(root, 0, "0", hueAt(0));
  const width = Math.max(...nodes.map((n) => n.x + n.w), 0);
  const height = Math.max(cursor, 120);
  if (!opts.rtl) return { nodes, links, width: Math.round(width), height: Math.round(height) };

  // Arabic reads right to left: the root sits on the right and the branches grow leftwards.
  for (const n of nodes) n.x = width - n.x - n.w;
  for (const l of links) {
    l.x1 = width - l.x1;
    l.x2 = width - l.x2;
  }
  return { nodes, links, width: Math.round(width), height: Math.round(height) };
}

/** The map as an indented outline, for printing and for turning a branch into cards. */
export function outline(n: MapNode, depth = 0): string {
  const line = `${"  ".repeat(depth)}- **${n.title}**${n.note ? ` — ${n.note}` : ""}${n.page ? ` (p. ${n.page})` : ""}`;
  const items = n.items?.length ? [`${"  ".repeat(depth + 1)}${n.items.map((i) => `- ${i}`).join("\n")}`] : [];
  return [line, ...items, ...(n.children ?? []).map((c) => outline(c, depth + 1))].join("\n");
}

/* ---------- Editing: every change returns a new tree, so a saved map is one object ---------- */

const clone = (n: MapNode): MapNode => ({
  ...n,
  ...(n.children ? { children: n.children.map(clone) } : {}),
  ...(n.items ? { items: [...n.items] } : {}),
});

/** Replace one node in place (rename, note, page, kind) and return a new tree. */
export function updateAt(root: MapNode, path: string, patch: (n: MapNode) => MapNode): MapNode {
  const parts = path.split(".").map(Number);
  const next = clone(root);
  let node: MapNode | undefined = next;
  for (let i = 1; i < parts.length && node; i++) node = node.children?.[parts[i]!];
  if (!node) return root;
  const changed = patch(clone(node));
  if (parts.length === 1) return changed;
  const parentParts = parts.slice(0, -1);
  let parent: MapNode | undefined = next;
  for (let i = 1; i < parentParts.length && parent; i++) parent = parent.children?.[parentParts[i]!];
  const index = parts[parts.length - 1]!;
  if (!parent?.children) return root;
  parent.children[index] = changed;
  return next;
}

/** Add a child to a node (the root included) and return a new tree. */
export function addChild(root: MapNode, path: string, child: MapNode): MapNode {
  return updateAt(root, path, (n) => ({ ...n, children: [...(n.children ?? []), child] }));
}

/** Remove a node (never the root) and return a new tree. */
export function removeAt(root: MapNode, path: string): MapNode {
  if (path === "0") return root;
  const parts = path.split(".").map(Number);
  const parentParts = parts.slice(0, -1);
  const index = parts[parts.length - 1]!;
  const parentPath = parentParts.join(".");
  return updateAt(root, parentPath, (n) => {
    const kids = (n.children ?? []).filter((_, i) => i !== index);
    if (kids.length) return { ...n, children: kids };
    const rest = { ...n };
    delete rest.children;
    return rest;
  });
}

/**
 * Move a node (with its whole subtree) under another node. Refuses a move into the node's own
 * subtree, which would cut that branch off the map, and a move onto itself.
 */
export function moveNode(root: MapNode, from: string, to: string): MapNode {
  if (from === to || from === "0") return root;
  if (to === from || to.startsWith(`${from}.`)) return root;
  const found = nodeAt(root, from);
  if (!found?.node) return root;
  const without = removeAt(root, from);
  const moved = clone(found.node);
  // The target is still reachable by its own path: only the moved node's branch changed.
  return addChild(without, to, moved);
}

/** Every node as a flat list of path + title, for the "move under…" picker. */
export function flatNodes(root: MapNode, path = "0", depth = 0, out: { path: string; title: string; depth: number }[] = []) {
  out.push({ path, title: root.title, depth });
  root.children?.forEach((c, i) => flatNodes(c, `${path}.${i}`, depth + 1, out));
  return out;
}
