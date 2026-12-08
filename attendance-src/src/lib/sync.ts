// Cloud sync engine for portal data.
// Push local changes + pull remote changes on interval and via realtime.
// Per-portal: each portal's data is isolated on the server too.
import { supabase } from "@/integrations/supabase/client";
import {
  getActivePortal, portalOfStage, STAGE_PORTALS,
  preloadPortalPasswordsFromCloud, getMasterPassword, getPortalPassword, type PortalId,
} from "./portals";

import { getDB } from "./db";
import { portalDb, portalDbWith, masterDb, currentPortalPassword } from "./portal-client";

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

const STORES = ["students", "servants", "sessions", "scans", "activities", "activityScans", "visitLog", "rewardsCycles", "archives"] as const;
type StoreName = (typeof STORES)[number];

const TOMB_KEY = (p: string) => `sync_tomb_${p}`;
const PUSH_KEY = (p: string) => `sync_push_${p}`;
const PULL_KEY = (p: string) => `sync_pull_${p}`;

interface Tombstone { store: StoreName; id: string; at: number; portalId: string }

// ---- Durable outbox -------------------------------------------------------
// The old push used a timestamp cursor, so a device whose clock ran behind
// could never push what it wrote. Now every local write marks its record
// pending, and the mark is cleared only after the cloud accepted it.
// True while records are being written from the cloud into IndexedDB, so those
// writes are not marked pending (otherwise every pull would echo back a push).
let applyingRemote = false;
/** True while rows are being written because the cloud sent them. */
export function isApplyingRemote() { return applyingRemote; }

// A session close is its own immutable record. It lives in its own row so that
// a device still holding the session open can never erase it by pushing.
const CLOSES_KEY = (p: string) => `session_closes_${p}`;
export const SESSION_CLOSES_STORE = "sessionCloses";

function readCloses(portal: string): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(CLOSES_KEY(portal)) || "{}") as Record<string, number>; } catch { return {}; }
}

export function sessionCloseMap(portal?: string | null): Record<string, number> {
  const p = portal ?? getActivePortal();
  return p ? readCloses(p) : {};
}

export function recordSessionClose(portal: string, sessionId: string, endedAt: number) {
  if (!portal || !sessionId || !endedAt) return;
  const map = readCloses(portal);
  const prev = Number(map[sessionId] ?? 0);
  map[sessionId] = prev ? Math.min(prev, endedAt) : endedAt;
  localStorage.setItem(CLOSES_KEY(portal), JSON.stringify(map));
}

const OUTBOX_KEY = (p: string) => `sync_outbox_v2_${p}`;
const OUTBOX_READY = "sync_outbox_v2_ready";

interface OutboxEntry { store: StoreName; id: string }

function readOutbox(portal: string): OutboxEntry[] {
  try { return JSON.parse(localStorage.getItem(OUTBOX_KEY(portal)) || "[]") as OutboxEntry[]; } catch { return []; }
}
function writeOutbox(portal: string, items: OutboxEntry[]) {
  localStorage.setItem(OUTBOX_KEY(portal), JSON.stringify(items));
}

/** Mark one record as pending for the cloud. Called from every local write. */
export function markDirty(store: string, id: string, portalId?: string | null) {
  if (typeof localStorage === "undefined" || !id) return;
  // A row written here because the cloud sent it is not a local change. Without
  // this guard every pulled row queued itself straight back for push, so the
  // pending count could never reach zero.
  if (applyingRemote) return;
  const portal = portalId || getActivePortal();
  if (!portal) return;
  const items = readOutbox(portal);
  if (items.some((x) => x.store === store && x.id === id)) return;
  items.push({ store: store as StoreName, id });
  writeOutbox(portal, items);
}

function clearDirty(portal: string, done: OutboxEntry[]) {
  if (!done.length) return;
  const drop = new Set(done.map((e) => `${e.store}|${e.id}`));
  writeOutbox(portal, readOutbox(portal).filter((e) => !drop.has(`${e.store}|${e.id}`)));
}

export function pendingCount(portal?: string | null): number {
  const p = portal ?? getActivePortal();
  return p ? readOutbox(p).length : 0;
}

export interface PendingItem { store: string; id: string; label: string; ageMs: number; otherPortal: boolean }

/** What is actually waiting to be sent: the record's own name and how long it
 *  has been waiting, so a count is never a dead end. */
