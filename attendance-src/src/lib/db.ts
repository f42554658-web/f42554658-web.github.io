import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { monthKey, fridayOfMonth } from "./sessions-helpers";
import { getActivePortal, portalOfStage } from "./portals";

// Tag a record with the currently-active portal at save time. Records created
// before this field existed fall back to stage-based mapping in scopeFilter.
function tagPortal<T>(r: T): T {
  const x = r as any;
  if (x?.portalId) return r;
  const p = getActivePortal();
  if (p) return { ...x, portalId: p } as T;
  return r;
}

function scopeFilter<T extends { portalId?: string; stage?: string; level?: string }>(list: T[]): T[] {
  const active = getActivePortal();
  if (!active) return list;
  return list.filter((x) =>
    x.portalId ? x.portalId === active : portalOfStage(x.stage, x.level) === active,
  );
}


async function tomb(store: string, id: string, portalId?: string | null) {
  const m = await import("./sync");
  m.enqueueTombstone(store as any, id, portalId);
}

// ---- Types ----
export interface Student {
  id: string;
  name: string;
  stage: string;
  level?: string;
  phone?: string;
  address?: string;
  birthDate?: string;
  servant?: string;
  photo?: string;
  notes?: string;
  dismissedFromMissedAt?: number;
  portalId?: string;
  coupons?: number;
  couponLog?: CouponEntry[];
  createdAt: number;
  updatedAt?: number;
}

export interface CouponEntry { at: number; delta: number; reason: string }

/** Change a student's coupon balance (never below zero). Returns applied delta. */
export async function changeCoupons(id: string, delta: number, reason: string): Promise<number> {
  const db = await getDB();
  const s = await db.get("students", id);
  if (!s) return 0;
  const cur = s.coupons ?? 0;
  const next = Math.max(0, cur + delta);
  const applied = next - cur;
  if (applied === 0) return 0;
  const log = [{ at: now(), delta: applied, reason }, ...(s.couponLog ?? [])].slice(0, 100);
  await db.put("students", { ...s, coupons: next, couponLog: log, updatedAt: now() });
  window.dispatchEvent(new Event("local-data-changed"));
  return applied;
}

/** Silent coupon adjustment (correction): no log entry, never below zero. */
export async function adjustCouponsSilent(id: string, delta: number): Promise<number> {
  const db = await getDB();
  const s = await db.get("students", id);
  if (!s) return 0;
  const cur = s.coupons ?? 0;
  const next = Math.max(0, cur + delta);
  const applied = next - cur;
  if (applied === 0) return 0;
  await db.put("students", { ...s, coupons: next, updatedAt: now() });
  window.dispatchEvent(new Event("local-data-changed"));
  return applied;
}

export interface Servant {
  id: string;
  name: string;
  stage?: string;
  phone?: string;
  address?: string;
  birthDate?: string;
  role?: string;
  photo?: string;
  notes?: string;
  dismissedFromMissedAt?: number;
  portalId?: string;
  createdAt: number;
  updatedAt?: number;
}

export interface Session {
  id: string;
  name: string;
  stage: string;
  startedAt: number;
  endedAt: number | null;
  monthKey?: string;
  weekOfMonth?: number;
  exceptional?: boolean;
  kind?: "students" | "servants";
  portalId?: string;
  updatedAt?: number;
}

export interface Scan {
  id: string;
  sessionId: string;
  studentId: string;
  studentName: string;
  stage: string;
  scannedAt: number;
  kind?: "students" | "servants";
  manual?: boolean;
  portalId?: string;
  updatedAt?: number;
}

export interface Activity {
  id: string;
  name: string;
  date: number;
  endedAt: number | null;
  notes?: string;
  portalId?: string;
  updatedAt?: number;
}

export interface ActivityScan {
  id: string;
  activityId: string;
  personId: string;
  personName: string;
  stage: string;
  kind: "students" | "servants";
  scannedAt: number;
  portalId?: string;
  updatedAt?: number;
}

