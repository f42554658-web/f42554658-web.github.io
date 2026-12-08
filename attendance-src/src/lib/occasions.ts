// Coptic occasions engine: major/minor feasts, fasts and commemorations.
// Returns the occasion of a given day plus the visual "motif" the UI uses to
// theme itself (background scene + icon).

import { gregorianToCoptic } from "./coptic";

export type Motif =
  | "aurora"      // default
  | "ocean"       // Jonah's fast — whale swimming behind the cards
  | "star"        // Nativity / Annunciation
  | "water"       // Epiphany / Cana
  | "palm"        // Palm Sunday
  | "light"       // Resurrection / Transfiguration / Ascension
  | "dove"        // Pentecost
  | "cross"       // Cross feasts
  | "marian"      // Kiahk / St Mary fast
  | "harvest";    // Nayrouz

export interface Occasion {
  id: string;
  nameAr: string;
  kindAr: string;      // عيد سيدي كبير / صوم / تذكار ...
  motif: Motif;
  emoji: string;
}

const DAY = 86400000;
const iso = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

/** Coptic (Julian-reckoned) Easter for a Gregorian year. */
export function copticEaster(year: number): Date {
  const a = year % 4;
  const b = year % 7;
  const c = year % 19;
  const d = (19 * c + 15) % 30;
  const e = (2 * a + 4 * b - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31); // Julian month
  const day = ((d + e + 114) % 31) + 1;
  // Julian -> Gregorian (13 days for 1900–2099)
  return new Date(year, month - 1, day + 13);
}

const shift = (d: Date, days: number) => new Date(d.getTime() + days * DAY);

/** Fixed Coptic-date feasts: [month, day] -> occasion */
const FIXED: Array<[number, number, Occasion]> = [
  [5, 2, { id: "annunciation", nameAr: "عيد البشارة", kindAr: "عيد سيدي كبير", motif: "star", emoji: "📜" }],
  [4, 29, { id: "nativity", nameAr: "عيد الميلاد المجيد", kindAr: "عيد سيدي كبير", motif: "star", emoji: "✨" }],
  [5, 11, { id: "epiphany", nameAr: "عيد الغطاس المجيد", kindAr: "عيد سيدي كبير", motif: "water", emoji: "💧" }],
  [5, 6, { id: "circumcision", nameAr: "عيد الختان", kindAr: "عيد سيدي صغير", motif: "star", emoji: "🕯️" }],
  [6, 8, { id: "temple", nameAr: "دخول السيد المسيح الهيكل", kindAr: "عيد سيدي صغير", motif: "light", emoji: "🏛️" }],
  [9, 2, { id: "egypt", nameAr: "دخول السيد المسيح أرض مصر", kindAr: "عيد سيدي صغير", motif: "palm", emoji: "🌴" }],
  [5, 1, { id: "cana", nameAr: "عرس قانا الجليل", kindAr: "عيد سيدي صغير", motif: "water", emoji: "🍷" }],
  [12, 13, { id: "transfig", nameAr: "عيد التجلي المجيد", kindAr: "عيد سيدي صغير", motif: "light", emoji: "⛰️" }],
  [1, 17, { id: "cross-sep", nameAr: "معجزة ظهور الصليب المقدس", kindAr: "عيد سيدي صغير", motif: "cross", emoji: "✝️" }],
  [1, 1, { id: "nayrouz", nameAr: "رأس السنة القبطية — عيد النيروز", kindAr: "تذكار الشهداء", motif: "harvest", emoji: "🌿" }],
];

export function getOccasion(date: Date = new Date()): Occasion {
  const c = gregorianToCoptic(date);
  const easter = copticEaster(date.getFullYear());
  const key = iso(date);

  // Movable feasts
  const movable: Array<[Date, Occasion]> = [
    [shift(easter, -7), { id: "palm", nameAr: "أحد الشعانين", kindAr: "عيد سيدي كبير", motif: "palm", emoji: "🌿" }],
    [shift(easter, -3), { id: "covenant", nameAr: "خميس العهد", kindAr: "أسبوع الآلام", motif: "cross", emoji: "🍞" }],
    [easter, { id: "resurrection", nameAr: "عيد القيامة المجيد", kindAr: "عيد سيدي كبير", motif: "light", emoji: "🌅" }],
    [shift(easter, 39), { id: "ascension", nameAr: "عيد الصعود المجيد", kindAr: "عيد سيدي كبير", motif: "light", emoji: "☁️" }],
    [shift(easter, 49), { id: "pentecost", nameAr: "عيد العنصرة", kindAr: "عيد سيدي كبير", motif: "dove", emoji: "🕊️" }],
  ];
  for (const [d, occ] of movable) if (iso(d) === key) return occ;

  for (const [m, d, occ] of FIXED) if (c.month === m && c.day === d) return occ;

  // Fasts (ranges)
  const jonahStart = shift(easter, -76); // 3 days, two weeks before Great Lent
  if (date >= jonahStart && date < shift(jonahStart, 3))
    return { id: "jonah", nameAr: "صوم نينوى (صوم يونان)", kindAr: "صوم", motif: "ocean", emoji: "🐋" };

  if (date >= shift(easter, -55) && date < easter)
    return { id: "lent", nameAr: "الصوم الكبير", kindAr: "صوم", motif: "cross", emoji: "🕊️" };

  if (date > shift(easter, 49) && date <= new Date(date.getFullYear(), 6, 11))
    return { id: "apostles", nameAr: "صوم الرسل", kindAr: "صوم", motif: "light", emoji: "⛵" };

  if (c.month === 12 && c.day >= 1 && c.day <= 16)
    return { id: "marian-fast", nameAr: "صوم العذراء مريم", kindAr: "صوم", motif: "marian", emoji: "🌹" };

  if ((c.month === 3 && c.day >= 25) || (c.month === 4 && c.day <= 28))
    return { id: "nativity-fast", nameAr: "صوم الميلاد — شهر كيهك المريمي", kindAr: "صوم", motif: "marian", emoji: "🌟" };

  const wd = date.getDay();
  const inFifty = date > easter && date <= shift(easter, 49);
  if (!inFifty && (wd === 3 || wd === 5))
    return { id: "weekly-fast", nameAr: wd === 3 ? "صوم الأربعاء" : "صوم الجمعة", kindAr: "صوم أسبوعي", motif: "aurora", emoji: "🙏" };

  return { id: "ordinary", nameAr: "تذكار قديسي اليوم", kindAr: "السنكسار", motif: "aurora", emoji: "📖" };
}
