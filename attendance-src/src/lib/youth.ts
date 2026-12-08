// Youth service data: accounts, questions, points — stored in cloud portal_data under portal "youth".
import { portalDb } from "./portal-client";

const P = "youth";
const db = () => portalDb().from("portal_data") as any;

export interface YouthStudent { id: string; name: string; phone?: string; stage?: string }
export interface YouthQuestion {
  id: string; text: string; category: string; anonymous: boolean;
  studentId: string | null; studentName: string | null; ownerToken: string;
  reply?: string; replyPublic?: boolean; repliedAt?: number; createdAt: number;
}
export interface PointEntry { id: string; studentId: string; studentName: string; action: string; points: number; at: number }

export const POINT_RULES: { action: string; points: number; emoji: string }[] = [
  { action: "حضور", points: 10, emoji: "✅" },
  { action: "صلاة", points: 10, emoji: "🙏" },
  { action: "حل سؤال", points: 5, emoji: "💡" },
  { action: "فوز لعبة", points: 10, emoji: "🏆" },
  { action: "مشاركة لعبة", points: 5, emoji: "🎮" },
  { action: "فوز ورشة", points: 30, emoji: "🥇" },
  { action: "مشاركة ورشة", points: 15, emoji: "🛠️" },
  { action: "ترنيمة", points: 10, emoji: "🎵" },
  { action: "دعاية", points: 10, emoji: "📣" },
  { action: "افتقاد وإحضار شخص جديد", points: 15, emoji: "🤝" },
];
export const CATEGORIES = ["روحي", "عقائدي", "نفسي", "اجتماعي", "أخرى"];

export const uid = () => (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now());
export const normPhone = (p: string) => p.replace(/[^\d]/g, "").replace(/^(20|0020)/, "0");

export async function sha(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("youth:" + s));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
}

// ---- offline-first: local cache + outbox ----
const CK = (s: string) => `youth_cache_${s}`;
const OUTBOX = "youth_outbox";
type OutOp = { store: string; id: string; payload: any; deleted: boolean; at: number };
const ls = () => (typeof localStorage === "undefined" ? null : localStorage);
const readJ = <T,>(k: string, d: T): T => { try { return JSON.parse(ls()?.getItem(k) || "null") ?? d; } catch { return d; } };
const writeJ = (k: string, v: unknown) => { try { ls()?.setItem(k, JSON.stringify(v)); } catch { /* quota */ } };
export const getOutbox = (): OutOp[] => readJ<OutOp[]>(OUTBOX, []);
const setOutbox = (o: OutOp[]) => { writeJ(OUTBOX, o); if (typeof window !== "undefined") window.dispatchEvent(new Event("youth-outbox")); };
const enqueue = (op: OutOp) => setOutbox([...getOutbox().filter((x) => !(x.store === op.store && x.id === op.id)), op]);
export const isPending = (store: string, id: string) => getOutbox().some((o) => o.store === store && o.id === id);

async function send(op: OutOp) {
  const { error } = await db().upsert(
    { portal_id: P, store: op.store, record_id: op.id, payload: op.payload, updated_at: op.at, deleted: op.deleted },
    { onConflict: "portal_id,store,record_id" },
  );
  if (error) throw error;
}
let flushing = false;
export async function flushOutbox(): Promise<number> {
  if (flushing) return 0;
  flushing = true; let sent = 0;
  try {
    for (const op of getOutbox()) {
      try { await send(op); sent++; setOutbox(getOutbox().filter((x) => !(x.store === op.store && x.id === op.id && x.at === op.at))); }
      catch { break; }
    }
  } finally { flushing = false; }
  return sent;
}
if (typeof window !== "undefined") {
  window.addEventListener("online", () => { void flushOutbox(); });
  setTimeout(() => { void flushOutbox(); }, 1500);
}

const isOff = () => typeof navigator !== "undefined" && navigator.onLine === false;
const withTimeout = <T,>(p: PromiseLike<T>, ms = 6000): Promise<T> => Promise.race<T>([Promise.resolve(p), new Promise<never>((_, r) => setTimeout(() => r(new Error("timeout")), ms))]);
async function list<T>(store: string): Promise<T[]> {
  let rows: T[];
  try {
    if (isOff()) throw new Error("offline");
    const { data, error } = await withTimeout<any>(db().select("payload").eq("portal_id", P).eq("store", store).eq("deleted", false).limit(5000));
    if (error) throw error;
    rows = (data ?? []).map((r: any) => r.payload as T);
    writeJ(CK(store), rows);
  } catch (e) {
    const c = ls()?.getItem(CK(store));
    if (c == null) throw e;
    rows = readJ<T[]>(CK(store), []);
  }
  // overlay pending local writes
  const pend = getOutbox().filter((o) => o.store === store);
  if (!pend.length) return rows;
  const m = new Map<string, any>(rows.map((r: any) => [r.id, r]));
  for (const o of pend) o.deleted ? m.delete(o.id) : m.set(o.id, o.payload);
  return [...m.values()];
}
/** Returns true when saved online, false when queued for later sync. */
async function put(store: string, id: string, payload: any, deleted = false): Promise<boolean> {
  const op: OutOp = { store, id, payload, deleted, at: Date.now() };
  try { if (typeof navigator !== "undefined" && navigator.onLine === false) throw new Error("offline"); await send(op); return true; }
  catch { enqueue(op); return false; }
}
async function del(store: string, id: string) {
  const { error } = await db().update({ deleted: true, updated_at: Date.now() }).eq("portal_id", P).eq("store", store).eq("record_id", id);
  if (error) throw error;
}

