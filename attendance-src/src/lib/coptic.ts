// Precise Coptic (Alexandrian) calendar conversion.
// Algorithm from "Calendrical Calculations" — Dershowitz & Reingold.
// Coptic epoch: August 29, 284 AD (Julian) — JDN 1825030.

const COPTIC_EPOCH = 1825030;

function gregorianToJDN(y: number, m: number, d: number): number {
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  return (
    d +
    Math.floor((153 * mm + 2) / 5) +
    365 * yy +
    Math.floor(yy / 4) -
    Math.floor(yy / 100) +
    Math.floor(yy / 400) -
    32045
  );
}

function copticToJDN(year: number, month: number, day: number): number {
  return (
    COPTIC_EPOCH - 1 +
    365 * (year - 1) +
    Math.floor(year / 4) +
    30 * (month - 1) +
    day
  );
}

export interface CopticDate {
  year: number;
  month: number; // 1..13
  day: number;
}

export function gregorianToCoptic(date: Date): CopticDate {
  const jdn = gregorianToJDN(
    date.getFullYear(),
    date.getMonth() + 1,
    date.getDate(),
  );
  const year = Math.floor((4 * (jdn - COPTIC_EPOCH) + 1463) / 1461);
  const month = Math.floor((jdn - copticToJDN(year, 1, 1)) / 30) + 1;
  const day = jdn + 1 - copticToJDN(year, month, 1);
  return { year, month, day };
}

export const COPTIC_MONTHS_AR = [
  "توت",
  "بابة",
  "هاتور",
  "كيهك",
  "طوبة",
  "أمشير",
  "برمهات",
  "برمودة",
  "بشنس",
  "بؤونة",
  "أبيب",
  "مسرى",
  "النسيء",
];

export const COPTIC_MONTHS_EN = [
  "Thout",
  "Paopi",
  "Hathor",
  "Koiak",
  "Tobi",
  "Meshir",
  "Paremhat",
  "Parmouti",
  "Pashons",
  "Paoni",
  "Epip",
  "Mesori",
  "Pi Kogi Enavot",
];

export function formatCoptic(d: CopticDate, lang: "ar" | "en" = "ar"): string {
  const months = lang === "ar" ? COPTIC_MONTHS_AR : COPTIC_MONTHS_EN;
  const m = months[d.month - 1] ?? `M${d.month}`;
  if (lang === "ar") return `${d.day} ${m} ${d.year} ش`;
  return `${d.day} ${m} ${d.year} AM`;
}