export async function pendingItems(portal?: string | null, limit = 5): Promise<PendingItem[]> {
  const p = portal ?? getActivePortal();
  if (!p) return [];
  const out = readOutbox(p);
  if (!out.length) return [];
  const db = await getDB();
  const now = Date.now();
  const items: PendingItem[] = [];
  for (const e of out.slice(0, limit)) {
    let rec: any;
    try { rec = await db.get(e.store as any, e.id); } catch { rec = undefined; }
    const label = String(rec?.name || rec?.title || rec?.code || e.id);
    const at = Number(rec?.updatedAt ?? rec?.createdAt ?? 0);
    items.push({ store: e.store, id: e.id, label, ageMs: at ? Math.max(0, now - at) : -1,
      otherPortal: !!rec?.portalId && rec.portalId !== p });
  }
  return items;
}

/** First run after the upgrade: treat everything already on the device as
 * pending once, so nothing written under the old cursor is left behind. */
async function seedOutboxOnce() {
  if (typeof localStorage === "undefined") return;
  if (localStorage.getItem(OUTBOX_READY) === "1") return;
  const db = await getDB();
  for (const store of STORES) {
    const all = (await db.getAll(store as any)) as any[];
    for (const r of all) {
      if (r?.id) markDirty(store, String(r.id), r.portalId ?? portalOfStage(r.stage, r.level));
    }
  }
  localStorage.setItem(OUTBOX_READY, "1");
}

export function enqueueTombstone(store: StoreName, id: string, portalId?: string | null) {
  const pid = portalId ?? getActivePortal();
  if (!pid) return;
  const list: Tombstone[] = JSON.parse(localStorage.getItem(TOMB_KEY(pid)) || "[]");
  list.push({ store, id, at: Date.now(), portalId: pid });
  localStorage.setItem(TOMB_KEY(pid), JSON.stringify(list));
  // A delete outranks a queued write for the same record: drop it so the record
  // cannot be pushed back into the cloud after the user removed it.
  const key = `${store}|${id}`;
  writeOutbox(pid, readOutbox(pid).filter((e) => `${e.store}|${e.id}` !== key));
}


