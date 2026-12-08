// Backup / Restore — JSON with smart merge (last-write-wins by updatedAt).
import {
  getDB,
  type Student, type Session, type Scan, type Archive,
  type Servant, type Activity, type ActivityScan, type VisitLog, type RewardsCycle,
} from "./db";

export interface Backup {
  version: 3;
  exportedAt: number;
  students: Student[];
  servants: Servant[];
  sessions: Session[];
  scans: Scan[];
  activities: Activity[];
  activityScans: ActivityScan[];
  visitLog: VisitLog[];
  rewardsCycles: RewardsCycle[];
  archives: Archive[];
}

export async function exportBackup(): Promise<Backup> {
  const db = await getDB();
  return {
    version: 3,
    exportedAt: Date.now(),
    students: await db.getAll("students"),
    servants: await db.getAll("servants"),
    sessions: await db.getAll("sessions"),
    scans: await db.getAll("scans"),
    activities: await db.getAll("activities"),
    activityScans: await db.getAll("activityScans"),
    visitLog: await db.getAll("visitLog"),
    rewardsCycles: await db.getAll("rewardsCycles"),
    archives: await db.getAll("archives"),
  };
}

export function downloadBackup(b: Backup) {
  const blob = new Blob([JSON.stringify(b, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const date = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `attendance-backup-${date}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function newer<T extends { updatedAt?: number }>(a: T | undefined, b: T): T {
  if (!a) return b;
  return (b.updatedAt ?? 0) >= (a.updatedAt ?? 0) ? b : a;
}

export async function importBackupMerge(b: Partial<Backup>) {
  const db = await getDB();
  const tx = db.transaction(
    ["students", "servants", "sessions", "scans", "activities", "activityScans", "visitLog", "rewardsCycles", "archives"],
    "readwrite",
  );
  for (const s of b.students ?? []) {
    const cur = await tx.objectStore("students").get(s.id);
    await tx.objectStore("students").put(newer(cur, s));
  }
  for (const s of b.servants ?? []) {
    const cur = await tx.objectStore("servants").get(s.id);
    await tx.objectStore("servants").put(newer(cur, s));
  }
  for (const s of b.sessions ?? []) {
    const cur = await tx.objectStore("sessions").get(s.id);
    await tx.objectStore("sessions").put(newer(cur, s));
  }
  for (const s of b.scans ?? []) {
    const cur = await tx.objectStore("scans").get(s.id);
    await tx.objectStore("scans").put(newer(cur, s));
  }
  for (const s of b.activities ?? []) {
    const cur = await tx.objectStore("activities").get(s.id);
    await tx.objectStore("activities").put(newer(cur, s));
  }
  for (const s of b.activityScans ?? []) {
    const cur = await tx.objectStore("activityScans").get(s.id);
    await tx.objectStore("activityScans").put(newer(cur, s));
  }
  for (const s of b.visitLog ?? []) {
    const cur = await tx.objectStore("visitLog").get(s.id);
    if (!cur) await tx.objectStore("visitLog").put(s);
  }
  for (const s of b.rewardsCycles ?? []) {
    const cur = await tx.objectStore("rewardsCycles").get(s.id);
    if (!cur) await tx.objectStore("rewardsCycles").put(s);
  }
  for (const a of b.archives ?? []) {
    const cur = await tx.objectStore("archives").get(a.id);
    if (!cur || (a.createdAt ?? 0) > (cur.createdAt ?? 0)) {
      await tx.objectStore("archives").put(a);
    }
  }
  await tx.done;
}