export interface VisitLog {
  id: string;
  personId: string;
  personKind: "students" | "servants";
  visitedAt: number;
  note?: string;
  portalId?: string;
  updatedAt?: number;
}

export interface RewardsCycle {
  id: string;
  monthKey: string;
  closedAt: number;
  winners: Array<{ id: string; name: string; stage: string; level?: string }>;
}

export interface Archive {
  id: string;
  monthKey: string;
  createdAt: number;
  data: {
    sessions: Session[];
    scans: Scan[];
    studentsSnapshot: Student[];
  };
}

interface AttendanceDB extends DBSchema {
  students: { key: string; value: Student; indexes: { "by-stage": string } };
  servants: { key: string; value: Servant };
  sessions: {
    key: string;
    value: Session;
    indexes: { "by-startedAt": number; "by-monthKey": string };
  };
  scans: {
    key: string;
    value: Scan;
    indexes: { "by-session": string; "by-student": string };
  };
  activities: { key: string; value: Activity };
  activityScans: { key: string; value: ActivityScan; indexes: { "by-activity": string } };
  visitLog: { key: string; value: VisitLog; indexes: { "by-person": string } };
  rewardsCycles: { key: string; value: RewardsCycle };
  archives: { key: string; value: Archive };
}

let dbPromise: Promise<IDBPDatabase<AttendanceDB>> | null = null;

export function getDB() {
  if (typeof window === "undefined") return Promise.reject(new Error("DB only in browser"));
  if (!dbPromise) {
    dbPromise = openDB<AttendanceDB>("attendance-db", 3, {
      upgrade(db, oldV, _newV, transaction) {
        if (oldV < 1) {
          const s = db.createObjectStore("students", { keyPath: "id" });
          s.createIndex("by-stage", "stage");
          const ses = db.createObjectStore("sessions", { keyPath: "id" });
          ses.createIndex("by-startedAt", "startedAt");
          const sc = db.createObjectStore("scans", { keyPath: "id" });
          sc.createIndex("by-session", "sessionId");
          sc.createIndex("by-student", "studentId");
        }
        if (oldV < 2) {
          const sesStore = transaction.objectStore("sessions");
          if (!sesStore.indexNames.contains("by-monthKey")) {
            sesStore.createIndex("by-monthKey", "monthKey");
          }
          if (!db.objectStoreNames.contains("archives")) {
            db.createObjectStore("archives", { keyPath: "id" });
          }
        }
        if (oldV < 3) {
          if (!db.objectStoreNames.contains("servants")) {
            db.createObjectStore("servants", { keyPath: "id" });
          }
          if (!db.objectStoreNames.contains("activities")) {
            db.createObjectStore("activities", { keyPath: "id" });
          }
          if (!db.objectStoreNames.contains("activityScans")) {
            const as = db.createObjectStore("activityScans", { keyPath: "id" });
            as.createIndex("by-activity", "activityId");
          }
          if (!db.objectStoreNames.contains("visitLog")) {
            const v = db.createObjectStore("visitLog", { keyPath: "id" });
            v.createIndex("by-person", "personId");
          }
          if (!db.objectStoreNames.contains("rewardsCycles")) {
            db.createObjectStore("rewardsCycles", { keyPath: "id" });
          }
        }
      },
    }).then((db) => {
      // Wrap put/delete to signal local changes for near-instant cloud push
      const emit = () => { try { window.dispatchEvent(new Event("local-data-changed")); } catch {} };
      const origPut = db.put.bind(db);
      const origDelete = db.delete.bind(db);
      (db as any).put = async (...a: any[]) => {
        const r = await (origPut as any)(...a);
        try {
          const m = await import("./sync");
          const v: any = a[1];
          if (v && typeof v === "object" && v.id) m.markDirty(String(a[0]), String(v.id), v.portalId);
          // A row written because the cloud sent it is not a local change: it must
          // not queue a push nor wake the sync loop again.
          if (!m.isApplyingRemote()) emit();
        } catch { /* outbox marking is best-effort */ }
        return r;
      };
      (db as any).delete = async (...a: any[]) => {
        const r = await (origDelete as any)(...a);
        try { const m = await import("./sync"); if (!m.isApplyingRemote()) emit(); } catch { emit(); }
        return r;
      };
      return db;
    });
  }
  return dbPromise;
}