async function pushPortal(
  portal: PortalId,
  client: DataClient = portalDb(),
  password: () => string | null = () => currentPortalPassword() ?? getMasterPassword(),
): Promise<number> {
  const db = await getDB();
  // The database refuses every write that arrives without the portal password
  // header, and the refusal is invisible on the device. Never flush without one.
  if (!password()) return 0;
  const outbox = readOutbox(portal);
  const tomb: Tombstone[] = JSON.parse(localStorage.getItem(TOMB_KEY(portal)) || "[]");
  const tombMap = new Map(tomb.map((t) => [`${t.store}|${t.id}`, t] as const));
  const rows: any[] = [];
  const done: OutboxEntry[] = [];
  for (const entry of outbox) {
    let rec: any;
    try { rec = await db.get(entry.store as any, entry.id); } catch { rec = undefined; }
    if (!rec) { done.push(entry); continue; }
    const key = `${entry.store}|${entry.id}`;
    const dead = tombMap.get(key);
    if (dead) {
      // Still deleted: drop the stale write. Only a record touched after the
      // delete is a deliberate re-creation and may win.
      if (Number(rec.updatedAt ?? rec.createdAt ?? 0) <= dead.at) { done.push(entry); continue; }
      tombMap.delete(key);
    }
    const eff = rec.portalId ?? portalOfStage(rec.stage, rec.level) ?? portal;
    if (eff !== portal) {
      // Hand the entry to the queue of the portal it actually belongs to.
      // Leaving it here meant it was skipped on every push and never cleared.
      markDirty(entry.store, entry.id, eff);
      done.push(entry);
      continue;
    }
    const payload = { ...rec, portalId: eff };
    rows.push({
      portal_id: portal,
      store: entry.store,
      record_id: rec.id ?? entry.id,
      payload,
      // updated_at is NOT NULL with no default; always send a number.
      updated_at: Number(rec.updatedAt ?? rec.createdAt ?? Date.now()),
      deleted: false,
    });
    if (!rec.portalId) await db.put(entry.store as any, payload);
    done.push(entry);
  }
  // The close record is written once and never overwritten by an open session.
  const closes = readCloses(portal);
  for (const r of rows.slice()) {
    if (r.store !== "sessions") continue;
    const sid = r.record_id;
    const mapped = Number(closes[sid] ?? 0);
    const touchedAfter = mapped && Number(r.payload?.updatedAt ?? 0) > mapped;
    const closedAt = Number(r.payload?.endedAt ?? 0) || (touchedAfter ? 0 : mapped);
    if (!closedAt) continue;
    recordSessionClose(portal, sid, closedAt);
    r.payload.endedAt = r.payload.endedAt ?? closedAt;
    rows.push({
      portal_id: portal,
      store: SESSION_CLOSES_STORE,
      record_id: sid,
      payload: { id: sid, endedAt: closedAt, portalId: portal, updatedAt: closedAt },
      updated_at: closedAt,
      deleted: false,
    });
  }
  // A session closed elsewhere must not be reopened by this device's stale copy.
  const openSessions = rows.filter((r) => r.store === "sessions" && !r.payload?.endedAt);
  if (openSessions.length) {
    try {
      const { data } = await client
        .from("portal_data")
        .select("record_id,payload")
        .eq("portal_id", portal)
        .eq("store", "sessions")
        .in("record_id", openSessions.map((r) => r.record_id));
      for (const c of (data ?? []) as any[]) {
        const cloudEnd = c?.payload?.endedAt;
        if (!cloudEnd) continue;
        const row = openSessions.find((r) => r.record_id === c.record_id);
        if (!row) continue;
        row.payload.endedAt = cloudEnd;
        row.updated_at = Math.max(row.updated_at, Number(c.payload?.updatedAt ?? 0));
        await db.put("sessions", row.payload);
      }
    } catch (e) { console.warn("[sync] close check failed", e); }
  }
  for (const t of tombMap.values()) {
    rows.push({ portal_id: portal, store: t.store, record_id: t.id, payload: {}, updated_at: t.at, deleted: true });
  }
  if (rows.length) {
    lastPushAt = Date.now();
    const { error } = await client.from("portal_data").upsert(rows, { onConflict: "portal_id,store,record_id" });
    if (error) throw new Error(error.message);
    // A tombstone that was accepted is finished. Keeping it meant every cycle
    // re-sent every delete this device ever made, which kept the cloud row
    // changing, which fed the sync loop once a second for ever.
    // Retire the queue entries for everything the cloud just accepted, even if a
    // write during the push re-queued the same record: it is saved either way,
    // and a queue that never empties is worse than one extra push later.
    const pushed = new Set(rows.filter((r) => !r.deleted).map((r) => `${r.store}|${r.record_id}`));
    if (pushed.size) writeOutbox(portal, readOutbox(portal).filter((e) => !pushed.has(`${e.store}|${e.id}`)));
    const sent = new Set(rows.filter((r) => r.deleted).map((r) => `${r.store}|${r.record_id}`));
    const keep = [...tombMap.values()].filter((t) => !sent.has(`${t.store}|${t.id}`));
    localStorage.setItem(TOMB_KEY(portal), JSON.stringify(keep));
  }
  return rows.length;
}

