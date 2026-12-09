/**
 * The old binary PowerPoint format (.ppt/.pps/.pot) has no zip and no XML: it is a compound file
 * (OLE2) holding a "PowerPoint Document" stream made of records. The slide text sits in text atoms
 * inside "SlideListWithText" containers, one SlidePersistAtom per slide. That is all this reads, so
 * a lecture downloaded as .ppt can be studied in the app without converting it anywhere.
 */

const RT_DOCUMENT = 0x03e8;
const RT_SLIDE = 0x03ee;
const RT_NOTES = 0x03f0;
const RT_SLIDE_LIST_WITH_TEXT = 0x0ff0;
const RT_SLIDE_PERSIST_ATOM = 0x03f3;
const RT_TEXT_CHARS_ATOM = 0x0fa0;
const RT_TEXT_BYTES_ATOM = 0x0fa8;
const RT_CSTRING = 0x0fba;

type Dir = { name: string; type: number; start: number; size: number };

function isCfb(bytes: Uint8Array): boolean {
  return (
    bytes.length > 512 &&
    bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 && bytes[5] === 0xb1 && bytes[6] === 0x1a && bytes[7] === 0xe1
  );
}

/** Pull one named stream out of a compound file. */
function cfbStream(bytes: Uint8Array, wanted: string): Uint8Array | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (o: number) => view.getUint16(o, true);
  const u32 = (o: number) => view.getUint32(o, true);
  const ssz = 1 << u16(30);
  const mssz = 1 << u16(32);
  const firstDir = u32(48);
  const cutoff = u32(56);
  const firstMiniFat = u32(60);
  const firstDifat = u32(68);
  const numDifat = u32(72);
  const at = (sector: number) => (sector + 1) * ssz;

  const fatSectors: number[] = [];
  for (let i = 0; i < 109; i++) {
    const s = u32(76 + i * 4);
    if (s < 0xfffffffa) fatSectors.push(s);
  }
  let difat = firstDifat;
  for (let k = 0; k < numDifat && difat < 0xfffffffa; k++) {
    const off = at(difat);
    const per = ssz / 4 - 1;
    for (let i = 0; i < per; i++) {
      const s = view.getUint32(off + i * 4, true);
      if (s < 0xfffffffa) fatSectors.push(s);
    }
    difat = view.getUint32(off + per * 4, true);
  }
  const fat: number[] = [];
  for (const s of fatSectors) {
    const off = at(s);
    for (let i = 0; i < ssz / 4; i++) fat.push(view.getUint32(off + i * 4, true));
  }

  const chainOf = (start: number, table: number[]): number[] => {
    const out: number[] = [];
    let cur = start;
    while (cur < 0xfffffffa && out.length < 1e6) {
      out.push(cur);
      cur = table[cur] ?? 0xfffffffe;
    }
    return out;
  };
  const readChain = (start: number, size: number): Uint8Array => {
    const out = new Uint8Array(size);
    let p = 0;
    for (const s of chainOf(start, fat)) {
      const off = at(s);
      if (off + ssz > bytes.length) break;
      const n = Math.min(ssz, size - p);
      if (n <= 0) break;
      out.set(bytes.subarray(off, off + n), p);
      p += n;
    }
    return out;
  };

  // Directory entries, 128 bytes each.
  const dirBytes: number[] = [];
  for (const s of chainOf(firstDir, fat)) {
    const off = at(s);
    if (off + ssz > bytes.length) break;
    for (let i = 0; i < ssz; i++) dirBytes.push(bytes[off + i]!);
  }
  const entries: Dir[] = [];
  for (let o = 0; o + 128 <= dirBytes.length; o += 128) {
    const len = (dirBytes[o + 64]! | (dirBytes[o + 65]! << 8)) / 2;
    let name = "";
    for (let i = 0; i < Math.max(0, len - 1); i++) {
      name += String.fromCharCode(dirBytes[o + i * 2]! | (dirBytes[o + i * 2 + 1]! << 8));
    }
    const start = dirBytes[o + 116]! | (dirBytes[o + 117]! << 8) | (dirBytes[o + 118]! << 16) | (dirBytes[o + 119]! << 24);
    const size = dirBytes[o + 120]! | (dirBytes[o + 121]! << 8) | (dirBytes[o + 122]! << 16) | (dirBytes[o + 123]! << 24);
    entries.push({ name, type: dirBytes[o + 66]!, start: start >>> 0, size: size >>> 0 });
  }
  const target = entries.find((e) => e.type === 2 && e.name === wanted);
  if (!target) return null;
  if (target.size >= cutoff) return readChain(target.start, target.size);

  // Small stream: the bytes live inside the root entry's mini stream.
  const root = entries.find((e) => e.type === 5);
  if (!root) return null;
  const mini = readChain(root.start, root.size);
  const miniFat: number[] = [];
  for (const s of chainOf(firstMiniFat, fat)) {
    const off = at(s);
    if (off + ssz > bytes.length) break;
    for (let i = 0; i < ssz / 4; i++) miniFat.push(view.getUint32(off + i * 4, true));
  }
  const out = new Uint8Array(target.size);
  let p = 0;
  for (const s of chainOf(target.start, miniFat)) {
    const off = s * mssz;
    if (off + mssz > mini.length) break;
    const n = Math.min(mssz, target.size - p);
    if (n <= 0) break;
    out.set(mini.subarray(off, off + n), p);
    p += n;
  }
  return out;
}

