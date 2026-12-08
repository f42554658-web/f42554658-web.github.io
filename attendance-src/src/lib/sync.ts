// Cloud sync engine for portal data.
// Push local changes + pull remote changes on interval and via realtime.
// Per-portal: each portal's data is isolated on the server too.
import { supabase } from "@/integrations/supabase/client";
import {
  getActivePortal, portalOfStage, STAGE_PORTALS,
  preloadPortalPasswordsFromCloud, type PortalId,
} from "./portals";

import { getDB } from "./db";
import { portalDb, masterDb } from "./portal-client";

type DataClient = ReturnType<typeof portalDb>;

export type SyncState = "offline" | "syncing" | "online" | "error";
export interface SyncStatus {
  state: SyncState;
  lastSyncAt: number | null;
  lastError: string | null;
}

let status: SyncStatus = { state: "online", lastSyncAt: null, lastError: null };
const subs = new Set<(s: SyncStatus) => void>();
function emit() { subs.forEach((f) => f({ ...status })); }
function setState(s: SyncState, err: string | null = null) {
  status = { ...status, state: s, lastError: err };
  if (s === "online") status.lastSyncAt = Date.now();
  emit();
}
export function subscribeSync(fn: (s: SyncStatus) => void) {
  subs.add(fn); fn({ ...status });
  return () => { subs.delete(fn); };
}
export function getSyncStatus() { return { ...status }; }

const STORES = ["students", "servants", "sessions", "scans", "activities", "activityScans", "visitLog", "rewardsCycles"] as const;
type StoreName = (typeof STORES)[number];

const TOMB_KEY = (p: string) => `sync_tomb_${p}`;
const PUSH_KEY = (p: string) => `sync_push_${p}`;
const PULL_KEY = (p: string) => `sync_pull_${p}`;

interface Tombstone { store: StoreName; id: string; at: number; portalId: string }

export function enqueueTombstone(store: StoreName, id: string, portalId?: string | null) {
  const pid = portalId ?? getActivePortal();
  if (!pid) return;
  const list: Tombstone[] = JSON.parse(localStorage.getItem(TOMB_KEY(pid)) || "[]");
  list.push({ store, id, at: Date.now(), portalId: pid });
  localStorage.setItem(TOMB_KEY(pid), JSON.stringify(list));
}


async function pushPortal(portal: PortalId, client: DataClient = portalDb()): Promise<number> {
  const db = await getDB();
  const lastPush = Number(localStorage.getItem(PUSH_KEY(portal)) || 0);
  const nowTs = Date.now();
  const rows: any[] = [];
  for (const store of STORES) {
    const all = (await db.getAll(store as any)) as any[];
    for (const r of all) {
      if (!r) continue;
      // Resolve scope: explicit portalId wins; otherwise map from the stage
      // (records imported from Excel carry no portalId); last resort is the
      // portal currently being pushed so no local record is left unsynced.
      const eff = r.portalId ?? portalOfStage(r.stage, r.level) ?? portal;
      if (eff !== portal) continue;
      const upd = Number(r.updatedAt ?? r.createdAt ?? 0);
      if (upd <= lastPush) continue;
      const payload = { ...r, portalId: eff };
      rows.push({ portal_id: portal, store, record_id: r.id, payload, updated_at: upd, deleted: false });
      // Backfill the local record's portalId (keeps updatedAt so other
      // devices keep last-writer-wins semantics).
      if (!r.portalId) void db.put(store as any, payload);
    }
  }
  const tomb: Tombstone[] = JSON.parse(localStorage.getItem(TOMB_KEY(portal)) || "[]");
  for (const t of tomb) {
    rows.push({ portal_id: portal, store: t.store, record_id: t.id, payload: {}, updated_at: t.at, deleted: true });
  }
  if (rows.length) {
    const { error } = await client.from("portal_data").upsert(rows, { onConflict: "portal_id,store,record_id" });
    if (error) throw new Error(error.message);
  }
  localStorage.setItem(PUSH_KEY(portal), String(nowTs));
  localStorage.setItem(TOMB_KEY(portal), "[]");
  return rows.length;
}