const now = () => Date.now();

// ============ Students ============
export async function upsertStudent(s: Student) {
  const db = await getDB();
  await db.put("students", tagPortal({ ...s, updatedAt: now() }));
}
export async function upsertStudents(list: Student[]) {
  const db = await getDB();
  const tx = db.transaction("students", "readwrite");
  await Promise.all(list.map((s) => tx.store.put(tagPortal({ ...s, updatedAt: now() }))));
  await tx.done;
}
export async function deleteAllStudentsInPortal(): Promise<number> {
  const db = await getDB();
  const all = await db.getAll("students");
  const scoped = scopeFilter(all);
  const tx = db.transaction("students", "readwrite");
  await Promise.all(scoped.map((s) => tx.store.delete(s.id)));
  await tx.done;
  scoped.forEach((s) => void tomb("students", s.id, s.portalId));
  return scoped.length;
}
export async function listStudents(): Promise<Student[]> {
  const db = await getDB();
  return scopeFilter(await db.getAll("students"));
}
export async function listStudentsAll(): Promise<Student[]> {
  const db = await getDB();
  return db.getAll("students");
}
export async function deleteStudent(id: string) {
  const db = await getDB();
  const r = await db.get("students", id);
  await db.delete("students", id);
  void tomb("students", id, r?.portalId);
}
export async function getStudent(id: string) {
  const db = await getDB();
  return db.get("students", id);
}

// ============ Servants ============
export async function upsertServant(s: Servant) {
  const db = await getDB();
  await db.put("servants", tagPortal({ ...s, updatedAt: now() }));
}
export async function upsertServants(list: Servant[]) {
  const db = await getDB();
  const tx = db.transaction("servants", "readwrite");
  await Promise.all(list.map((s) => tx.store.put(tagPortal({ ...s, updatedAt: now() }))));
  await tx.done;
}
export async function listServants(): Promise<Servant[]> {
  const db = await getDB();
  return scopeFilter(await db.getAll("servants"));
}
export async function listServantsAll(): Promise<Servant[]> {
  const db = await getDB();
  return db.getAll("servants");
}
export async function deleteServant(id: string) {
  const db = await getDB();
  const r = await db.get("servants", id);
  await db.delete("servants", id);
  void tomb("servants", id, r?.portalId);
}
export async function getServant(id: string) {
  const db = await getDB();
  return db.get("servants", id);
}

// ============ Sessions ============
export async function createSession(
  name: string,
  stage: string,
  opts: { exceptional?: boolean; date?: Date; kind?: "students" | "servants" } = {},
): Promise<Session> {
  const db = await getDB();
  const date = opts.date ?? new Date();
  const session: Session = tagPortal({
    id: crypto.randomUUID(),
    name,
    stage,
    startedAt: date.getTime(),
    endedAt: null,
    monthKey: monthKey(date),
    weekOfMonth: fridayOfMonth(date),
    exceptional: !!opts.exceptional,
    kind: opts.kind ?? "students",
    updatedAt: now(),
  });
  await db.put("sessions", session);
  return session;
}
export async function endSession(id: string) {
  const db = await getDB();
  const ses = await db.get("sessions", id);
  if (!ses) return;
  ses.endedAt = now();
  ses.updatedAt = now();
  await db.put("sessions", ses);
}
/** Re-open a previously ended session so absences can still be recorded. */
export async function reopenSession(id: string) {
  const db = await getDB();
  const ses = await db.get("sessions", id);
  if (!ses) return;
  // only one active session at a time — close any other open one
  const all = scopeFilter(await db.getAll("sessions"));
  for (const other of all) {
    if (other.id !== id && other.endedAt === null) {
      other.endedAt = now();
      other.updatedAt = now();
      await db.put("sessions", other);
    }
  }
  ses.endedAt = null;
  ses.updatedAt = now();
  await db.put("sessions", ses);
}