type Rec = { type: number; inst: number; ver: number; data: Uint8Array };

function records(buf: Uint8Array): Rec[] {
  const out: Rec[] = [];
  let o = 0;
  while (o + 8 <= buf.length) {
    const head = buf[o]! | (buf[o + 1]! << 8);
    const type = buf[o + 2]! | (buf[o + 3]! << 8);
    const len = (buf[o + 4]! | (buf[o + 5]! << 8) | (buf[o + 6]! << 16) | (buf[o + 7]! << 24)) >>> 0;
    if (o + 8 + len > buf.length) break;
    out.push({ ver: head & 0xf, inst: head >> 4, type, data: buf.subarray(o + 8, o + 8 + len) });
    o += 8 + len;
  }
  return out;
}

function utf16(data: Uint8Array): string {
  let s = "";
  for (let i = 0; i + 1 < data.length; i += 2) s += String.fromCharCode(data[i]! | (data[i + 1]! << 8));
  return s;
}

function latin(data: Uint8Array): string {
  let s = "";
  for (let i = 0; i < data.length; i++) s += String.fromCharCode(data[i]!);
  return s;
}

function atomText(r: Rec): string | null {
  if (r.type === RT_TEXT_CHARS_ATOM) return utf16(r.data);
  if (r.type === RT_TEXT_BYTES_ATOM || r.type === RT_CSTRING) return latin(r.data);
  return null;
}

/** Every text run inside one record container, in document order. */
function textOf(list: Rec[]): string[] {
  const out: string[] = [];
  for (const r of list) {
    if (r.ver === 0xf) {
      out.push(...textOf(records(r.data)));
      continue;
    }
    const text = atomText(r);
    if (text === null) continue;
    const clean = text
      .replace(/\r/g, "\n")
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
      .split("\n")
      .map((line) => line.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .join("\n");
    if (clean) out.push(clean);
  }
  return out;
}

/** Drop the placeholder runs every slide carries (slide number, empty field codes, bullets). */
function tidy(lines: string[]): string {
  const seen = new Set<string>();
  const keep: string[] = [];
  for (const line of lines) {
    if (/^[_\s]*P\s*P\s*T\s*[\d_\s]*$/i.test(line)) continue;
    if (/^[*\u2022\-\u2013\s]*$/.test(line)) continue;
    if (seen.has(line)) continue;
    seen.add(line);
    keep.push(line);
  }
  return keep.join("\n").trim();
}

/**
 * One text "page" per slide. Speaker notes are left out on purpose: the old format links a notes
 * page to its slide through a persist directory this reader does not follow, and a note on the
 * wrong slide would be worse than no note at all.
 */
function slidePages(doc: Uint8Array): string[] {
  const top = records(doc);
  const slides = top.filter((r) => r.type === RT_SLIDE && r.ver === 0xf);
  const pages: string[] = [];
  for (const slide of slides) {
    const body = tidy(textOf(records(slide.data)));
    if (body) pages.push(body);
  }
  if (pages.length) return pages;
  // Older writers keep the outline in SlideListWithText instead; fall back to every run we can find.
  const all = tidy(textOf(top));
  return all ? [all] : [];
}

/** One text "page" per slide from a legacy .ppt/.pps/.pot file. */
export async function extractPptSlides(file: File): Promise<string[]> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isCfb(bytes)) throw new Error("not-a-ppt");
  const doc = cfbStream(bytes, "PowerPoint Document");
  if (!doc) throw new Error("not-a-ppt");
  return slidePages(doc);
}