async function pullPortals(portals: PortalId[], client: DataClient = portalDb()): Promise<number> {
  const db = await getDB();
  const prevRemote = applyingRemote;
  applyingRemote = true;
  try {
  let total = 0;
  for (const portal of portals) {
    const stored = localStorage.getItem(PULL_KEY(portal)) || "1970-01-01T00:00:00Z";
    // Rewind a few minutes: another device can write a row whose
    // server_updated_at is earlier than one this device already pulled (two
    // devices pushing at once, a slow commit), and a strict cursor would skip
    // that row for good. Re-applying rows is idempotent.
    const cursor = stored === "1970-01-01T00:00:00Z"
      ? stored
      : new Date(new Date(stored).getTime() - 5 * 60 * 1000).toISOString();
    const { data, error } = await client
      .from("portal_data")
      .select("*")
      .eq("portal_id", portal)
      .gt("server_updated_at", cursor)
      .order("server_updated_at", { ascending: true })
      .limit(1000);
    if (error) throw new Error(error.message);
    if (!data || !data.length) continue;
    // One index read for the whole page instead of one per scan row.
    const scansBySession = new Map<string, any[]>();
    if (data.some((r: any) => r.store === "scans" && !r.deleted)) {
      for (const sc of (await db.getAll("scans")) as any[]) {
        if (!sc?.sessionId) continue;
        const list = scansBySession.get(sc.sessionId) ?? [];
        list.push(sc);
        scansBySession.set(sc.sessionId, list);
      }
    }
    for (const row of data) {
      const store = row.store as StoreName;
      try {
        if (store === SESSION_CLOSES_STORE) {
          if (!row.deleted) {
            const at = Number((row.payload as any)?.endedAt ?? 0);
            if (at) recordSessionClose(portal, row.record_id, at);
          }
          continue;
        }
        if (row.deleted) {
          await db.delete(store as any, row.record_id);
        } else {
          // One presence fact per child per session: if this device already has
          // the same child in the same session under another id, keep the
          // earliest scan and retire the duplicate instead of counting twice.
          if (store === "scans") {
            const payload: any = row.payload ?? {};
            const sessionId = payload.sessionId;
            const studentId = payload.studentId;
            if (sessionId && studentId) {
              const same = (scansBySession.get(sessionId) ?? [])
                .filter((s) => s.studentId === studentId && s.id !== row.record_id);
              if (same.length) {
                const other = same[0];
                const keepLocal = Number(other.scannedAt ?? 0) <= Number(payload.scannedAt ?? 0);
                if (keepLocal) {
                  enqueueTombstone("scans", row.record_id, portal);
                  continue;
                }
                await db.delete("scans", other.id);
                enqueueTombstone("scans", other.id, portal);
              }
            }
          }
          // A closed session stays closed: a device that still holds it open must
          // not reopen it by pushing its stale copy, so keep the closed state here.
          if (store === "sessions") {
            const mine: any = await db.get("sessions", row.record_id);
            const incoming: any = row.payload ?? {};
            if (mine?.endedAt && !incoming.endedAt) {
              const prev = applyingRemote;
              applyingRemote = false;
              markDirty("sessions", row.record_id, portal);
              applyingRemote = prev;
              continue;
            }
          }
          // A recorded close outranks any open copy of the session.
          if (store === "sessions") {
            const closedAt = Number(readCloses(portal)[row.record_id] ?? 0);
            const p2: any = row.payload ?? {};
            // A reopen carries a newer updatedAt than the close and wins over it.
            if (closedAt && Number(p2.updatedAt ?? 0) <= closedAt) {
              row.payload = { ...p2, endedAt: Math.min(Number(p2.endedAt ?? closedAt), closedAt) };
            }
          }
          // Skip if local is newer (last-writer-wins by client updated_at), and
          // skip rows this device already holds at the same version: re-writing
          // them on every pull was most of a seven-second cycle.
          const local: any = await db.get(store as any, row.record_id);
          const p3s: any = row.payload ?? {};
          const localUpd = Number(local?.updatedAt ?? local?.createdAt ?? 0);
          const rowStamp = Number(p3s.updatedAt ?? p3s.createdAt ?? row.updated_at);
          if (localUpd > rowStamp) continue;
          const p3: any = row.payload ?? {};
          const closeFix = store === "sessions" && Number(p3.endedAt ?? 0) !== Number(local?.endedAt ?? 0);
          if (local && localUpd === rowStamp && !closeFix) { total++; continue; }
          await db.put(store as any, { ...p3, portalId: portal });
        }
        total++;
      } catch (e) {
        console.warn("[sync] apply row failed", row, e);
      }
    }
    localStorage.setItem(PULL_KEY(portal), data[data.length - 1].server_updated_at);
  }
  return total;
  } finally {
    applyingRemote = prevRemote;
  }
}

let ticking = false;
let dirtyDuringTick = false;
// When this device pushes, the realtime channel echoes its own writes back.
// Ignoring events right after a push stops the app from syncing in a loop
// with itself, which is what kept the indicator amber.
let lastPushAt = 0;
async function tick() {
  const active = getActivePortal();
  if (!active) return;
  if (ticking) { dirtyDuringTick = true; return; } // guard against overlapping ticks (prevents UI freeze on long sessions)
  if (typeof navigator !== "undefined" && !navigator.onLine) { setState("offline"); return; }
  ticking = true;
  setState("syncing");
  let watchdogTimer: ReturnType<typeof setTimeout> | undefined;
  const watchdog = new Promise<never>((_, reject) => {
    watchdogTimer = setTimeout(() => reject(new Error("توقفت المزامنة — اضغط لإعادة المحاولة")), 25000);
  });
  watchdog.catch(() => { /* the race below reports it */ });
  try {
    await Promise.race([pushPortal(active), watchdog]);
    const applied = await Promise.race([pullPortals([active]), watchdog]);
    lastPushAt = Date.now();
    setState("online");
    // Only tell the app something arrived when something actually did. Firing
    // this on every empty pull made listeners write rows, which woke the sync
    // again, which pulled again: a loop with nothing to sync.
    if (applied) window.dispatchEvent(new Event("sync-applied"));
  } catch (e: any) {
    console.warn("[sync] tick error", e);
    setState("error", e?.message ?? String(e));
  } finally {
    if (watchdogTimer) clearTimeout(watchdogTimer);
    ticking = false;
  }
}


