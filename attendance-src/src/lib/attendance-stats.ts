// Shared attendance analytics for students & servants.
import type { Session, Scan, Student, Servant } from "./db";

export interface PersonStats {
  monthPresent: number;
  monthAbsent: number;
  consecutivePresent: number; // most recent consecutive presence count
  consecutiveAbsent: number; // most recent consecutive absence count
  totalEligible: number;
}

/**
 * Build a session-id -> Set<personId> map from scans for fast lookups.
 */
export function scansBySessionMap(scans: Scan[]): Map<string, Set<string>> {
  const m = new Map<string, Set<string>>();
  for (const sc of scans) {
    let set = m.get(sc.sessionId);
    if (!set) {
      set = new Set();
      m.set(sc.sessionId, set);
    }
    set.add(sc.studentId);
  }
  return m;
}

/**
 * Filter to non-exceptional, ENDED sessions of the given kind, sorted oldest-first.
 */
export function fridaySessions(
  sessions: Session[],
  kind: "students" | "servants" = "students",
): Session[] {
  return sessions
    .filter(
      (s) =>
        !s.exceptional &&
        s.endedAt !== null &&
        (s.kind ?? "students") === kind,
    )
    .sort((a, b) => a.startedAt - b.startedAt);
}

export function computePersonStats(
  personId: string,
  personStage: string | undefined,
  monthKey: string | undefined,
  allFridays: Session[],
  scansBySession: Map<string, Set<string>>,
  /** When set (a "visited" timestamp), the consecutive-absence counter starts
   *  again from zero: sessions that happened before it are not counted. */
  absenceResetAt?: number,
): PersonStats {
  // sessions this person was eligible for (stage filter)
  const eligible = allFridays.filter(
    (s) => !s.stage || !personStage || s.stage === personStage,
  );
  let monthPresent = 0;
  let monthAbsent = 0;
  const flags: boolean[] = [];
  for (const s of eligible) {
    const present = scansBySession.get(s.id)?.has(personId) ?? false;
    flags.push(present);
    if (monthKey && s.monthKey === monthKey) {
      if (present) monthPresent++;
      else monthAbsent++;
    }
  }
  let consecutivePresent = 0;
  for (let i = flags.length - 1; i >= 0; i--) {
    if (flags[i]) consecutivePresent++;
    else break;
  }
  let consecutiveAbsent = 0;
  for (let i = flags.length - 1; i >= 0; i--) {
    if (flags[i]) break;
    if (absenceResetAt && eligible[i] && eligible[i].startedAt <= absenceResetAt) break;
    consecutiveAbsent++;
  }
  return {
    monthPresent,
    monthAbsent,
    consecutivePresent,
    consecutiveAbsent,
    totalEligible: eligible.length,
  };
}

/**
 * The missed-followup list: people absent ≥2 CONSECUTIVE Fridays,
 * not dismissed since their last absence.
 */
export function buildMissedList<T extends Student | Servant>(
  people: T[],
  allFridays: Session[],
  scansBySession: Map<string, Set<string>>,
  monthKey?: string,
): Array<{ person: T; stats: PersonStats; lastAbsentAt: number }> {
  const out: Array<{ person: T; stats: PersonStats; lastAbsentAt: number }> = [];
  for (const p of people) {
    const stats = computePersonStats(
      p.id,
      "stage" in p ? p.stage : undefined,
      monthKey,
      allFridays,
      scansBySession,
      p.dismissedFromMissedAt,
    );
    if (stats.consecutiveAbsent < 2) continue;
    // last absence time = startedAt of most recent eligible friday
    const eligible = allFridays.filter(
      (s) => !s.stage || !p.stage || s.stage === p.stage,
    );
    const lastAbsentAt = eligible[eligible.length - 1]?.startedAt ?? Date.now();
    // Honor dismissal: hide if dismissed AFTER this absence pattern.
    if (
      p.dismissedFromMissedAt &&
      p.dismissedFromMissedAt >= lastAbsentAt
    ) continue;
    out.push({ person: p, stats, lastAbsentAt });
  }
  return out.sort((a, b) => b.stats.consecutiveAbsent - a.stats.consecutiveAbsent);
}

