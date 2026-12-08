// Portal system: 8 stage portals.
// Each portal has its own password (stored in localStorage). Data is scoped
// by mapping each student/servant `stage` (+ gender keyword) to a portal id.

export type PortalId =
  | "nursery"
  | "primary12"
  | "primary36b"
  | "primary36g"
  | "prepb"
  | "prepg"
  | "secb"
  | "secg"
  | "youth"
  | "parental";


export interface PortalDef {
  id: PortalId;
  nameAr: string;
  nameEn: string;
  color: string; // tailwind gradient classes
  /** Ring/accent tailwind classes used by the portal selector cards. */
  accent: string;
  emoji: string;
}

export const PORTALS: PortalDef[] = [
  { id: "nursery",    nameAr: "حضانة",              nameEn: "Nursery",          color: "from-pink-400 to-rose-500",      accent: "text-emerald-300 border-emerald-400/40 bg-emerald-400/10", emoji: "🧸" },
  { id: "primary12",  nameAr: "أولى وثانية ابتدائي", nameEn: "Grades 1–2",       color: "from-amber-400 to-orange-500",   accent: "text-amber-300 border-amber-400/40 bg-amber-400/10", emoji: "✏️" },
  { id: "primary36b", nameAr: "ابتدائي بنين (٣–٦)",  nameEn: "Primary Boys 3–6", color: "from-sky-500 to-blue-600",       accent: "text-sky-300 border-sky-400/40 bg-sky-400/10", emoji: "👦" },
  { id: "primary36g", nameAr: "ابتدائي بنات (٣–٦)",  nameEn: "Primary Girls 3–6",color: "from-fuchsia-400 to-pink-500",   accent: "text-pink-300 border-pink-400/40 bg-pink-400/10", emoji: "👧" },
  { id: "prepb",      nameAr: "إعدادي بنين",         nameEn: "Prep Boys",        color: "from-cyan-500 to-teal-600",      accent: "text-violet-300 border-violet-400/40 bg-violet-400/10", emoji: "🧒" },
  { id: "prepg",      nameAr: "إعدادي بنات",         nameEn: "Prep Girls",       color: "from-rose-400 to-fuchsia-500",   accent: "text-rose-300 border-rose-400/40 bg-rose-400/10", emoji: "👱‍♀️" },
  { id: "secb",       nameAr: "ثانوي بنين",          nameEn: "Secondary Boys",   color: "from-indigo-500 to-violet-600",  accent: "text-cyan-300 border-cyan-400/40 bg-cyan-400/10", emoji: "🧑" },
  { id: "secg",       nameAr: "ثانوي بنات",          nameEn: "Secondary Girls",  color: "from-purple-500 to-pink-600",    accent: "text-fuchsia-300 border-fuchsia-400/40 bg-fuchsia-400/10", emoji: "👩" },
  { id: "youth",      nameAr: "خدمة شباب",           nameEn: "Youth Service",    color: "from-amber-500 to-yellow-600",   accent: "text-amber-200 border-amber-300/40 bg-amber-300/10", emoji: "🔥" },
  { id: "parental",   nameAr: "الرعاية الأبوية",      nameEn: "Parental Care",    color: "from-stone-500 to-amber-700",    accent: "text-amber-100 border-amber-200/40 bg-amber-200/10", emoji: "⛪" },
];

/**
 * Annual promotion tree.
 * `internal` moves a student up one level inside the same portal.
 * `graduates` moves a student out to another portal.
 */
export interface PromotionStep {
  /** Normalized match for the student's current level (lowercase contains). */
  fromGrade: number;
  /** New level label inside the same portal, or null when graduating. */
  toLabel: string | null;
  /** Destination portal — null means stay in the same portal. */
  toPortal: PortalId | null;
  /** When graduating by gender, split girls to this portal instead. */
  toPortalGirls?: PortalId;
}

