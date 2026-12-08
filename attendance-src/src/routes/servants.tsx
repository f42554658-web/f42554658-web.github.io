import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import Papa from "papaparse";
import {
  Trash2, Upload, Plus, FileDown, Pencil, X, Play, StopCircle,
  Check, FileSpreadsheet, FileText,
} from "lucide-react";
import {
  listServants, upsertServant, upsertServants, deleteServant,
  createSession, endSession, listSessions, listScansForSession, addScan, removeScan,
  type Servant, type Session, type Scan,
} from "@/lib/db";
import { downloadServantsTemplate, downloadSessionExcel, backupSessionExcel } from "@/lib/excel";
import { generatePdf } from "@/lib/pdf-export";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/servants")({
  head: () => ({ meta: [{ title: "الخدام — إدارة الخدمة" }] }),
  component: ServantsPage,
});

type Form = {
  id: string; name: string; stage: string; phone: string; address: string;
  birthDate: string; role: string; notes: string;
};
const EMPTY: Form = { id: "", name: "", stage: "", phone: "", address: "", birthDate: "", role: "", notes: "" };

function pick(r: Record<string, unknown>, ...keys: string[]): string {
  for (const k of keys) {
    const v = r[k];
    if (v !== undefined && v !== null && String(v).trim() !== "") return String(v).trim();
  }
  return "";
}
function normalizeBirth(s: string): string {
  if (!s) return "";
  const n = Number(s);
  if (!isNaN(n) && n > 20000 && n < 60000) {
    const date = new Date(Math.round((n - 25569) * 86400 * 1000));
    return date.toISOString().slice(0, 10);
  }
  const d = new Date(s);
  if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return s;
}

