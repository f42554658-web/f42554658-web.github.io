import type { Card } from "./store";

const DAY = 86400000;

/** SM-2 variant. grade: 0=again, 3=hard, 4=good, 5=easy */
export function review(c: Card, grade: 0 | 3 | 4 | 5): Card {
  const now = Date.now();
  if (grade === 0) {
    return { ...c, reps: 0, interval: 0, lapses: c.lapses + 1, ease: Math.max(1.3, c.ease - 0.2), due: now + 60000 };
  }
  const ease = Math.max(1.3, c.ease + (0.1 - (5 - grade) * (0.08 + (5 - grade) * 0.02)));
  const reps = c.reps + 1;
  let interval = reps === 1 ? 1 : reps === 2 ? 6 : Math.round(c.interval * ease);
  if (grade === 3) interval = Math.max(1, Math.round(interval * 0.6));
  if (grade === 5) interval = Math.round(interval * 1.3);
  return { ...c, ease, reps, interval, due: now + interval * DAY };
}

export function newCard(p: Pick<Card, "id" | "docId" | "front" | "back"> & { page?: number | undefined }): Card {
  return { ...p, ease: 2.5, interval: 0, reps: 0, due: Date.now(), lapses: 0 };
}

export function exportAnki(cards: Card[], name = "studley-flashcards") {
  const esc = (s: string) => s.replace(/\t/g, " ").replace(/\n/g, "<br>");
  const body = "#separator:tab\n#html:true\n" + cards.map((c) => `${esc(c.front)}\t${esc(c.back)}`).join("\n");
  const blob = new Blob([body], { type: "text/tab-separated-values;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${name}.txt`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** 0 unfamiliar, 1 learning, 2 familiar, 3 mastered — driven by consecutive correct answers. */
export function cardLevel(c: Card): 0 | 1 | 2 | 3 {
  if (c.reps <= 0) return 0;
  if (c.reps === 1) return 1;
  if (c.reps === 2) return 2;
  return 3;
}