export const PROMOTION_TREE: Record<string, PromotionStep[]> = {
  nursery: [
    { fromGrade: 1, toLabel: "KG2", toPortal: null },
    { fromGrade: 2, toLabel: "الصف الأول الابتدائي", toPortal: "primary12" },
  ],
  primary12: [
    { fromGrade: 1, toLabel: "الصف الثاني الابتدائي", toPortal: null },
    { fromGrade: 2, toLabel: "الصف الثالث الابتدائي", toPortal: "primary36b", toPortalGirls: "primary36g" },
  ],
  primary36b: [
    { fromGrade: 3, toLabel: "الصف الرابع الابتدائي", toPortal: null },
    { fromGrade: 4, toLabel: "الصف الخامس الابتدائي", toPortal: null },
    { fromGrade: 5, toLabel: "الصف السادس الابتدائي", toPortal: null },
    { fromGrade: 6, toLabel: "الصف الأول الإعدادي", toPortal: "prepb" },
  ],
  primary36g: [
    { fromGrade: 3, toLabel: "الصف الرابع الابتدائي", toPortal: null },
    { fromGrade: 4, toLabel: "الصف الخامس الابتدائي", toPortal: null },
    { fromGrade: 5, toLabel: "الصف السادس الابتدائي", toPortal: null },
    { fromGrade: 6, toLabel: "الصف الأول الإعدادي", toPortal: "prepg" },
  ],
  prepb: [
    { fromGrade: 1, toLabel: "الصف الثاني الإعدادي", toPortal: null },
    { fromGrade: 2, toLabel: "الصف الثالث الإعدادي", toPortal: null },
    { fromGrade: 3, toLabel: "الصف الأول الثانوي", toPortal: "secb" },
  ],
  prepg: [
    { fromGrade: 1, toLabel: "الصف الثاني الإعدادي", toPortal: null },
    { fromGrade: 2, toLabel: "الصف الثالث الإعدادي", toPortal: null },
    { fromGrade: 3, toLabel: "الصف الأول الثانوي", toPortal: "secg" },
  ],
  secb: [
    { fromGrade: 1, toLabel: "الصف الثاني الثانوي", toPortal: null },
    { fromGrade: 2, toLabel: "الصف الثالث الثانوي", toPortal: null },
    { fromGrade: 3, toLabel: "خدمة شباب", toPortal: "youth" },
  ],
  secg: [
    { fromGrade: 1, toLabel: "الصف الثاني الثانوي", toPortal: null },
    { fromGrade: 2, toLabel: "الصف الثالث الثانوي", toPortal: null },
    { fromGrade: 3, toLabel: "خدمة شباب", toPortal: "youth" },
  ],
};

/** Portals whose data the parental-care dashboard aggregates. */
export const STAGE_PORTALS: PortalId[] = [
  "nursery", "primary12", "primary36b", "primary36g",
  "prepb", "prepg", "secb", "secg", "youth",
];




export const DEFAULT_PASSWORD = "0000000000";
const PWD_PREFIX = "portal_pwd_";
const ACTIVE_KEY = "active_portal";
const PWD_LOADED_KEY = "portal_pwd_loaded_v1";
const PWD_QUEUE_KEY = "portal_pwd_outbox_v1";
type PasswordUpdate = { portalId: string; password: string; authorizationPassword?: string };

function queuedPasswords(): PasswordUpdate[] {
  try { return JSON.parse(localStorage.getItem(PWD_QUEUE_KEY) || "[]") as PasswordUpdate[]; }
  catch { return []; }
}

function queuePassword(portalId: string, password: string, authorizationPassword = getMasterPassword()) {
  try {
    localStorage.setItem(PWD_QUEUE_KEY, JSON.stringify([
      ...queuedPasswords().filter((item) => item.portalId !== portalId),
      { portalId, password, authorizationPassword },
    ]));
  } catch { /* Keep the current password locally even if queue storage is full. */ }
  if (typeof window !== "undefined") window.dispatchEvent(new Event("portal-passwords-loaded"));
}