/**
 * Regulars: people whose CURRENT consecutive presence streak >= n (default 4).
 * Supports an "honored" reset timestamp: anyone who had already completed a
 * full cycle (n consecutive) ending before `honoredAt` starts counting again
 * from the first Friday AFTER it, while people with an unfinished streak
 * (< n at the reset) keep counting straight across it.
 */
export interface RegularEntry<T> {
  person: T;
  streak: number;
  /** The streak's counted sessions, oldest-first. */
  counted: Array<{ monthKey: string; startedAt: number }>;
}

export function buildRegularsList<T extends Student | Servant>(
  people: T[],
  allFridays: Session[],
  scansBySession: Map<string, Set<string>>,
  n = 4,
  honoredAt?: number,
): Array<RegularEntry<T>> {
  const out: Array<RegularEntry<T>> = [];
  for (const p of people) {
    const eligible = allFridays.filter(
      (s) => !s.stage || !p.stage || s.stage === p.stage,
    );
    if (!eligible.length) continue;
    const flags = eligible.map(
      (s) => scansBySession.get(s.id)?.has(p.id) ?? false,
    );
    // last session that belongs to the previous (honored) cycle
    let boundaryIdx = -1;
    if (honoredAt) {
      for (let i = eligible.length - 1; i >= 0; i--) {
        if (eligible[i].startedAt < honoredAt) { boundaryIdx = i; break; }
      }
    }
    let streakAll = 0;
    for (let i = flags.length - 1; i >= 0; i--) {
      if (!flags[i]) break;
      streakAll++;
    }
    let streak = streakAll;
    if (boundaryIdx >= 0) {
      let oldStreak = 0;
      for (let i = boundaryIdx; i >= 0; i--) {
        if (!flags[i]) break;
        oldStreak++;
      }
      if (oldStreak >= n) {
        // honored: only Fridays after the reset count for the new cycle
        streak = 0;
        for (let i = flags.length - 1; i > boundaryIdx; i--) {
          if (!flags[i]) break;
          streak++;
        }
      }
    }
    if (streak < n) continue;
    const counted = eligible
      .slice(-streak)
      .map((s) => ({ monthKey: s.monthKey ?? "", startedAt: s.startedAt }));
    out.push({ person: p, streak, counted });
  }
  return out.sort((a, b) => b.streak - a.streak);
}

/**
 * Weekly attendance percentage series (last N Fridays).
 */
export function weeklyAttendanceSeries(
  people: Array<{ id: string; stage?: string }>,
  allFridays: Session[],
  scansBySession: Map<string, Set<string>>,
  lastN = 8,
): Array<{ label: string; present: number; absent: number; pct: number }> {
  const fridays = allFridays.slice(-lastN);
  return fridays.map((f, i) => {
    const eligible = people.filter((p) => !f.stage || !p.stage || p.stage === f.stage);
    const set = scansBySession.get(f.id) ?? new Set<string>();
    const present = eligible.filter((p) => set.has(p.id)).length;
    const absent = eligible.length - present;
    const pct = eligible.length ? Math.round((present / eligible.length) * 100) : 0;
    const d = new Date(f.startedAt);
    const label = `${d.getDate()}/${d.getMonth() + 1}`;
    void i;
    return { label, present, absent, pct };
  });
}

export function stageAttendanceBreakdown(
  people: Array<{ id: string; stage?: string }>,
  allFridays: Session[],
  scansBySession: Map<string, Set<string>>,
  monthKey?: string,
): Array<{ stage: string; present: number; absent: number; pct: number }> {
  const stages = Array.from(new Set(people.map((p) => p.stage || "—")));
  const monthFridays = monthKey
    ? allFridays.filter((s) => s.monthKey === monthKey)
    : allFridays;
  return stages.map((stage) => {
    const inStage = people.filter((p) => (p.stage || "—") === stage);
    let present = 0;
    let absent = 0;
    for (const f of monthFridays) {
      if (f.stage && f.stage !== stage) continue;
      const set = scansBySession.get(f.id) ?? new Set<string>();
      for (const p of inStage) {
        if (set.has(p.id)) present++;
        else absent++;
      }
    }
    const total = present + absent;
    return { stage, present, absent, pct: total ? Math.round((present / total) * 100) : 0 };
  });
}