export const listStudents = () => list<YouthStudent>("students");
export const listQuestions = () => list<YouthQuestion>("youth_questions");
export const saveQuestion = (q: YouthQuestion) => put("youth_questions", q.id, q);
export const deleteQuestion = (id: string) => del("youth_questions", id);
export const listPoints = () => list<PointEntry>("youth_points");
export const addPoints = (e: PointEntry) => put("youth_points", e.id, e);
export const deletePoint = (id: string) => del("youth_points", id);

/** Auto +10 attendance points on QR scan — one per student per day (idempotent id). */
export function awardAttendance(s: { id: string; name: string }) {
  const day = new Date().toISOString().slice(0, 10);
  return addPoints({ id: `att-${s.id}-${day}`, studentId: s.id, studentName: s.name, action: "حضور", points: 10, at: Date.now() });
}

// ---- dense ranking with ties ----
const ORD = ["الأول", "الثاني", "الثالث", "الرابع", "الخامس", "السادس", "السابع", "الثامن", "التاسع", "العاشر"];
export const ordinal = (n: number) => ORD[n - 1] ?? `${n}`;
export function denseRanks(rows: { id: string; total: number }[]) {
  const sorted = [...rows].sort((a, b) => b.total - a.total);
  const m = new Map<string, { rank: number; tied: boolean }>();
  const count = new Map<number, number>();
  sorted.forEach((r) => count.set(r.total, (count.get(r.total) ?? 0) + 1));
  let rank = 0, prev: number | null = null;
  for (const r of sorted) {
    if (r.total !== prev) { rank++; prev = r.total; }
    m.set(r.id, { rank, tied: (count.get(r.total) ?? 0) > 1 });
  }
  return m;
}
export const rankLabel = (r?: { rank: number; tied: boolean }) => (r ? `${r.rank > 10 ? "المركز " : ""}${ordinal(r.rank)}${r.tied ? " مكرر" : ""}` : "—");

// ---- auth ----
export async function getPwdHash(studentId: string): Promise<string | null> {
  if (isOff()) throw new Error("offline");
  const { data, error } = await withTimeout<any>(db().select("payload").eq("portal_id", P).eq("store", "youth_auth").eq("record_id", studentId).maybeSingle());
  if (error) throw error;
  return data?.payload?.hash ?? null;
}
export const setPwd = async (studentId: string, pwd: string) => {
  const hash = await sha(pwd);
  writeJ(`youth_pwd_${studentId}`, hash);
  return put("youth_auth", studentId, { hash });
};
export const resetPwd = (studentId: string) => del("youth_auth", studentId);

const MASTER_DEFAULT = "2468";
export async function getMasterCode(): Promise<string> {
  const { data } = await db().select("payload").eq("portal_id", P).eq("store", "youth_config").eq("record_id", "master").maybeSingle();
  return data?.payload?.code ?? MASTER_DEFAULT;
}
export const setMasterCode = (code: string) => put("youth_config", "master", { code });

export async function login(phone: string, pwd: string): Promise<YouthStudent | null> {
  const ph = normPhone(phone);
  if (!ph) return null;
  let all: YouthStudent[] = [];
  try { all = await listStudents(); } catch { all = readJ<YouthStudent[]>(CK("students"), []); }
  const s = all.find((x) => x.phone && normPhone(x.phone) === ph);
  if (!s) return null;
  let h: string | null;
  try { h = await getPwdHash(s.id); writeJ(`youth_pwd_${s.id}`, h); }
  catch {
    h = readJ<string | null>(`youth_pwd_${s.id}`, null);
    const pend = getOutbox().find((o) => o.store === "youth_auth" && o.id === s.id);
    if (pend) h = pend.payload?.hash ?? h;
  }
  const ok = h ? h === (await sha(pwd)) : normPhone(pwd) === ph;
  return ok ? s : null;
}

const SKEY = "youth_session";
export const getSession = (): YouthStudent | null => { try { return JSON.parse(localStorage.getItem(SKEY) || "null"); } catch { return null; } };
export const setSession = (s: YouthStudent | null) => s ? localStorage.setItem(SKEY, JSON.stringify(s)) : localStorage.removeItem(SKEY);
export function ownerToken() {
  let t = localStorage.getItem("youth_owner_token");
  if (!t) { t = uid(); localStorage.setItem("youth_owner_token", t); }
  return t;
}

export function totals(points: PointEntry[]) {
  const m = new Map<string, { id: string; name: string; total: number }>();
  for (const p of points) {
    const r = m.get(p.studentId) ?? { id: p.studentId, name: p.studentName, total: 0 };
    r.total += p.points; m.set(p.studentId, r);
  }
  return [...m.values()].sort((a, b) => b.total - a.total);
}
export function rankOf(total: number) {
  if (total >= 500) return "👑 تاج ذهبي";
  if (total >= 300) return "🥈 نجم فضي";
  if (total >= 150) return "🥉 شعلة برونزية";
  if (total >= 50) return "🔥 شعلة";
  return "🌱 بذرة";
}

/** Fridays attended this calendar month (resets automatically each month). */
export function monthStreak(mine: PointEntry[], now = new Date()) {
  const y = now.getFullYear(), m = now.getMonth();
  const days = new Set(mine.filter((p) => p.action === "حضور").map((p) => new Date(p.at))
    .filter((d) => d.getFullYear() === y && d.getMonth() === m && d.getDay() === 5).map((d) => d.getDate()));
  return Math.min(days.size, 4);
}