async function pullPortals(portals: PortalId[], client: DataClient = portalDb()): Promise<number> {
  const db = await getDB();
  let total = 0;
  for (const portal of portals) {
    const cursor = localStorage.getItem(PULL_KEY(portal)) || "1970-01-01T00:00:00Z";
    const { data, error } = await client
      .from("portal_data")
      .select("*")
      .eq("portal_id", portal)
      .gt("server_updated_at", cursor)
      .order("server_updated_at", { ascending: true })
      .limit(1000);
    if (error) throw new Error(error.message);
    if (!data || !data.length) continue;
    for (const row of data) {
      const store = row.store as StoreName;
      try {
        if (row.deleted) {
          await db.delete(store as any, row.record_id);
        } else {
          // Skip if local is newer (last-writer-wins by client updated_at)
          const local: any = await db.get(store as any, row.record_id);
          const localUpd = Number(local?.updatedAt ?? 0);
          if (localUpd > Number(row.updated_at)) continue;
          await db.put(store as any, { ...(row.payload as any), portalId: portal });
        }
        total++;
      } catch (e) {
        console.warn("[sync] apply row failed", row, e);
      }
    }
    localStorage.setItem(PULL_KEY(portal), data[data.length - 1].server_updated_at);
  }
  return total;
}

let ticking = false;
let dirtyDuringTick = false;
async function tick() {
  const active = getActivePortal();
  if (!active) return;
  if (ticking) { dirtyDuringTick = true; return; } // guard against overlapping ticks (prevents UI freeze on long sessions)
  if (typeof navigator !== "undefined" && !navigator.onLine) { setState("offline"); return; }
  ticking = true;
  setState("syncing");
  try {
    await pushPortal(active);
    await pullPortals([active]);
    setState("online");
    window.dispatchEvent(new Event("sync-applied"));
  } catch (e: any) {
    console.warn("[sync] tick error", e);
    setState("error", e?.message ?? String(e));
  } finally {
    ticking = false;
  }
}


let timer: number | null = null;
let realtimeChannel: ReturnType<typeof supabase.channel> | null = null;

function setupRealtime(portal: PortalId) {
  try {
    if (realtimeChannel) { supabase.removeChannel(realtimeChannel); realtimeChannel = null; }
    realtimeChannel = supabase
      .channel(`portal-${portal}`)
      .on("postgres_changes",
        { event: "*", schema: "public", table: "portal_data", filter: `portal_id=eq.${portal}` },
        () => { void tick(); })
      .on("postgres_changes",
        { event: "*", schema: "public", table: "portal_passwords" },
        () => { void preloadPortalPasswordsFromCloud(); })
      .on("postgres_changes",
        { event: "*", schema: "public", table: "portal_messages" },
        () => { window.dispatchEvent(new Event("portal-messages-changed")); })
      .subscribe();
  } catch (e) { console.warn("[sync] realtime setup failed", e); }
}

export function startSync() {
  if (typeof window === "undefined") return;
  if (timer != null) return;
  // Preload portal passwords from the cloud into localStorage immediately
  // so the PIN prompt / passwords panel never falls back to the default
  // just because this device hasn't cached the latest value yet.
  void preloadPortalPasswordsFromCloud();
  const run = () => { void tick(); };
  const onPortal = () => {
    const p = getActivePortal();
    if (p) setupRealtime(p);
    run();
  };
  onPortal();
  // Realtime events may not arrive under row-level security, so also pull
  // every 12s while online and the page is visible.
  timer = window.setInterval(() => {
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    run();
  }, 12000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") run(); });
  window.addEventListener("online", () => { void preloadPortalPasswordsFromCloud(); run(); });
  window.addEventListener("offline", () => setState("offline"));
  window.addEventListener("portal-change", onPortal);
  // Refresh passwords + data whenever the tab regains focus
  window.addEventListener("focus", () => { void preloadPortalPasswordsFromCloud(); run(); });
  // Near-instant push when local data changes
  let debounce: number | null = null;
  window.addEventListener("local-data-changed", () => {
    if (debounce != null) window.clearTimeout(debounce);
    debounce = window.setTimeout(() => { void tick().then(() => { if (dirtyDuringTick) { dirtyDuringTick = false; void tick(); } }); }, 400);
  });
}

export async function syncNow() { await tick(); }

/** Push + pull every stage portal, not just the active one. */
export async function syncAllNow(): Promise<void> {
  if (typeof navigator !== "undefined" && !navigator.onLine) { setState("offline"); return; }
  setState("syncing");
  try {
    for (const p of STAGE_PORTALS) {
      await pushPortal(p, masterDb());
      await pullPortals([p], masterDb());
    }
    setState("online");
    window.dispatchEvent(new Event("sync-applied"));
  } catch (e: any) {
    setState("error", e?.message ?? String(e));
    throw e;
  }
}
