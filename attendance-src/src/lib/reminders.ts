// Reminders engine: absentees + birthdays.
// Works fully offline: everything is computed from the local database, and
// notifications are raised locally by the browser (no server / push needed).
import type { Scan, Session, Student } from "./db";
import { buildMissedList, fridaySessions, scansBySessionMap } from "./attendance-stats";
import { monthKey } from "./sessions-helpers";

export type ReminderKind = "absent" | "birthday";

export interface ReminderItem {
  kind: ReminderKind;
  id: string;
  name: string;
  stage?: string;
  phone?: string;
  servant?: string;
  /** Human readable detail line (Arabic). */
  detail: string;
  /** Sorting weight — bigger is more urgent. */
  weight: number;
}

export interface RemindersResult {
  absent: ReminderItem[];
  birthdays: ReminderItem[];
  total: number;
}

/** Convert a local phone number to a wa.me target (Egypt default). */
export function waNumber(phone?: string): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^\d]/g, "");
  if (!digits) return null;
  if (digits.startsWith("00")) return digits.slice(2);
  if (digits.startsWith("20")) return digits;
  if (digits.startsWith("0")) return "20" + digits.slice(1);
  if (digits.length === 10) return "20" + digits;
  return digits;
}

export function waLink(phone: string | undefined, message: string): string | null {
  const n = waNumber(phone);
  if (!n) return null;
  return `https://wa.me/${n}?text=${encodeURIComponent(message)}`;
}

function birthdayParts(birthDate?: string): { m: number; d: number } | null {
  if (!birthDate) return null;
  const p = birthDate.split("-");
  const m = parseInt(p[1] ?? "", 10);
  const d = parseInt(p[2] ?? "", 10);
  if (!m || !d) return null;
  return { m, d };
}

/** Days from `today` until the next occurrence of this birthday (0 = today). */
export function daysUntilBirthday(birthDate: string | undefined, today = new Date()): number | null {
  const p = birthdayParts(birthDate);
  if (!p) return null;
  const y = today.getFullYear();
  let next = new Date(y, p.m - 1, p.d);
  const midnight = new Date(y, today.getMonth(), today.getDate());
  if (next.getTime() < midnight.getTime()) next = new Date(y + 1, p.m - 1, p.d);
  return Math.round((next.getTime() - midnight.getTime()) / 86400000);
}

export interface RemindersOptions {
  /** Minimum consecutive absences before a reminder is raised. */
  minAbsences?: number;
  /** Birthday look-ahead window in days. */
  birthdayWindow?: number;
  today?: Date;
}

export function buildReminders(
  students: Student[],
  sessions: Session[],
  scans: Scan[],
  opts: RemindersOptions = {},
): RemindersResult {
  const { minAbsences = 2, birthdayWindow = 7, today = new Date() } = opts;
  const sbs = scansBySessionMap(scans);
  const fridays = fridaySessions(sessions, "students");

  const absent: ReminderItem[] = buildMissedList(students, fridays, sbs, monthKey(today))
    .filter((m) => m.stats.consecutiveAbsent >= minAbsences)
    .map((m) => ({
      kind: "absent" as const,
      id: m.person.id,
      name: m.person.name,
      stage: m.person.stage,
      phone: m.person.phone,
      servant: m.person.servant,
      detail: `غائب ${m.stats.consecutiveAbsent} مرات متتالية`,
      weight: m.stats.consecutiveAbsent,
    }));

  const birthdays: ReminderItem[] = [];
  for (const s of students) {
    const d = daysUntilBirthday(s.birthDate, today);
    if (d === null || d > birthdayWindow) continue;
    birthdays.push({
      kind: "birthday",
      id: s.id,
      name: s.name,
      stage: s.stage,
      phone: s.phone,
      servant: s.servant,
      detail: d === 0 ? "عيد ميلاده اليوم 🎂" : `عيد ميلاده بعد ${d} يوم`,
      weight: birthdayWindow - d,
    });
  }
  birthdays.sort((a, b) => b.weight - a.weight);
  absent.sort((a, b) => b.weight - a.weight);

  return { absent, birthdays, total: absent.length + birthdays.length };
}

export function absenceMessage(item: ReminderItem): string {
  return `سلام ونعمة 🙏\nافتقدنا ${item.name} في الاجتماع (${item.detail}).\nمنتظرينه معنا الأسبوع القادم.`;
}
export function birthdayMessage(item: ReminderItem): string {
  return `كل سنة طيبة ${item.name} 🎉🎂\nربنا يبارك حياتك وينمو سنينك بالنعمة.`;
}

// ---------------- Local notifications ----------------

export type NotifyPermission = "unsupported" | "default" | "granted" | "denied";

export function notifyPermission(): NotifyPermission {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission as NotifyPermission;
}

export async function requestNotifyPermission(): Promise<NotifyPermission> {
  if (notifyPermission() === "unsupported") return "unsupported";
  try {
    return (await Notification.requestPermission()) as NotifyPermission;
  } catch {
    return "denied";
  }
}

async function show(title: string, body: string, tag: string) {
  if (notifyPermission() !== "granted") return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg?.showNotification) {
      await reg.showNotification(title, { body, tag, icon: `${import.meta.env.BASE_URL}favicon.ico`, badge: `${import.meta.env.BASE_URL}favicon.ico` });
      return;
    }
  } catch {
    /* fall through to the plain Notification API */
  }
  try {
    new Notification(title, { body, tag, icon: `${import.meta.env.BASE_URL}favicon.ico` });
  } catch {
    /* ignore */
  }
}

const SENT_KEY = "reminders_notified_v1";

function todayKey(today = new Date()) {
  return `${today.getFullYear()}-${today.getMonth() + 1}-${today.getDate()}`;
}

/** True when today's notification batch was already sent for this portal. */
export function alreadyNotifiedToday(portalId: string | null, today = new Date()): boolean {
  if (typeof localStorage === "undefined") return true;
  return localStorage.getItem(SENT_KEY) === `${portalId ?? "-"}|${todayKey(today)}`;
}

function markNotified(portalId: string | null, today = new Date()) {
  try {
    localStorage.setItem(SENT_KEY, `${portalId ?? "-"}|${todayKey(today)}`);
  } catch {
    /* ignore */
  }
}

/**
 * Raise at most one notification batch per portal per day.
 * Returns true when something was shown.
 */
export async function maybeNotifyReminders(
  portalId: string | null,
  result: RemindersResult,
  today = new Date(),
): Promise<boolean> {
  if (notifyPermission() !== "granted") return false;
  if (result.total === 0) return false;
  if (alreadyNotifiedToday(portalId, today)) return false;

  const birthdaysToday = result.birthdays.filter((b) => b.detail.includes("اليوم"));
  if (result.absent.length) {
    const names = result.absent.slice(0, 3).map((a) => a.name).join(" · ");
    await show(
      `${result.absent.length} مخدوم يحتاجون افتقاد`,
      names + (result.absent.length > 3 ? " …" : ""),
      "reminders-absent",
    );
  }
  if (birthdaysToday.length) {
    await show(
      `أعياد ميلاد اليوم 🎂`,
      birthdaysToday.map((b) => b.name).join(" · "),
      "reminders-birthday",
    );
  }
  markNotified(portalId, today);
  return true;
}
