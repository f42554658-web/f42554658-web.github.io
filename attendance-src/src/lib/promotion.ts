import { masterDb } from "./portal-client";
import { PROMOTION_TREE, type PortalId } from "@/lib/portals";

export type Row = { portal_id: string; store: string; record_id: string; payload: any; updated_at: number; deleted: boolean };
export type Move = { row: Row; name: string; fromGrade: number | null; toLabel: string | null; toPortal: string; split: boolean };

const WORDS: [RegExp, number][] = [
  [/kg\s*1|أولى حضانة|اولى حضانة/i, 1], [/kg\s*2|ثانية حضانة|تانية حضانة/i, 2],
  [/سادس|six|6/i, 6], [/خامس|5/i, 5], [/رابع|4/i, 4],
  [/ثالث|تالت|3/i, 3], [/ثاني|تاني|2/i, 2], [/أول|اول|1/i, 1],
];
export function gradeOf(s: any): number | null {
  const t = `${s.level ?? ""} ${s.stage ?? ""}`;
  for (const [re, n] of WORDS) if (re.test(t)) return n;
  return null;
}

const db = () => masterDb().from("portal_data") as any;

export async function loadStudents(): Promise<Row[]> {
  const out: Row[] = [];
  const portals = Object.keys(PROMOTION_TREE);
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db().select("*").in("portal_id", portals).eq("store", "students").eq("deleted", false).range(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export function plan(rows: Row[]) {
  const moves: Move[] = [], unknown: Row[] = [];
  for (const row of rows) {
    const g = gradeOf(row.payload);
    const step = PROMOTION_TREE[row.portal_id]?.find((x) => x.fromGrade === g);
    if (!step) { unknown.push(row); continue; }
    moves.push({ row, name: row.payload.name, fromGrade: g, toLabel: step.toLabel, toPortal: step.toPortal ?? row.portal_id, split: !!step.toPortalGirls });
  }
  return { moves, unknown };
}

export function girlsPortal(from: string): PortalId | undefined {
  return PROMOTION_TREE[from]?.find((x) => x.toPortalGirls)?.toPortalGirls;
}

export async function saveBackup(rows: Row[]) {
  const id = `backup-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}`;
  const { error } = await db().upsert({ portal_id: "settings", store: "promotion_backups", record_id: id, payload: { at: Date.now(), rows }, updated_at: Date.now(), deleted: false }, { onConflict: "portal_id,store,record_id" });
  if (error) throw error;
  const blob = new Blob([JSON.stringify(rows, null, 1)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${id}.json`; a.click();
  localStorage.setItem("last_promotion_backup", id);
  return id;
}

export async function apply(moves: Move[], girls: Set<string>, onProgress: (n: number) => void) {
  let n = 0;
  for (const m of moves) {
    const now = Date.now();
    const target = girls.has(m.row.record_id) ? girlsPortal(m.row.portal_id) ?? m.toPortal : m.toPortal;
    const payload = { ...m.row.payload, level: m.toLabel ?? m.row.payload.level, portalId: target, updatedAt: now };
    if (target === "youth") payload.stage = "خدمة شباب";
    const { error } = await db().upsert({ portal_id: target, store: "students", record_id: m.row.record_id, payload, updated_at: now, deleted: false }, { onConflict: "portal_id,store,record_id" });
    if (error) throw error;
    if (target !== m.row.portal_id) {
      await db().update({ deleted: true, updated_at: now }).eq("portal_id", m.row.portal_id).eq("store", "students").eq("record_id", m.row.record_id);
    }
    onProgress(++n);
  }
}

export async function restoreLastBackup() {
  const id = localStorage.getItem("last_promotion_backup");
  if (!id) throw new Error("no backup");
  const { data, error } = await db().select("payload").eq("portal_id", "settings").eq("store", "promotion_backups").eq("record_id", id).maybeSingle();
  if (error || !data) throw error ?? new Error("missing");
  const rows: Row[] = data.payload.rows;
  const ids = rows.map((r) => r.record_id);
  const now = Date.now();
  for (let i = 0; i < ids.length; i += 200) {
    await db().update({ deleted: true, updated_at: now }).eq("store", "students").in("portal_id", [...Object.keys(PROMOTION_TREE), "youth"]).in("record_id", ids.slice(i, i + 200));
  }
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200).map((r) => ({ ...r, updated_at: now + 1, deleted: false }));
    const { error: e } = await db().upsert(chunk, { onConflict: "portal_id,store,record_id" });
    if (e) throw e;
  }
}