export async function deleteSession(id: string) {
  const db = await getDB();
  const ses = await db.get("sessions", id);
  const tx = db.transaction(["sessions", "scans"], "readwrite");
  await tx.objectStore("sessions").delete(id);
  const idx = tx.objectStore("scans").index("by-session");
  const scanIds: string[] = [];
  for await (const cursor of idx.iterate(id)) { scanIds.push(cursor.value.id); await cursor.delete(); }
  await tx.done;
  void tomb("sessions", id, ses?.portalId);
  void tomb("sessionCloses", id, ses?.portalId);
  scanIds.forEach((sid) => void tomb("scans", sid, ses?.portalId));
  try {
    const portal = getActivePortal();
    if (portal) {
      const key = `session_closes_${portal}`;
      const map = JSON.parse(localStorage.getItem(key) || "{}");
      if (map[id]) { delete map[id]; localStorage.setItem(key, JSON.stringify(map)); }
    }
  } catch { /* ignore */ }
}
export async function listSessions(): Promise<Session[]> {
  const db = await getDB();
  const all = await db.getAll("sessions");
  // A close recorded on another device is authoritative even if this device
  // still holds the session row open.
  try {
    const portal = getActivePortal();
    const map: Record<string, number> = portal
      ? JSON.parse(localStorage.getItem(`session_closes_${portal}`) || "{}")
      : {};
    if (Object.keys(map).length) {
      // scopeFilter here too: without it a portal's reports listed every other
      // portal's sessions on the same device.
      return scopeFilter(all).map((s) => {
        const at = Number(map[s.id] ?? 0);
        if (!at) return s;
        // A reopen touches the session after the close, and wins over it.
        if (Number(s.updatedAt ?? 0) > at) return s;
        return { ...s, endedAt: s.endedAt ? Math.min(Number(s.endedAt), at) : at };
      }).sort((a, b) => b.startedAt - a.startedAt);
    }
  } catch { /* ignore */ }
  return scopeFilter(all).sort((a, b) => b.startedAt - a.startedAt);
}
export async function getSession(id: string) {
  const db = await getDB();
  return db.get("sessions", id);
}

// ============ Scans ============
/** Stable id for one presence fact: the same child in the same session gets the
 * same record id on every device, so two offline devices cannot create two rows. */
