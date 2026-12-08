// Liturgical seasons with exact start/end for the live countdown.
import { copticEaster } from "./occasions";

export type Scene = "thorns" | "tomb" | "nayrouz" | "fast" | "feast";

export interface Season {
  id: string;
  nameAr: string;
  emoji: string;
  scene: Scene;
  start: Date; // inclusive, 00:00
  end: Date; // exclusive, 00:00 of the day after
  days: number;
}

const DAY = 86400000;
const d0 = (y: number, m: number, d: number) => new Date(y, m - 1, d);
const add = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

function seasonsOfYear(y: number): Season[] {
  const easter = copticEaster(y);
  const mk = (id: string, nameAr: string, emoji: string, scene: Scene, start: Date, end: Date): Season => ({
    id, nameAr, emoji, scene, start, end, days: Math.round((end.getTime() - start.getTime()) / DAY),
  });
  const pentecost = add(easter, 49);
  return [
    mk("jonah", "صوم يونان", "🐋", "fast", add(easter, -69), add(easter, -66)),
    mk("lent", "الصوم الكبير", "✝️", "fast", add(easter, -55), add(easter, -7)),
    mk("passion", "أسبوع الآلام", "👑", "thorns", add(easter, -7), easter),
    mk("khamaseen", "الخماسين المقدسة", "🌅", "tomb", easter, add(easter, 50)),
    mk("apostles", "صوم الرسل", "⛵", "fast", add(pentecost, 1), d0(y, 7, 12)),
    mk("mary", "صوم العذراء", "🌹", "fast", d0(y, 8, 7), d0(y, 8, 22)),
    mk("nayrouz", "عيد النيروز", "🌾", "nayrouz", d0(y, 9, 11), d0(y, 9, 28)),
    mk("nativity", "صوم الميلاد", "⭐", "fast", d0(y, 11, 25), d0(y + 1, 1, 7)),
  ].filter((s) => s.end > s.start);
}

export interface SeasonState {
  season: Season;
  active: boolean;
  /** Target instant for the countdown (end if active, start otherwise). */
  target: Date;
  dayIndex?: number;
}

export function currentSeason(now = new Date()): SeasonState {
  const y = now.getFullYear();
  const all = [...seasonsOfYear(y - 1), ...seasonsOfYear(y), ...seasonsOfYear(y + 1)];
  const active = all.find((s) => now >= s.start && now < s.end);
  if (active) {
    return {
      season: active, active: true, target: active.end,
      dayIndex: Math.floor((now.getTime() - active.start.getTime()) / DAY) + 1,
    };
  }
  const next = all.filter((s) => s.start > now).sort((a, b) => +a.start - +b.start)[0];
  return { season: next, active: false, target: next.start };
}

export function splitDuration(ms: number) {
  const t = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(t / 86400), h: Math.floor((t % 86400) / 3600), m: Math.floor((t % 3600) / 60), s: t % 60 };
}