export function getPortalPassword(id: PortalId): string {
  if (typeof localStorage === "undefined") return DEFAULT_PASSWORD;
  return localStorage.getItem(PWD_PREFIX + id) ?? DEFAULT_PASSWORD;
}
export function cachePortalPassword(id: PortalId, password: string) {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(PWD_PREFIX + id, password);
  if (typeof window !== "undefined") window.dispatchEvent(new Event("portal-passwords-loaded"));
}
export function setPortalPassword(id: PortalId, pwd: string) {
  if (!pwd || pwd.length < 4) throw new Error("password too short");
  cachePortalPassword(id, pwd);
  queuePassword(id, pwd, getMasterPassword());
}

export function getMasterPassword(): string {
  if (typeof localStorage === "undefined") return DEFAULT_PASSWORD;
  return localStorage.getItem("portal_pwd_master") ?? DEFAULT_PASSWORD;
}

export function cacheMasterPassword(password: string) {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem("portal_pwd_master", password);
}

export function setMasterPassword(pwd: string) {
  if (!pwd || pwd.length < 4) throw new Error("password too short");
  const previousPassword = getMasterPassword();
  cacheMasterPassword(pwd);
  queuePassword("master", pwd, previousPassword);
}

let passwordFlushTask: Promise<boolean> | null = null;
export async function flushPortalPasswordQueue(): Promise<boolean> {
  if (passwordFlushTask) return passwordFlushTask;
  if (typeof navigator !== "undefined" && !navigator.onLine) return false;
  if (typeof localStorage === "undefined") return false;
  const task = (async () => {
    for (const item of queuedPasswords()) {
      try {
        const { supabase } = await import("@/integrations/supabase/client");
        const request = supabase.from("portal_passwords").upsert(
          { portal_id: item.portalId, password: item.password, updated_at: new Date().toISOString() },
          { onConflict: "portal_id" },
        );
        const { error } = await request.setHeader("x-portal-password", item.authorizationPassword ?? getMasterPassword());
        if (error) return false;
        const remaining = queuedPasswords().filter((queued) =>
          queued.portalId !== item.portalId || queued.password !== item.password,
        );
        localStorage.setItem(PWD_QUEUE_KEY, JSON.stringify(remaining));
      } catch {
        return false;
      }
    }
    return queuedPasswords().length === 0;
  })();
  passwordFlushTask = task;
  try { return await task; }
  finally { passwordFlushTask = null; }
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => { void flushPortalPasswordQueue(); });
}

/**
 * Passwords are intentionally not readable as table rows. A submitted PIN is
 * verified by the protected RPC, then cached locally for offline use.
 */
export async function preloadPortalPasswordsFromCloud(): Promise<void> {
  try {
    await flushPortalPasswordQueue();
    try { localStorage.setItem(PWD_LOADED_KEY, "1"); } catch { /* quota */ }
    try { window.dispatchEvent(new Event("portal-passwords-loaded")); } catch { /* ignore */ }
  } catch (e) {
    console.warn("[portal] password preload failed", e);
  }
}

const withTimeout = <T,>(promise: PromiseLike<T>, ms = 6000): Promise<T> => Promise.race([
  Promise.resolve(promise),
  new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms)),
]);

export async function verifyPortalPassword(id: PortalId, password: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return password === getPortalPassword(id);
  try {
    const { supabase } = await import("@/integrations/supabase/client");
    const { data, error } = await withTimeout(supabase.rpc("verify_portal_password", { p_portal_id: id, p_pin: password }));
    if (error) throw error;
    return data === true;
  } catch (error) {
    if (password === getPortalPassword(id)) return true;
    throw error;
  }
}

