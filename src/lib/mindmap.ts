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

export const HUES = [268, 208, 138, 176, 28, 330, 196, 96, 250, 8];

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

/* ---------- Poster look: a cloud in the middle, thick coloured branches, pastel cards ---------- */

export const POSTER = { rootW: 288, rootH: 224, cardW: 300, headerH: 52, colGap: 96, gapY: 32, pad: 26 };

export type PEntry =
  | { type: "row"; path: string; title: string; kind: NodeKind; page?: number; h: number; lines: number }
  | { type: "item"; text: string; h: number }
  | { type: "sub"; path: string; title: string; h: number };

export type PGroup = {
  path: string;
  title: string;
  hue: number;
  side: "l" | "r";
  kind: NodeKind;
  /** The pastel card: where it starts and how tall it is. */
  x: number;
  cardY: number;
  cardH: number;
  /** The rounded coloured label above the card. */
  headerX: number;
  headerY: number;
  headerW: number;
  open: boolean;
  childCount: number;
  page?: number;
  /** Width of this branch's card: narrower when two columns share a phone screen. */
  w: number;
  entries: PEntry[];
  /** On a phone, which branch of its side this is, so its connector leaves the spine at its own point. */
  spine?: number;
};

export type PosterLayout = {
  root: { x: number; y: number; w: number; h: number };
  groups: PGroup[];
  links: { x1: number; y1: number; x2: number; y2: number; hue: number }[];
  width: number;
  height: number;
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export const hueFor = (i: number) => hueAt(i);

/** The cloud keeps its shape: its height follows the width it is drawn at. */
const rootHnOf = (w: number) => Math.round((w * 208) / 268);

const ROW_CHARS = Math.max(14, Math.floor((POSTER.cardW - 56) / 7.6));
const ITEM_CHARS = Math.max(16, Math.floor((POSTER.cardW - 72) / 7.2));
const linesOf = (s: string, per: number, max = 10) => Math.min(max, Math.max(1, Math.ceil(s.length / per)));

/**
 * The poster layout: the lesson's title in a cloud, one thick coloured branch per heading, and
 * everything the heading contains inside a pastel card under it, as rounded rows with a check.
 * Long Arabic lines wrap instead of being cut, so a row is as tall as its text needs.
 */
export function layoutPoster(root: MapNode, openSet: Record<string, boolean>, opts: { rtl?: boolean; narrow?: boolean } = {}): PosterLayout {
  const rtl = opts.rtl ?? true;
  const narrow = opts.narrow ?? false;
  const { rootW, rootH, cardW, headerH, colGap, gapY, pad } = POSTER;
  const kids = root.children ?? [];

  /** Everything a branch holds, as rows and bullet lines, with the height each one needs. */
  const entriesFor = (b: MapNode, path: string, open: boolean, w: number): PEntry[] => {
    const entries: PEntry[] = [];
    if (!open) return entries;
    const compact = w < 220;
    const rowChars = Math.max(8, Math.floor((w - (compact ? 34 : 56)) / (compact ? 6.2 : 7.6)));
    const itemChars = Math.max(10, Math.floor((w - (compact ? 40 : 72)) / (compact ? 5.9 : 7.2)));
    const rowLine = compact ? 16 : 20;
    const itemLine = compact ? 15 : 18;
    for (const [j, c] of (b.children ?? []).entries()) {
      const cp = `${path}.${j}`;
      const lines = linesOf(c.title, rowChars, 8);
      entries.push({ type: "row", path: cp, title: c.title, kind: c.kind ?? "concept", ...(c.page ? { page: c.page } : {}), h: lines * rowLine + (compact ? 12 : 16), lines });
      for (const it of c.items ?? []) {
        const l = linesOf(it, itemChars, 14);
        entries.push({ type: "item", text: it, h: l * itemLine + 6 });
      }
      for (const [k, g] of (c.children ?? []).entries()) {
        const l = linesOf(g.title, itemChars, 14);
        entries.push({ type: "sub", path: `${cp}.${k}`, title: g.title, h: l * itemLine + 6 });
      }
    }
    return entries;
  };

  const headerWidth = (title: string) => clamp(150, cardW, 58 + title.length * 8.6 + 34);

  // A phone: the cloud at the top and the branches in two columns beside it, one column to the
  // right and one to the left, so the map reads as branches around a centre rather than a list.
  if (narrow) {
    const W = pad * 2 + cardW;
    const gapX = 12;
    const colW = Math.floor((W - pad * 2 - gapX) / 2);
    const rootWn = Math.min(rootW, W - pad * 2 - 40);
    const rootHn = Math.round(rootHnOf(rootWn));
    const groups: PGroup[] = [];
    const cursors = { l: pad + rootHn + 26, r: pad + rootHn + 26 };
    kids.forEach((b, i) => {
      const path = `0.${i}`;
      const open = openSet[path] ?? true;
      const side: "l" | "r" = (i % 2 === 0) === rtl ? "r" : "l";
      const entries = entriesFor(b, path, open, colW);
      const inner = entries.reduce((s2, e) => s2 + e.h, 0) + Math.max(0, entries.length - 1) * 5;
      const cardH = entries.length ? inner + 20 : 0;
      const headerHn = 42;
      const y = cursors[side];
      const x = side === "r" ? W - pad - colW : pad;
      groups.push({
        path,
        title: b.title,
        hue: hueAt(i),
        side,
        kind: b.kind ?? "heading",
        x,
        w: colW,
        cardY: y + headerHn + (cardH ? 4 : 0),
        cardH,
        headerX: x,
        headerY: y,
        headerW: colW,
        open,
        childCount: b.children?.length ?? 0,
        ...(b.page ? { page: b.page } : {}),
        entries,
        spine: groups.filter((g2) => g2.side === side).length,
      });
      cursors[side] += headerHn + (cardH ? 4 + cardH : 0) + 22;
    });
    const rootX = pad + (W - pad * 2 - rootWn) / 2;
    const links = groups.map((g) => ({
      x1: rootX + rootWn / 2 + (g.side === "r" ? rootWn / 2 - 18 : -(rootWn / 2 - 18)),
      y1: pad + rootHn - 26,
      x2: g.side === "r" ? g.headerX : g.headerX + g.headerW,
      y2: g.headerY + 21,
      hue: g.hue,
    }));
    return {
      root: { x: rootX, y: pad, w: rootWn, h: rootHn },
      groups,
      links,
      width: W,
      height: Math.round(Math.max(cursors.l, cursors.r, pad * 2 + rootHn) + 4),
    };
  }

  const cols: { l: PGroup[]; r: PGroup[] } = { l: [], r: [] };
  const heights = { l: 0, r: 0 };

  kids.forEach((b, i) => {
    const path = `0.${i}`;
    const hue = hueAt(i);
    // Fill the shorter side: the branches spread around the cloud instead of piling on one side.
    const side: "l" | "r" = i === 0 ? (rtl ? "r" : "l") : heights.r <= heights.l ? "r" : "l";
    const open = openSet[path] ?? true;
    const entries = entriesFor(b, path, open, cardW);
    const inner = entries.reduce((s, e) => s + e.h, 0) + Math.max(0, entries.length - 1) * 6;
    const cardH = entries.length ? inner + 28 : 0;
    const headerW = headerWidth(b.title);
    const y = heights[side];
    cols[side].push({
      path,
      title: b.title,
      hue,
      side,
      kind: b.kind ?? "heading",
      x: 0,
      w: cardW,
      cardY: y + headerH + (cardH ? 6 : 0),
      cardH,
      headerX: 0,
      headerY: y,
      headerW,
      open,
      childCount: b.children?.length ?? 0,
      ...(b.page ? { page: b.page } : {}),
      entries,
    });
    heights[side] += headerH + (cardH ? 6 + cardH : 0) + gapY;
  });

  const leftW = cols.l.length ? cardW : 0;
  const rightW = cols.r.length ? cardW : 0;
  const rootX = pad + (leftW ? leftW + colGap : 0);
  const maxColH = Math.max(heights.l - gapY, heights.r - gapY, 0);
  const rootY = pad + Math.max(0, (maxColH - rootH) / 2);
  const width = pad * 2 + leftW + (leftW ? colGap : 0) + rootW + (rightW ? colGap : 0) + rightW;
  const height = pad * 2 + Math.max(maxColH, rootH);

  const groups = [...cols.r, ...cols.l];
  const yShift = { l: pad + Math.max(0, (maxColH - (heights.l - gapY)) / 2), r: pad + Math.max(0, (maxColH - (heights.r - gapY)) / 2) };
  const links: PosterLayout["links"] = [];
  for (const g of groups) {
    const shift = yShift[g.side];
    g.headerY += shift;
    g.cardY += shift;
    g.x = g.side === "r" ? rootX + rootW + colGap : pad;
    // The label hugs the outer edge of its card, so the branch reaches it before the text does.
    g.headerX = g.side === "r" ? g.x + cardW - g.headerW : g.x;
    const y2 = g.headerY + headerH / 2;
    const sameSide = groups.filter((o) => o.side === g.side);
    const idx = sameSide.indexOf(g);
    const spread = sameSide.length > 1 ? (idx - (sameSide.length - 1) / 2) * Math.min(30, (rootH - 90) / Math.max(1, sameSide.length - 1)) : 0;
    const y1 = rootY + rootH / 2 + spread;
    const x1 = g.side === "r" ? rootX + rootW - 34 : rootX + 34;
    const x2 = g.side === "r" ? g.headerX + g.headerW : g.headerX;
    links.push({ x1, y1, x2, y2, hue: g.hue });
  }

  return { root: { x: rootX, y: rootY, w: rootW, h: rootH }, groups, links, width: Math.round(width), height: Math.round(height) };
}