async function scanIdFor(portalId: string, sessionId: string, studentId: string): Promise<string> {
  const raw = `scan|${portalId}|${sessionId}|${studentId}`;
  let hex = "";
  try {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
    hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    let h1 = 0x811c9dc5 >>> 0, h2 = 0x01000193 >>> 0;
    for (let i = 0; i < raw.length; i++) {
      h1 = Math.imul(h1 ^ raw.charCodeAt(i), 16777619) >>> 0;
      h2 = (h2 + Math.imul(raw.charCodeAt(i), i + 7)) >>> 0;
    }
    hex = (h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0")).repeat(2);
  }
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export async function addScan(
  sessionId: string,
  person: { id: string; name: string; stage: string },
  kind: "students" | "servants" = "students",
  manual = false,
): Promise<{ scan: Scan; duplicate: boolean }> {
  const db = await getDB();
  const existing = await db.getAllFromIndex("scans", "by-session", sessionId);
  const dup = existing.find((s) => s.studentId === person.id);
  if (dup) return { scan: dup, duplicate: true };
  const effPortal = getActivePortal() ?? portalOfStage(person.stage) ?? "unknown";
  const scan: Scan = tagPortal({
    id: await scanIdFor(effPortal, sessionId, person.id),
    sessionId,
    studentId: person.id,
    studentName: person.name,
    stage: person.stage,
    scannedAt: now(),
    kind,
    manual,
    updatedAt: now(),
  });
  await db.put("scans", scan);
  if (kind === "students") { try { await changeCoupons(person.id, 1, "حضور"); } catch { /* */ } }
  return { scan, duplicate: false };
}
export async function removeScan(sessionId: string, personId: string) {
  const db = await getDB();
  const list = await db.getAllFromIndex("scans", "by-session", sessionId);
  const target = list.find((s) => s.studentId === personId);
  if (!target) return;
  await db.delete("scans", target.id);
  void tomb("scans", target.id, target.portalId);
  // Undo the auto-granted attendance coupon silently (no "خصم" entry).
  if ((target.kind ?? "students") !== "servants") {
    try { await adjustCouponsSilent(personId, -1); } catch { /* */ }
  }
}
export async function listScansForSession(sessionId: string): Promise<Scan[]> {
  const db = await getDB();
  const list = await db.getAllFromIndex("scans", "by-session", sessionId);
  return list.sort((a, b) => a.scannedAt - b.scannedAt);
}
export async function listAllScans(): Promise<Scan[]> {
  const db = await getDB();
  return scopeFilter(await db.getAll("scans"));
}

// ============ Activities ============
export async function createActivity(name: string, date = new Date()): Promise<Activity> {
  const db = await getDB();
  const a: Activity = tagPortal({
    id: crypto.randomUUID(),
    name,
    date: date.getTime(),
    endedAt: null,
    updatedAt: now(),
  });
  await db.put("activities", a);
  return a;
}
export async function endActivity(id: string) {
  const db = await getDB();
  const a = await db.get("activities", id);
  if (!a) return;
  a.endedAt = now();
  a.updatedAt = now();
  await db.put("activities", a);
}
export async function deleteActivity(id: string) {
  const db = await getDB();
  const a = await db.get("activities", id);
  const tx = db.transaction(["activities", "activityScans"], "readwrite");
  await tx.objectStore("activities").delete(id);
  const idx = tx.objectStore("activityScans").index("by-activity");
  const childIds: string[] = [];
  for await (const cursor of idx.iterate(id)) { childIds.push(cursor.value.id); await cursor.delete(); }
  await tx.done;
  void tomb("activities", id, a?.portalId);
  childIds.forEach((cid) => void tomb("activityScans", cid, a?.portalId));
}
export async function listActivities(): Promise<Activity[]> {
  const db = await getDB();
  const all = await db.getAll("activities");
  return scopeFilter(all).sort((a, b) => b.date - a.date);
}
export async function getActivity(id: string) {
  const db = await getDB();
  return db.get("activities", id);
}
export async function addActivityScan(
  activityId: string,
  person: { id: string; name: string; stage: string; kind?: "students" | "servants" },
): Promise<{ scan: ActivityScan; duplicate: boolean }> {
  const db = await getDB();
  const existing = await db.getAllFromIndex("activityScans", "by-activity", activityId);
  const dup = existing.find((s) => s.personId === person.id);
  if (dup) return { scan: dup, duplicate: true };
  const scan: ActivityScan = tagPortal({
    id: crypto.randomUUID(),
    activityId,
    personId: person.id,
    personName: person.name,
    stage: person.stage,
    kind: person.kind ?? "students",
    scannedAt: now(),
    updatedAt: now(),
  });
  await db.put("activityScans", scan);
  return { scan, duplicate: false };
}
export async function listActivityScans(activityId: string): Promise<ActivityScan[]> {
  const db = await getDB();
  const list = await db.getAllFromIndex("activityScans", "by-activity", activityId);
  return list.sort((a, b) => a.scannedAt - b.scannedAt);
}
export async function listAllActivityScans(): Promise<ActivityScan[]> {
  const db = await getDB();
  return db.getAll("activityScans");
}

// ============ Visit log ============
export async function logVisit(personId: string, personKind: "students" | "servants", note?: string) {
  const db = await getDB();
  const v: VisitLog = {
    id: crypto.randomUUID(),
    personId,
    personKind,
    visitedAt: now(),
    note,
  };
  await db.put("visitLog", v);
  // Also mark dismissedFromMissedAt on the person
  if (personKind === "students") {
    const s = await db.get("students", personId);
    if (s) {
      s.dismissedFromMissedAt = v.visitedAt;
      s.updatedAt = v.visitedAt;
      await db.put("students", s);
    }
  } else {
    const s = await db.get("servants", personId);
    if (s) {
      s.dismissedFromMissedAt = v.visitedAt;
      s.updatedAt = v.visitedAt;
      await db.put("servants", s);
    }
  }
  return v;
}
export async function logVisitMany(
  ids: string[],
  personKind: "students" | "servants",
  note?: string,
) {
  const db = await getDB();
  const ts = now();
  const tx = db.transaction([personKind, "visitLog"], "readwrite");
  for (const id of ids) {
    const store = tx.objectStore(personKind);
    const p = await store.get(id);
    if (p) {
      p.dismissedFromMissedAt = ts;
      p.updatedAt = ts;
      await store.put(p);
    }
    await tx.objectStore("visitLog").put({
      id: crypto.randomUUID(),
      personId: id,
      personKind,
      visitedAt: ts,
      note,
    });
  }
  await tx.done;
  return ids.length;
}
export async function listVisits(): Promise<VisitLog[]> {
  const db = await getDB();
  const all = await db.getAll("visitLog");
  return all.sort((a, b) => b.visitedAt - a.visitedAt);
}

// ============ Rewards cycles ============
export async function listRewardsCycles(): Promise<RewardsCycle[]> {
  const db = await getDB();
  const all = await db.getAll("rewardsCycles");
  return all.sort((a, b) => b.closedAt - a.closedAt);
}
export async function putRewardsCycle(c: RewardsCycle) {
  const db = await getDB();
  await db.put("rewardsCycles", c);
}

// ============ Archives ============
export async function listArchives(): Promise<Archive[]> {
  const db = await getDB();
  const all = await db.getAll("archives");
  return all.sort((a, b) => b.createdAt - a.createdAt);
}
export async function putArchive(a: Archive) {
  const db = await getDB();
  await db.put("archives", a);
}
export async function deleteArchive(id: string) {
  const db = await getDB();
  await db.delete("archives", id);
}

export async function maybeAutoArchive(mKey: string) {
  const db = await getDB();
  const all = await db.getAll("sessions");
  const monthSessions = all.filter((s) => s.monthKey === mKey);
  const fridays = monthSessions.filter((s) => !s.exceptional && s.endedAt !== null);
  const uniqueWeeks = new Set(fridays.map((s) => s.weekOfMonth));
  if (uniqueWeeks.size < 4) return false;
  const existing = await db.get("archives", mKey);
  if (existing) return false;
  const scans = await db.getAll("scans");
  const monthScans = scans.filter((sc) => monthSessions.some((s) => s.id === sc.sessionId));
  const students = await db.getAll("students");
  await putArchive({
    id: mKey,
    monthKey: mKey,
    createdAt: Date.now(),
    data: { sessions: monthSessions, scans: monthScans, studentsSnapshot: students },
  });
  return true;
}

// Annual cleanup: delete months older than `monthsAgo`.
export async function purgeOlderThan(monthsAgo: number): Promise<{ months: number; scans: number; sessions: number }> {
  const db = await getDB();
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - monthsAgo);
  const tx = db.transaction(["sessions", "scans", "archives"], "readwrite");
  const sessions = await tx.objectStore("sessions").getAll();
  const old = sessions.filter((s) => s.startedAt < cutoff.getTime());
  let scanCount = 0;
  for (const s of old) {
    const scanIdx = tx.objectStore("scans").index("by-session");
    for await (const cursor of scanIdx.iterate(s.id)) {
      await cursor.delete();
      scanCount++;
    }
    await tx.objectStore("sessions").delete(s.id);
  }
  // Delete archives older than cutoff too
  const archives = await tx.objectStore("archives").getAll();
  let archCount = 0;
  for (const a of archives) {
    if (a.createdAt < cutoff.getTime()) {
      await tx.objectStore("archives").delete(a.id);
      archCount++;
    }
  }
  await tx.done;
  return { months: archCount, scans: scanCount, sessions: old.length };
}