export async function verifyMasterPassword(password: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return password === getMasterPassword();
  try {
    const { supabase } = await import("@/integrations/supabase/client");
    const { data, error } = await withTimeout(supabase.rpc("verify_master_pin", { p_pin: password }));
    if (error) throw error;
    return data === true;
  } catch (error) {
    if (password === getMasterPassword()) return true;
    throw error;
  }
}

export function withPortalPassword<T extends { setHeader(name: string, value: string): T }>(request: T, password: string): T {
  return request.setHeader("x-portal-password", password);
}

export function passwordsPreloaded(): boolean {
  if (typeof localStorage === "undefined") return false;
  return localStorage.getItem(PWD_LOADED_KEY) === "1";
}


export function getActivePortal(): PortalId | null {
  if (typeof sessionStorage === "undefined") return null;
  const v = sessionStorage.getItem(ACTIVE_KEY);
  if (!v) return null;
  // migrate old "dev" / "admin" / "manage" ids away — those portals were removed
  if (v === "dev" || v === "admin" || v === "manage") { sessionStorage.removeItem(ACTIVE_KEY); return null; }

  return v as PortalId;
}
export function setActivePortal(id: PortalId) {
  sessionStorage.setItem(ACTIVE_KEY, id);
  window.dispatchEvent(new Event("portal-change"));
}
export function clearActivePortal() {
  sessionStorage.removeItem(ACTIVE_KEY);
  window.dispatchEvent(new Event("portal-change"));
}

export function getPortalDef(id: PortalId): PortalDef {
  return PORTALS.find((p) => p.id === id) ?? PORTALS[0];
}


// ============ Mapping rules ============
const ARABIC_DIGITS: Record<string, number> = {
  "٠": 0, "١": 1, "٢": 2, "٣": 3, "٤": 4, "٥": 5, "٦": 6, "٧": 7, "٨": 8, "٩": 9,
};
const WORD_GRADE: Record<string, number> = {
  "أولى": 1, "اولى": 1, "first": 1,
  "ثانية": 2, "ثانيه": 2, "تانية": 2, "تانيه": 2, "second": 2,
  "ثالثة": 3, "ثالثه": 3, "تالتة": 3, "تالته": 3, "third": 3,
  "رابعة": 4, "رابعه": 4, "fourth": 4,
  "خامسة": 5, "خامسه": 5, "fifth": 5,
  "سادسة": 6, "سادسه": 6, "sixth": 6,
};

export function extractGrade(s: string): number | null {
  for (const ch of s) if (ARABIC_DIGITS[ch] !== undefined) return ARABIC_DIGITS[ch];
  const m = s.match(/\d+/);
  if (m) return parseInt(m[0], 10);
  for (const [w, n] of Object.entries(WORD_GRADE)) if (s.includes(w)) return n;
  return null;
}
export function isGirl(s: string): boolean { return /بنات|girls?|female|إناث/i.test(s); }

export function portalOfStage(stage?: string, level?: string): PortalId | null {
  const s = `${stage ?? ""} ${level ?? ""}`.trim();
  if (!s) return null;
  const low = s.toLowerCase();
  if (/شباب|youth|جامع/i.test(s)) return "youth";
  if (/حضانة|حضانه|nursery|kg|روضة|روضه/i.test(s)) return "nursery";
  if (/ثانوي|ثانوى|secondary|high/i.test(s)) return isGirl(s) ? "secg" : "secb";
  if (/إعدادي|اعدادي|إعداد|اعداد|prep|middle/i.test(s)) return isGirl(s) ? "prepg" : "prepb";
  const grade = extractGrade(s);
  if (grade !== null) {
    if (grade <= 2) return "primary12";
    if (grade >= 3 && grade <= 6) return isGirl(s) ? "primary36g" : "primary36b";
  }
  if (/ابتدائي|ابتدائى|primary|elementary/i.test(low)) return "primary12";
  return null;
}

export function inActivePortal(stage?: string, level?: string): boolean {
  const active = getActivePortal();
  if (!active) return true;

  return portalOfStage(stage, level) === active;
}
