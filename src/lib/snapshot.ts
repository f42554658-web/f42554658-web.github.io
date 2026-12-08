import { collectBackup } from "./backup";

/**
 * A copy of the app's data kept in IndexedDB, outside localStorage.
 * localStorage is what a "clear site data" wipes first, and what a full disk refuses to write;
 * the snapshot is there so he can get his library back with one tap instead of losing it.
 */
const DB = "studley-snap";
const STORE = "snap";
const KEY = "latest";
const MIN_GAP = 30 * 60 * 1000;
const DISMISS_KEY = "studley.snapDismissed";

export type Snapshot = { at: number; data: Record<string, string> };

function open(): Promise<IDBDatabase> {
  return new Promise((ok, bad) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => bad(r.error);
  });
}

async function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
  return new Promise((ok, bad) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => ok(req.result as T);
    req.onerror = () => bad(req.error);
  });
}

export async function readSnapshot(): Promise<Snapshot | null> {
  try {
    return (await idb<Snapshot | undefined>("readonly", (s) => s.get(KEY))) ?? null;
  } catch {
    return null;
  }
}

/** Called from the app shell; cheap, and never runs more than once every half hour. */
export async function keepSnapshot(force = false): Promise<"kept" | "recent" | "empty"> {
  try {
    const prev = await readSnapshot();
    if (!force && prev && Date.now() - prev.at < MIN_GAP) return "recent";
    const b = collectBackup();
    if (!Object.keys(b.data).length) return "empty";
    await idb<void>("readwrite", (s) => s.put({ at: Date.now(), data: b.data }, KEY));
    return "kept";
  } catch {
    return "empty";
  }
}

export async function restoreSnapshot(s: Snapshot): Promise<number> {
  let n = 0;
  for (const [k, v] of Object.entries(s.data)) {
    if (!k.startsWith("studley.") || typeof v !== "string") continue;
    localStorage.setItem(k, v);
    n++;
  }
  window.dispatchEvent(new CustomEvent("studley-store", { detail: "studley.docs" }));
  return n;
}

function hasDocs(data: Record<string, string>) {
  const raw = data["studley.docs"];
  if (!raw) return false;
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) && v.length > 0;
  } catch {
    return false;
  }
}

/**
 * A snapshot worth offering back: it holds files and the browser currently holds none.
 * Returns null when there is nothing to restore or he already said no to this one.
 */
export async function snapshotToOffer(): Promise<Snapshot | null> {
  try {
    if (hasDocs(collectBackup().data)) return null;
    const s = await readSnapshot();
    if (!s || !hasDocs(s.data)) return null;
    const dismissed = Number(localStorage.getItem(DISMISS_KEY) ?? 0);
    return dismissed >= s.at ? null : s;
  } catch {
    return null;
  }
}

export function dismissSnapshot(at: number) {
  try {
    localStorage.setItem(DISMISS_KEY, String(at));
  } catch {
    /* ignore */
  }
}
