/**
 * The real calendar date, in Cairo. The student lives there, but a phone can be set to another
 * zone or simply be wrong, so the date the plan and the tutor work from is computed here and
 * handed to the model instead of being guessed.
 */
export const CAIRO_TZ = "Africa/Cairo";

/** Today in Cairo as YYYY-MM-DD. */
export function todayYmd(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: CAIRO_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

const DAY = 86_400_000;

function utcMidnight(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

/** Whole days from one date to another; negative when the second date is in the past. */
export function daysBetween(fromYmd: string, toYmd: string): number {
  return Math.round((utcMidnight(toYmd) - utcMidnight(fromYmd)) / DAY);
}

/** «الأربعاء 9 ديسمبر 2026» — the way a date is written on the page. */
export function arDate(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const at = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12));
  return new Intl.DateTimeFormat("ar-EG", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(at);
}

/** Every date from today up to the day before the exam, today included. */
export function planDates(today: string, examYmd: string, max = 120): string[] {
  const out: string[] = [];
  const end = utcMidnight(examYmd);
  for (let t = utcMidnight(today); t < end && out.length < max; t += DAY) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  if (!out.length) out.push(today);
  return out;
}