function ServantsPage() {
  const { t } = useI18n();
  const [servants, setServants] = useState<Servant[]>([]);
  const [filter, setFilter] = useState("");
  const [form, setForm] = useState<Form>(EMPTY);
  const [editing, setEditing] = useState<Servant | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeSession, setActiveSession] = useState<Session | null>(null);
  const [scans, setScans] = useState<Scan[]>([]);
  const [pending, setPending] = useState<Set<string>>(new Set()); // pending check before confirm
  const [showNewSession, setShowNewSession] = useState(false);
  const [newSessionName, setNewSessionName] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  async function refresh() {
    setServants(await listServants());
    const all = await listSessions();
    const servantSessions = all.filter((s) => s.kind === "servants");
    setSessions(servantSessions);
    const active = servantSessions.find((s) => s.endedAt === null);
    setActiveSession(active ?? null);
    if (active) setScans(await listScansForSession(active.id));
    else setScans([]);
  }
  useEffect(() => { refresh(); }, []);
  // Re-render automatically when fresh data arrives from another device
  useEffect(() => {
    const h = () => { void refresh(); };
    window.addEventListener("sync-applied", h);
    return () => window.removeEventListener("sync-applied", h);
  }, []);

  async function handleFile(file: File) {
    const lower = file.name.toLowerCase();
    let rows: Array<Record<string, unknown>> = [];
    if (lower.endsWith(".csv")) {
      const text = await file.text();
      rows = Papa.parse<Record<string, unknown>>(text, { header: true, skipEmptyLines: true }).data;
    } else {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf);
      const ws = wb.Sheets[wb.SheetNames[0]];
      rows = XLSX.utils.sheet_to_json(ws);
    }
    const existing = await listServants();
    const existingMap = new Map(existing.map((s) => [s.id, s]));
    const normalized: Servant[] = [];
    for (const r of rows) {
      const id = pick(r, "id", "ID", "Id", "الرقم");
      const name = pick(r, "name", "Name", "الاسم");
      if (!id || !name) continue;
      const prev = existingMap.get(id);
      normalized.push({
        ...(prev || {}),
        id, name,
        stage: pick(r, "stage", "Stage", "المرحلة"),
        phone: pick(r, "phone", "Phone", "الهاتف"),
        address: pick(r, "address", "Address", "العنوان"),
        birthDate: normalizeBirth(pick(r, "birthDate", "birth", "Birth", "تاريخ الميلاد", "DOB", "dob")),
        role: pick(r, "role", "Role", "الدور"),
        createdAt: prev?.createdAt || Date.now(),
      });
    }
    if (!normalized.length) { toast.error(t("no_valid_rows")); return; }
    await upsertServants(normalized);
    await refresh();
    toast.success(`${t("imported_n")} ${normalized.length}`);
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!form.id.trim() || !form.name.trim()) { toast.error(t("id_name_req")); return; }
    await upsertServant({ ...form, createdAt: Date.now() });
    setForm(EMPTY);
    await refresh();
    toast.success(t("student_added"));
  }

  async function handleDeleteServant(id: string) {
    if (!confirm(t("delete") + "?")) return;
    await deleteServant(id);
    await refresh();
  }

  async function handleStartSession() {
    if (!newSessionName.trim()) { toast.error(t("session_name_req")); return; }
    await createSession(newSessionName.trim(), "", { kind: "servants" });
    setNewSessionName("");
    setShowNewSession(false);
    await refresh();
    toast.success(t("servants_session_started"));
  }
  async function handleEndSession() {
    if (!activeSession) return;
    if (!confirm(t("end_confirm"))) return;
    await endSession(activeSession.id);
    try {
      const ended = { ...activeSession, endedAt: Date.now() };
      backupSessionExcel(ended, scans, servants, sessions, scans);
      toast.success("تم إعداد تقرير الجلسة ورفعه تلقائيًا");
    } catch { /* ignore */ }
    setPending(new Set());
    await refresh();
    toast.success(t("session_ended"));
  }

  function togglePending(id: string) {
    const next = new Set(pending);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPending(next);
  }

  async function confirmPending() {
    if (!activeSession || pending.size === 0) return;
    const servantMap = new Map(servants.map((s) => [s.id, s]));
    for (const id of pending) {
      const s = servantMap.get(id);
      if (!s) continue;
      await addScan(activeSession.id, { id: s.id, name: s.name, stage: s.stage || "" }, "servants", true);
    }
    setScans(await listScansForSession(activeSession.id));
    setPending(new Set());
    toast.success(`${pending.size} ${t("confirm_attendance")}`);
  }

  async function unmark(id: string) {
    if (!activeSession) return;
    await removeScan(activeSession.id, id);
    setScans(await listScansForSession(activeSession.id));
  }

  async function exportSession(s: Session) {
    const sc = await listScansForSession(s.id);
    const allScans = sc;
    downloadSessionExcel(s, sc, servants, sessions, allScans);
    toast.success(t("excel_downloaded"));
  }

  async function exportSessionPdf(s: Session) {
    const sc = await listScansForSession(s.id);
    const presentIds = new Set(sc.map((x) => x.studentId));
    const present = servants.filter((v) => presentIds.has(v.id));
    const absent = servants.filter((v) => !presentIds.has(v.id));
    const pct = servants.length ? Math.round((present.length / servants.length) * 100) : 0;
    generatePdf(
      `جلسة خدام — ${s.name}`,
      `${new Date(s.startedAt).toLocaleString()} — حضور ${present.length}/${servants.length} (${pct}%)`,
      [
        {
          title: "الحضور",
          headers: ["#", "الاسم", "الرقم", "المرحلة", "الهاتف"],
          rows: present.map((v, i) => [i + 1, v.name, v.id, v.stage || "", v.phone || ""]),
        },
        {
          title: "الغياب",
          headers: ["#", "الاسم", "الرقم", "المرحلة", "الهاتف"],
          rows: absent.map((v, i) => [i + 1, v.name, v.id, v.stage || "", v.phone || ""]),
        },
      ],
      `servants-session-${new Date(s.startedAt).toISOString().slice(0, 10)}.pdf`,
    );
  }

  const filtered = useMemo(
    () => servants.filter((s) => {
      const q = filter.toLowerCase();
      return !q || [s.id, s.name, s.stage, s.role, s.phone].some((v) => v?.toLowerCase().includes(q));
    }),
    [servants, filter],
  );

  const presentIds = new Set(scans.map((s) => s.studentId));

  return (
    <div className="mx-auto max-w-xl space-y-5 px-4 pb-24 pt-16">
      <header>
        <h1 className="text-2xl font-bold">{t("servants_p")}</h1>
        <p className="text-sm text-muted-foreground">
          {servants.length} {t("servants_count")}
        </p>
      </header>

      {/* Active session */}
      {activeSession ? (
        <section className="space-y-3 rounded-2xl border border-primary/30 bg-primary/5 p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-primary">{t("active_session")}</p>
              <p className="text-lg font-bold">{activeSession.name}</p>
              <p className="text-xs text-muted-foreground">حضور: {scans.length} / {servants.length}</p>
            </div>
            <button onClick={handleEndSession} className="flex items-center gap-1 rounded-lg border border-destructive/30 px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/10">
              <StopCircle className="h-3.5 w-3.5" /> {t("end")}
            </button>
          </div>
          <p className="text-xs text-muted-foreground">{t("manual_attendance")}</p>
          <ul className="max-h-80 space-y-1 overflow-y-auto">
            {servants.map((v) => {
              const isPresent = presentIds.has(v.id);
              const isPending = pending.has(v.id);
              return (
                <li key={v.id} className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm ${isPresent ? "border-green-500/30 bg-green-500/10" : isPending ? "border-amber-500/30 bg-amber-500/5" : "border-border bg-background"}`}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{v.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{v.id} · {v.stage || "—"}</p>
                  </div>
                  {isPresent ? (
                    <button onClick={() => unmark(v.id)} className="flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs hover:bg-accent">
                      <Check className="h-3 w-3 text-green-600" /> حاضر
                    </button>
                  ) : (
                    <button onClick={() => togglePending(v.id)} className={`rounded-lg border px-2 py-1 text-xs ${isPending ? "border-amber-500 bg-amber-500/20" : "border-border"}`}>
                      {isPending ? "✓ مُحدد" : t("mark_present")}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {pending.size > 0 && (
            <button onClick={confirmPending} className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90">
              <Check className="h-4 w-4" /> {t("confirm_attendance")} ({pending.size})
            </button>
          )}
        </section>
      ) : (
        <section className="rounded-2xl border border-border bg-card p-4">
          {!showNewSession ? (
            <button onClick={() => setShowNewSession(true)} className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90">
              <Play className="h-4 w-4" /> {t("start_session")} (خدام)
            </button>
          ) : (
            <div className="space-y-2">
              <input
                value={newSessionName} onChange={(e) => setNewSessionName(e.target.value)}
                placeholder={t("session_name_ph")}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
              <div className="flex gap-2">
                <button onClick={() => { setShowNewSession(false); setNewSessionName(""); }} className="flex-1 rounded-lg border border-border px-3 py-2 text-sm">{t("cancel")}</button>
                <button onClick={handleStartSession} className="flex-1 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground">{t("start")}</button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Import / template */}
      <div className="space-y-2 rounded-2xl border border-border bg-card p-4">
        <p className="text-sm font-semibold">{t("import_servants_title")}</p>
        <div className="flex gap-2">
          <button onClick={() => fileRef.current?.click()} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:opacity-90">
            <Upload className="h-4 w-4" /> {t("import_file")}
          </button>
          <button onClick={downloadServantsTemplate} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-accent">
            <FileDown className="h-4 w-4" /> {t("template")}
          </button>
        </div>
        <input
          ref={fileRef} type="file" accept=".csv,.xlsx,.xls" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = ""; }}
        />
      </div>

      {/* Add manual */}
      <form onSubmit={handleAdd} className="space-y-2 rounded-2xl border border-border bg-card p-4">
        <p className="text-sm font-semibold">{t("add_manual")}</p>
        <div className="grid grid-cols-2 gap-2">
          <input placeholder={t("id")} value={form.id} onChange={(e) => setForm({ ...form, id: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input placeholder={t("name")} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input placeholder={t("stage_full")} value={form.stage} onChange={(e) => setForm({ ...form, stage: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input placeholder="الدور" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input placeholder={t("phone")} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input type="date" value={form.birthDate} onChange={(e) => setForm({ ...form, birthDate: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input placeholder={t("address")} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="col-span-2 rounded-lg border border-input bg-background px-3 py-2 text-sm" />
        </div>
        <button type="submit" className="flex w-full items-center justify-center gap-1 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:opacity-90">
          <Plus className="h-4 w-4" /> {t("add")}
        </button>
      </form>

      {/* List */}
      <input
        placeholder={t("search_ph")} value={filter} onChange={(e) => setFilter(e.target.value)}
        className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
      />
      <ul className="space-y-2">
        {filtered.length === 0 && (
          <li className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            {t("no_servants")}
          </li>
        )}
        {filtered.map((s) => (
          <li key={s.id} className="flex items-start justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{s.name}</p>
              <p className="truncate text-xs text-muted-foreground">
                {s.id} · {s.stage || "—"}{s.role ? ` · ${s.role}` : ""}
              </p>
              {s.phone && <p className="text-xs text-muted-foreground">📞 {s.phone}</p>}
              {s.birthDate && <p className="text-xs text-muted-foreground">🎂 {s.birthDate}</p>}
            </div>
            <div className="flex shrink-0 flex-col gap-1">
              <button onClick={() => setEditing(s)} className="rounded-lg p-2 text-muted-foreground hover:bg-accent" aria-label="Edit">
                <Pencil className="h-4 w-4" />
              </button>
              <button onClick={() => handleDeleteServant(s.id)} className="rounded-lg p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" aria-label="Delete">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </li>
        ))}
      </ul>

      {/* Sessions list with per-session export */}
      <section className="rounded-2xl border border-border bg-card">
        <div className="border-b border-border p-3">
          <h2 className="text-sm font-semibold">جلسات الخدام السابقة</h2>
        </div>
        <ul className="divide-y divide-border">
          {sessions.length === 0 && (
            <li className="p-6 text-center text-sm text-muted-foreground">{t("no_sessions")}</li>
          )}
          {sessions.filter((s) => s.endedAt !== null).map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-2 p-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{s.name}</p>
                <p className="text-xs text-muted-foreground">{new Date(s.startedAt).toLocaleString()}</p>
              </div>
              <button onClick={() => exportSession(s)} className="rounded-lg border border-border p-1.5 hover:bg-accent" aria-label="Excel">
                <FileSpreadsheet className="h-4 w-4" />
              </button>
              <button onClick={() => exportSessionPdf(s)} className="rounded-lg border border-border p-1.5 hover:bg-accent" aria-label="PDF">
                <FileText className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      </section>

      {editing && (
        <EditServantModal servant={editing} onClose={() => setEditing(null)} onSave={async (s) => { await upsertServant(s); setEditing(null); await refresh(); toast.success(t("saved")); }} />
      )}
    </div>
  );
}

function EditServantModal({
  servant, onClose, onSave,
}: { servant: Servant; onClose: () => void; onSave: (s: Servant) => void }) {
  const { t } = useI18n();
  const [s, setS] = useState<Servant>(servant);
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center" onClick={onClose}>
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-t-2xl bg-card p-5 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">{t("edit_person")}</h2>
          <button onClick={onClose} className="rounded-lg p-1 hover:bg-accent"><X className="h-5 w-5" /></button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <input value={s.id} disabled className="col-span-2 rounded-lg border border-input bg-muted px-3 py-2 text-sm" />
          <input placeholder={t("name")} value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} className="col-span-2 rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input placeholder={t("stage_full")} value={s.stage || ""} onChange={(e) => setS({ ...s, stage: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input placeholder="الدور" value={s.role || ""} onChange={(e) => setS({ ...s, role: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input placeholder={t("phone")} value={s.phone || ""} onChange={(e) => setS({ ...s, phone: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input type="date" value={s.birthDate || ""} onChange={(e) => setS({ ...s, birthDate: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input placeholder={t("address")} value={s.address || ""} onChange={(e) => setS({ ...s, address: e.target.value })} className="col-span-2 rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <textarea placeholder={t("notes")} value={s.notes || ""} onChange={(e) => setS({ ...s, notes: e.target.value })} className="col-span-2 rounded-lg border border-input bg-background px-3 py-2 text-sm" rows={2} />
        </div>
        <div className="mt-4 flex gap-2">
          <button onClick={onClose} className="flex-1 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-accent">{t("cancel")}</button>
          <button onClick={() => onSave(s)} className="flex-1 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90">{t("save")}</button>
        </div>
      </div>
    </div>
  );
}
