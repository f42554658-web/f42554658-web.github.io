import { portalDb, masterDb } from "./portal-client";

export type CountdownPlace = "gate" | "portal";
const KEY = (p: CountdownPlace) => (p === "gate" ? "app_setting_show_countdown" : "app_setting_show_countdown_portal");
const REC = (p: CountdownPlace) => (p === "gate" ? "countdown" : "countdown_portal");
const db = () => portalDb().from("portal_data");
const adminDb = () => masterDb().from("portal_data");

export function getShowCountdownLocal(p: CountdownPlace = "gate"): boolean {
  if (typeof localStorage === "undefined") return true;
  return localStorage.getItem(KEY(p)) !== "0";
}

export async function fetchShowCountdown(p: CountdownPlace = "gate"): Promise<boolean> {
  try {
    const { data } = await db().select("payload").eq("portal_id", "settings").eq("store", "display").eq("record_id", REC(p)).maybeSingle();
    const v = (data?.payload as any)?.show;
    if (typeof v === "boolean") localStorage.setItem(KEY(p), v ? "1" : "0");
  } catch { /* offline */ }
  return getShowCountdownLocal(p);
}

export async function setShowCountdown(show: boolean, p: CountdownPlace = "gate") {
  localStorage.setItem(KEY(p), show ? "1" : "0");
  window.dispatchEvent(new Event("app-settings"));
  const { error } = await adminDb().upsert(
    { portal_id: "settings", store: "display", record_id: REC(p), payload: { show }, updated_at: Date.now(), deleted: false },
    { onConflict: "portal_id,store,record_id" },
  );
  if (error) throw error;
}

// ---- Regulars honoring reset (starts a fresh 4-Friday cycle) ----
const HONORED_KEY = "app_setting_regulars_honored_at";

export function getRegularsHonoredAtLocal(): number {
  if (typeof localStorage === "undefined") return 0;
  return parseInt(localStorage.getItem(HONORED_KEY) || "0", 10) || 0;
}

export async function fetchRegularsHonoredAt(): Promise<number> {
  try {
    const { data } = await db().select("payload").eq("portal_id", "settings").eq("store", "display").eq("record_id", "regulars_honored").maybeSingle();
    const v = (data?.payload as any)?.at;
    if (typeof v === "number" && v > 0) localStorage.setItem(HONORED_KEY, String(v));
  } catch { /* offline */ }
  return getRegularsHonoredAtLocal();
}

export async function setRegularsHonored(at: number) {
  localStorage.setItem(HONORED_KEY, String(at));
  window.dispatchEvent(new Event("app-settings"));
  const { error } = await adminDb().upsert(
    { portal_id: "settings", store: "display", record_id: "regulars_honored", payload: { at }, updated_at: Date.now(), deleted: false },
    { onConflict: "portal_id,store,record_id" },
  );
  if (error) throw error;
}