let timer: number | null = null;
let started = false;
let realtimeDebounce: number | null = null;
let realtimeChannel: ReturnType<typeof supabase.channel> | null = null;

function setupRealtime(portal: PortalId) {
  try {
    if (realtimeChannel) { supabase.removeChannel(realtimeChannel); realtimeChannel = null; }
    realtimeChannel = supabase
      .channel(`portal-${portal}`)
      .on("postgres_changes",
        { event: "*", schema: "public", table: "portal_data", filter: `portal_id=eq.${portal}` },
        () => {
          if (Date.now() - lastPushAt < 3000) return; // our own write echoing back
          if (realtimeDebounce != null) window.clearTimeout(realtimeDebounce);
          realtimeDebounce = window.setTimeout(() => { realtimeDebounce = null; void tick(); }, 900);
        })
      .on("postgres_changes",
        { event: "*", schema: "public", table: "portal_passwords" },
        () => { void preloadPortalPasswordsFromCloud(); })
      .on("postgres_changes",
        { event: "*", schema: "public", table: "portal_messages" },
        () => { window.dispatchEvent(new Event("portal-messages-changed")); })
      .subscribe();
  } catch (e) { console.warn("[sync] realtime setup failed", e); }
}

/** A cycle is worth running often only while something is waiting. With an
 *  empty queue the app checks once a minute, which keeps a phone that sits open
 *  for two hours from waking the radio every twelve seconds. */
function cadenceMs() { return pendingCount() > 0 ? 5000 : 60000; }

export function startSync() {
  if (typeof window === "undefined") return;
  if (started) return;
  started = true;
  // Preload portal passwords from the cloud into localStorage immediately
  // so the PIN prompt / passwords panel never falls back to the default
  // just because this device hasn't cached the latest value yet.
  void preloadPortalPasswordsFromCloud();
  const run = () => tick();
  const onPortal = () => {
    const p = getActivePortal();
    if (p) setupRealtime(p);
    void run().then(schedule, schedule);
  };
  void seedOutboxOnce().then(run).catch(() => run());
  onPortal();
  // Realtime events may not arrive under row-level security, so also poll on a
  // cadence that depends on whether anything is waiting.
  function schedule() {
    if (timer != null) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") { schedule(); return; }
      if (typeof navigator !== "undefined" && !navigator.onLine) { schedule(); return; }
      run().then(schedule, schedule);
    }, cadenceMs());
  }
  schedule();
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void run().then(schedule, schedule); });
  window.addEventListener("online", () => { void preloadPortalPasswordsFromCloud(); void run().then(schedule, schedule); });
  window.addEventListener("offline", () => setState("offline"));
  window.addEventListener("portal-change", onPortal);
  // Refresh passwords + data whenever the tab regains focus
  window.addEventListener("focus", () => { void preloadPortalPasswordsFromCloud(); void run().then(schedule, schedule); });
  // Near-instant push when local data changes
  let debounce: number | null = null;
  window.addEventListener("local-data-changed", () => {
    // Rows written while a pull is being applied are the cloud's doing, not the
    // user's. Reacting to them made the app sync again 400ms later, for ever.
    if (applyingRemote) return;
    if (debounce != null) window.clearTimeout(debounce);
    debounce = window.setTimeout(() => {
      void tick().then(() => {
        if (dirtyDuringTick) { dirtyDuringTick = false; void tick().then(schedule, schedule); return; }
        schedule();
      }, schedule);
    }, 400);
  });
}

export async function syncNow() { await tick(); }

/** Push + pull every stage portal, not just the active one. */
export async function syncAllNow(): Promise<void> {
  if (typeof navigator !== "undefined" && !navigator.onLine) { setState("offline"); return; }
  setState("syncing");
  try {
    const master = getMasterPassword();
    let applied = 0;
    for (const p of STAGE_PORTALS) {
      const pw = master || getPortalPassword(p);
      if (!pw) continue;
      const client = master ? masterDb() : portalDbWith(p, () => getPortalPassword(p));
      await pushPortal(p, client, () => pw);
      applied += await pullPortals([p], client);
    }
    setState("online");
    if (applied) window.dispatchEvent(new Event("sync-applied"));
  } catch (e: any) {
    setState("error", e?.message ?? String(e));
    throw e;
  }
}
