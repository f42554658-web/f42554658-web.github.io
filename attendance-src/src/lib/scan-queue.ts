// Offline-first queue for QR scans.
// Any scan that can't be committed right away (storage error, no network while
// resolving, portal switch, tab closed mid-write) is parked in localStorage and
// retried automatically (on interval / when back online) or manually.
import { parseQrPayload } from "./qr";
import { addScan, getStudent, upsertStudent } from "./db";
import { getActivePortal } from "./portals";

export interface QueuedScan {
  id: string;
  sessionId: string;
  text: string;
  kind: "students" | "servants";
  enqueuedAt: number;
  attempts: number;
  lastError: string | null;
}

const KEY = (p: string) => `scan_queue_${p}`;

const subs = new Set<(items: QueuedScan[]) => void>();

function read(): QueuedScan[] {
  const p = getActivePortal();
  if (!p || typeof localStorage === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(KEY(p)) || "[]") as QueuedScan[];
  } catch {
    return [];
  }
}

function write(items: QueuedScan[]) {
  const p = getActivePortal();
  if (!p || typeof localStorage === "undefined") return;
  localStorage.setItem(KEY(p), JSON.stringify(items));
  subs.forEach((f) => f([...items]));
}

export function listQueuedScans(): QueuedScan[] {
  return read();
}

export function subscribeScanQueue(fn: (items: QueuedScan[]) => void) {
  subs.add(fn);
  fn(read());
  return () => {
    subs.delete(fn);
  };
}

export function enqueueScan(
  sessionId: string,
  text: string,
  kind: "students" | "servants",
  error?: string,
) {
  const items = read();
  items.push({
    id: crypto.randomUUID(),
    sessionId,
    text,
    kind,
    enqueuedAt: Date.now(),
    attempts: 0,
    lastError: error ?? null,
  });
  write(items);
}

export function clearScanQueue() {
  write([]);
}

/** Commit one decoded QR payload straight into local storage. */
export async function commitScan(
  sessionId: string,
  text: string,
  kind: "students" | "servants",
): Promise<{ name: string; stage: string; duplicate: boolean }> {
  const parsed = parseQrPayload(text);
  if (!parsed) throw new Error("INVALID_QR");
  if (kind === "students") {
    const existing = await getStudent(parsed.id);
    if (!existing) await upsertStudent({ ...parsed, createdAt: Date.now() } as any);
  }
  const res = await addScan(sessionId, parsed, kind);
  return { name: parsed.name, stage: parsed.stage, duplicate: res.duplicate };
}

let flushing = false;

export interface FlushResult {
  processed: number;
  failed: number;
  remaining: number;
}

/** Retry every queued scan. Invalid payloads are dropped (they can never succeed). */
export async function flushScanQueue(): Promise<FlushResult> {
  if (flushing) return { processed: 0, failed: 0, remaining: read().length };
  flushing = true;
  try {
    let items = read();
    if (!items.length) return { processed: 0, failed: 0, remaining: 0 };
    const keep: QueuedScan[] = [];
    let processed = 0;
    let failed = 0;
    for (const item of items) {
      try {
        await commitScan(item.sessionId, item.text, item.kind);
        processed++;
      } catch (e: any) {
        const msg = e?.message ?? String(e);
        if (msg === "INVALID_QR") {
          processed++; // unrecoverable: drop it instead of retrying forever
          continue;
        }
        failed++;
        keep.push({ ...item, attempts: item.attempts + 1, lastError: msg });
      }
    }
    write(keep);
    if (processed > 0) {
      window.dispatchEvent(new Event("local-data-changed"));
      window.dispatchEvent(new Event("scan-queue-flushed"));
    }
    return { processed, failed, remaining: keep.length };
  } finally {
    flushing = false;
  }
}

let started = false;

/** Auto-retry: every 15s, when the tab regains focus, and when back online. */
export function startScanQueueRetry() {
  if (started || typeof window === "undefined") return;
  started = true;
  const run = () => {
    void flushScanQueue();
  };
  window.setInterval(run, 15000);
  window.addEventListener("online", run);
  window.addEventListener("focus", run);
  run();
}
