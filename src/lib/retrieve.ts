// Grounding helper: pick the passages of the user's own files that best answer a question,
// so the tutor answers from his material with real page numbers instead of the whole file
// or, worse, from outside knowledge.

export type SourceDoc = { id: string; title: string; pages: string[] };

export type Passage = { docTitle: string; page: number; text: string; score: number };

export type Retrieved = { text: string; picked: Passage[]; matched: boolean; truncated: boolean };

const STOP = new Set([
  "من", "في", "على", "علي", "عن", "الى", "إلى", "او", "أو", "ثم", "لكن", "هو", "هي", "هما",
  "ان", "أن", "إن", "ما", "ماذا", "لا", "اللي", "التي", "الذي", "مع", "بين", "كل", "بعض",
  "اي", "أي", "كيف", "ازاي", "إزاي", "ليه", "لماذا", "هل", "ده", "دي", "هذا", "هذه", "ذلك",
  "تلك", "كان", "كانت", "يكون", "عند", "عندي", "ولا", "بس", "قول", "قولي", "اشرح", "اشرحلي",
  "وضح", "وضحلي", "يعني", "ايه", "إيه", "فيه", "فيها", "عايز", "عاوز", "ممكن", "لو", "ثانية",
]);

/** Arabic-aware normalisation: diacritics, alef/ya/ta-marbuta variants and punctuation. */
export function normalize(text: string): string {
  return text
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ة/g, "ه")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function terms(text: string): string[] {
  return normalize(text)
    .split(" ")
    .filter((word) => word.length > 2 && !STOP.has(word));
}

const CHUNK = 1400;

/**
 * Splits every page into passages, scores them against the question, and returns the best ones
 * that fit the character budget, in document order, each tagged with its real page number.
 */
export function retrievePassages(docs: SourceDoc[], question: string, budget = 60000): Retrieved {
  const asked = [...new Set(terms(question))];
  const all: Passage[] = [];
  const countsByPassage: Map<string, number>[] = [];

  for (const doc of docs) {
    doc.pages.forEach((raw, index) => {
      const pageText = (raw ?? "").trim();
      if (!pageText) return;
      for (let offset = 0; offset < pageText.length; offset += CHUNK) {
        const slice = pageText.slice(offset, offset + CHUNK);
        const counts = new Map<string, number>();
        for (const word of terms(slice)) counts.set(word, (counts.get(word) ?? 0) + 1);
        countsByPassage.push(counts);
        all.push({ docTitle: doc.title, page: index + 1, text: slice, score: 0 });
      }
    });
  }

  // A word that appears everywhere (like the lecture title) says little; a rare one says a lot.
  const total = all.length;
  const weight = new Map<string, number>();
  for (const term of asked) {
    const seenIn = countsByPassage.filter((counts) => (counts.get(term) ?? 0) > 0).length;
    weight.set(term, seenIn ? Math.log(1 + total / seenIn) : 0);
  }

  all.forEach((passage, i) => {
    const counts = countsByPassage[i]!;
    let score = 0;
    let hits = 0;
    for (const term of asked) {
      // Presence, not repetition: a page that says the word once is as relevant as one that repeats it.
      if ((counts.get(term) ?? 0) > 0) {
        hits += 1;
        score += weight.get(term) ?? 0;
      }
    }
    // A passage that covers every word of the question is almost always the right one.
    if (asked.length > 1 && hits === asked.length) score += 2;
    passage.score = Math.round(score * 100) / 100;
  });

  if (!all.length) return { text: "", picked: [], matched: false, truncated: false };

  const matched = asked.length > 0 && all.some((p) => p.score > 0);
  // With no usable words in the question, walk the file from the start instead of guessing.
  const ordered = matched
    ? [...all].sort((a, b) => b.score - a.score || a.page - b.page)
    : all.filter((p) => p.page <= 3).concat(all.filter((p) => p.page > 3));

  const picked: Passage[] = [];
  let used = 0;
  let truncated = false;
  for (const passage of ordered) {
    if (used + passage.text.length > budget) {
      truncated = true;
      continue;
    }
    picked.push(passage);
    used += passage.text.length;
    if (used >= budget * 0.98) {
      truncated = true;
      break;
    }
  }

  picked.sort((a, b) => a.docTitle.localeCompare(b.docTitle) || a.page - b.page);

  const text = picked
    .map((p) => `[${p.docTitle} — ص ${p.page}]\n${p.text}`)
    .join("\n\n");

  return { text, picked, matched, truncated };
}
