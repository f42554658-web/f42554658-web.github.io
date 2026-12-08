/**
 * Working out what a message refers to, before anything answers it.
 *
 * "الامتحان اللي عملته", "الملف اللي فوق", "زي ما قلت قبل كده" all point at something earlier.
 * This resolves that pointer from the saved conversation itself, so the answer can be built on the
 * right earlier turn, file or artifact instead of hoping the model guesses. Pure functions, no imports.
 */

export type Turn = { role: "user" | "assistant"; text: string };
export type Logged = { intent: string; docTitle: string; ok: boolean; count?: number | undefined; error?: string | undefined };

export type Resolution =
  | { kind: "artifact"; intent: string; docTitle: string; ok: boolean; count?: number | undefined }
  | { kind: "file"; docTitle: string }
  | { kind: "turn"; text: string }
  | { kind: "record" }
  | { kind: "ambiguous"; options: string[] }
  | { kind: "none" };

const ARTIFACTS: { intent: string; re: RegExp }[] = [
  { intent: "exam", re: /امتحان|امتحانات|اختبار|كويز|quiz|exam/i },
  { intent: "cards", re: /فلاش|كارت|كروت|بطاق|flash|card/i },
  { intent: "summary", re: /ملخص|تلخيص|لخص|summary/i },
];

const OWN_WORK = /عملت|عملتها|عملته|جهزت|جهزتها|طلعته|طلعت|سويت|سويتها|بتاعك|من شغلك|you made|you did/i;
const WANTS_CHANGE = /زيد|زود|كمّل|كمل|عدّل|عدل|صعّب|سهّل|امسح|احذف|راجع|اختبرني|more|again|harder|easier/i;
const FILE_DEIXIS = /الملف اللي فوق|الملف اللي فات|الملف ده|الملف دا|نفس الملف|الملف السابق|that file|the file above/i;
const TURN_DEIXIS = /زي ما قلت|زى ما قلت|قبل كده|قبل كدا|اللي فوق|اللي فات|نفس السؤال|نفس الكلام|نفس الفكرة|أعمق|اعمق|أبسط|ابسط|you said|same question|more depth/i;
const ASKS_ABOUT_WORK = /ليه|إزاي|ازاي|فين|هل|ماعملتش|معملتش|مش عملت|عملت ايه|عملت إيه|قولي عملت|why|did you|didn't/i;

/** A question about what it did ("ليه ماعملتش الامتحان") is not a request to do it now. */
export function isQuestionAboutWork(text: string): boolean {
  return ASKS_ABOUT_WORK.test(text) && !WANTS_CHANGE.test(text);
}

export function resolveMessage(text: string, turns: Turn[], log: Logged[]): Resolution {
  const t = text || "";

  // 1. A named artifact it made earlier: "الامتحان اللي عملته", "زيد الكروت".
  for (const a of ARTIFACTS) {
    if (!a.re.test(t)) continue;
    const hits = log.filter((l) => l.intent === a.intent);
    // He named something that was never made: answer honestly from the record, never pretend.
    // A plain new order ("لخص الملف اللي فوق") is not a reference to past work, so it falls through.
    if (!hits.length) {
      if (OWN_WORK.test(t) || ASKS_ABOUT_WORK.test(t)) return { kind: "record" };
      continue;
    }
    const refers = OWN_WORK.test(t) || WANTS_CHANGE.test(t) || ASKS_ABOUT_WORK.test(t);
    if (!refers) break;
    const docs = [...new Set(hits.map((h) => h.docTitle))];
    if (docs.length > 1) return { kind: "ambiguous", options: docs };
    const last = hits[hits.length - 1]!;
    return { kind: "artifact", intent: a.intent, docTitle: last.docTitle, ok: last.ok, count: last.count };
  }

  // 2. "الملف اللي فوق" / "نفس الملف": the file last worked on.
  if (FILE_DEIXIS.test(t)) {
    const docs = [...new Set(log.map((l) => l.docTitle))];
    if (docs.length > 1) return { kind: "ambiguous", options: docs };
    if (docs.length === 1) return { kind: "file", docTitle: docs[0]! };
    const said = [...turns].reverse().find((x) => x.role === "user");
    if (said) return { kind: "turn", text: said.text };
    return { kind: "none" };
  }

  // 3. "زي ما قلت قبل كده" / "نفس السؤال بس أعمق": the previous answer is the subject.
  if (TURN_DEIXIS.test(t)) {
    const prev = [...turns].reverse().find((x) => x.role === "assistant");
    if (prev) return { kind: "turn", text: prev.text };
    return { kind: "none" };
  }

  // 4. A question about what it did, naming no artifact: answer from the record.
  if (ASKS_ABOUT_WORK.test(t) && log.length) return { kind: "record" };

  return { kind: "none" };
}

/** One line the model reads before it answers. It never reaches the screen. */
export function resolvedLine(r: Resolution): string {
  switch (r.kind) {
    case "artifact":
      return `He is referring to the ${r.intent} you ${r.ok ? "already made" : "tried and failed to make"} for "${r.docTitle}"${r.count ? ` (${r.count} items)` : ""}.`;
    case "file":
      return `"That file" is "${r.docTitle}".`;
    case "turn":
      return `His message refers to your previous answer: "${r.text.slice(0, 400)}"`;
    case "record":
      return `He is asking about what you have actually done in this conversation. Answer only from the record below, and never claim work that is not there.`;
    case "ambiguous":
      return `He could mean either ${r.options.map((o) => `"${o}"`).join(" or ")}.`;
    default:
      return "";
  }
}

/** The one short question to ask when the reference is genuinely open between two earlier items. */
export function clarifyQuestion(r: Resolution): string | null {
  if (r.kind !== "ambiguous") return null;
  return `قصدك ${r.options.map((o) => `«${o}»`).join(" ولا ")}؟`;
}
