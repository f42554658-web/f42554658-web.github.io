/**
 * Reading a section or lecture marker out of a file's name (or its first page).
 *
 * "Biology Sec 3.pdf", "Epidemiology L3.pdf", "محاضرة 4 - الأيض.pptx", "lec_07.docx",
 * "2026-03-11 lecture" all carry a marker that separates one sitting of a subject from another.
 *
 * He writes the short forms himself: L is a lecture and S is a section ("Epidemiology L3",
 * "Anatomy S2", "Bio L 4"). A single letter only counts as a marker when it stands on its own
 * and is followed by a number — "Slides 3", "HS 2" and "AS3" are not markers. Filing every one of them under
 * "أحياء" alone merges Sec 3 with Sec 4, and the cards, questions and mistakes of the two mix.
 *
 * Pure functions, no imports: the library, the assistant, the tutor and the migration all use them.
 */

export type SectionKind = "sec" | "lec" | "week" | "day" | "date";
export type Section = { kind: SectionKind; n?: number; label: string };

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
/** Arabic-Indic digits are what he actually types on an Arabic keyboard. */
const latin = (s: string) => s.replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)));

const hasArabic = (s: string) => /[\u0600-\u06FF]/.test(s);

type Marker = { kind: SectionKind; re: RegExp; ar: string; en: string };

const MARKERS: Marker[] = [
  {
    kind: "sec",
    re: /(?:^|[^a-z0-9\u0600-\u06FF])(?:ال)?(section|sect|sec|s|سكشنات|سكشن|سيكشن|قسم)\s*[#:.\-_]?\s*(\d{1,2})(?!\d)/i,
    ar: "سكشن",
    en: "Sec",
  },
  {
    kind: "lec",
    re: /(?:^|[^a-z0-9\u0600-\u06FF])(?:ال)?(lecture|lect|lec|l|محاضرات|محاضرة|محاضره|لاكشر|ليكشر)\s*[#:.\-_]?\s*(\d{1,2})(?!\d)/i,
    ar: "محاضرة",
    en: "Lec",
  },
  {
    kind: "week",
    re: /(?:^|[^a-z\u0600-\u06FF])(?:ال)?(week|wk|أسبوع|اسبوع)\s*[#:.\-_]?\s*(\d{1,2})(?!\d)/i,
    ar: "أسبوع",
    en: "Week",
  },
  {
    kind: "day",
    re: /(?:^|[^a-z\u0600-\u06FF])(?:ال)?(day|يوم)\s*[#:.\-_]?\s*(\d{1,2})(?!\d)/i,
    ar: "يوم",
    en: "Day",
  },
];

const DATE_RE = /(?:^|[^\d])((?:20\d{2})[-/.](\d{1,2})[-/.](\d{1,2}))(?!\d)/;

/** Read the first marker in a piece of text, or nothing at all — never a guess. */
function readMarker(raw: string): Section | undefined {
  const text = latin(raw || "");
  if (!text.trim()) return undefined;

  let best: { at: number; sec: Section } | undefined;
  for (const m of MARKERS) {
    const hit = m.re.exec(text);
    if (!hit) continue;
    const n = Number(hit[2]);
    if (!Number.isFinite(n) || n <= 0 || n > 60) continue;
    const arabic = hasArabic(hit[1] ?? "");
    const label = `${arabic ? m.ar : m.en} ${n}`;
    const at = hit.index;
    if (!best || at < best.at) best = { at, sec: { kind: m.kind, n, label } };
  }
  if (best) return best.sec;

  const d = DATE_RE.exec(text);
  if (d?.[1]) return { kind: "date", label: d[1].replace(/[/.]/g, "-") };
  return undefined;
}

/**
 * The section or lecture a file belongs to.
 * The name wins (it is what he named it); the first page is the fallback, and only when the name
 * carries nothing. No marker anywhere means undefined — an empty field, not a made-up label.
 */
export function detectSection(name: string, sample = ""): Section | undefined {
  return readMarker(name) ?? readMarker((sample || "").slice(0, 1500));
}

/** "أحياء · سكشن 3" — the label the library and every picker show. */
export function docLabel(doc: { subject?: string | undefined; section?: Section | undefined; title: string }): string {
  const bits = [doc.subject?.trim(), doc.section?.label].filter((x): x is string => Boolean(x && x.trim()));
  return bits.length ? `${bits.join(" · ")} — ${doc.title}` : doc.title;
}

/** What he named in a message ("امتحان من سكشن 3"), so the right sitting can be picked. */
export function sectionInText(text: string): Section | undefined {
  return readMarker(text || "");
}

/**
 * The files a message points at by marker. Empty when the message names none, or when nothing
 * matches — the caller decides what to do with that; this never widens the choice by itself.
 */
export function docsForSection<T extends { section?: Section | undefined }>(text: string, docs: T[]): T[] {
  const want = sectionInText(text);
  if (!want) return [];
  return docs.filter((d) => d.section && d.section.kind === want.kind && d.section.n === want.n);
}

export type DocGroup<T> = { key: string; subject: string; kind: SectionKind | "none"; label: string; items: T[] };

/**
 * Files grouped the way he thinks about them: every subject split into its sections, its lectures,
 * and the files that carry no marker. Order is stable — subject, then sections, lectures, unmarked —
 * so the same file never jumps between groups between renders.
 */
export function groupDocs<T extends { subject?: string | undefined; section?: Section | undefined }>(
  docs: T[],
  tr: (ar: string, en: string) => string,
): DocGroup<T>[] {
  const bySubject = new Map<string, T[]>();
  for (const d of docs) {
    const k = (d.subject ?? "").trim();
    bySubject.set(k, [...(bySubject.get(k) ?? []), d]);
  }
  const kindOf = (d: T): SectionKind | "none" => (d.section?.kind === "sec" ? "sec" : d.section?.kind === "lec" ? "lec" : "none");
  const order: (SectionKind | "none")[] = ["sec", "lec", "none"];
  const name = (k: SectionKind | "none") =>
    k === "sec" ? tr("سكشنات", "Sections") : k === "lec" ? tr("محاضرات", "Lectures") : tr("غير محدد", "Not marked");
  return [...bySubject.entries()]
    .sort((a, b) => (a[0] || "\uffff").localeCompare(b[0] || "\uffff"))
    .flatMap(([subject, list]) =>
      order
        .map((kind) => ({
          key: `${subject || "none"}::${kind}`,
          subject: subject || tr("بدون مادة", "No subject"),
          kind,
          label: name(kind),
          items: list.filter((d) => kindOf(d) === kind),
        }))
        .filter((g) => g.items.length),
    );
}
