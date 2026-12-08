import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import * as XLSX from "xlsx";
import Papa from "papaparse";
import { Trash2, Upload, Plus, FileDown, Pencil, X, AlertTriangle, Download, MessageCircle, FileText } from "lucide-react";
import {
  deleteAllStudentsInPortal,
  deleteStudent, listStudents, upsertStudent, upsertStudents, type Student,
} from "@/lib/db";
import { downloadStudentsTemplate, downloadListExcel } from "@/lib/excel";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/students")({
  head: () => ({ meta: [{ title: "المخدومون — إدارة الخدمة" }] }),
  component: StudentsPage,
});

/** Build a wa.me link from a guardian phone number (Egypt default country code). */
function whatsappLink(phone: string): string | null {
  const digits = (phone || "").replace(/[^\d+]/g, "").replace(/\+/g, "");
  if (digits.length < 8) return null;
  let intl = digits;
  if (intl.startsWith("00")) intl = intl.slice(2);
  else if (intl.startsWith("0")) intl = "20" + intl.slice(1);
  return `https://wa.me/${intl}`;
}

type Form = {
  id: string; name: string; stage: string; level: string;
  phone: string; address: string; birthDate: string; servant: string; notes: string;
};
const EMPTY: Form = { id: "", name: "", stage: "", level: "", phone: "", address: "", birthDate: "", servant: "", notes: "" };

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

function StudentsPage() {
  const { t } = useI18n();
  const [students, setStudents] = useState<Student[]>([]);
  const [filter, setFilter] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [editing, setEditing] = useState<Student | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [stageToDelete, setStageToDelete] = useState("");
  const [stageToExport, setStageToExport] = useState("");

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function refresh() {
    setStudents(await listStudents());
    setSelected(new Set());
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

    const existing = await listStudents();
    const existingMap = new Map(existing.map((s) => [s.id, s]));
    const normalized: Student[] = [];
    for (const r of rows) {
      const id = pick(r, "id", "ID", "Id", "الرقم");
      const name = pick(r, "name", "Name", "الاسم");
      if (!id || !name) continue;
      const prev = existingMap.get(id);
      normalized.push({
        ...(prev || {}),
        id,
        name,
        stage: pick(r, "stage", "Stage", "المرحلة"),
        level: pick(r, "level", "Level", "المستوى"),
        phone: pick(r, "phone", "Phone", "الهاتف", "mobile", "رقم الهاتف"),
        address: pick(r, "address", "Address", "العنوان"),
        birthDate: normalizeBirth(pick(r, "birthDate", "birth", "Birth", "تاريخ الميلاد", "DOB", "dob")),
        servant: pick(r, "servant", "Servant", "الخادم", "الخادم المسؤول"),
        createdAt: prev?.createdAt || Date.now(),
      });
    }
    if (!normalized.length) { toast.error(t("no_valid_rows")); return; }
    await upsertStudents(normalized);
    await refresh();
    toast.success(`${t("imported_n")} ${normalized.length}`);
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!form.id.trim() || !form.name.trim()) { toast.error(t("id_name_req")); return; }
    await upsertStudent({ ...form, createdAt: Date.now() });
    setForm(EMPTY);
    await refresh();
    toast.success(t("student_added"));
  }

  async function handleDelete(id: string) {
    if (!confirm(t("delete") + "?")) return;
    await deleteStudent(id);
    await refresh();
  }

  async function handleDeleteAll() {
    if (!students.length) return;
    const first = confirm(`سيتم حذف ${students.length} مخدوم من هذا البورتال. متابعة؟`);
    if (!first) return;
    const second = confirm("هذه العملية لا يمكن التراجع عنها. هل أنت متأكد؟");
    if (!second) return;
    const n = await deleteAllStudentsInPortal();
    await refresh();
    toast.success(`تم حذف ${n} مخدوم`);
  }

  async function handleDeleteSelected() {
    const ids = Array.from(selected);
    if (!ids.length) return;
    if (!confirm(`سيتم حذف ${ids.length} صف محدد. متابعة؟`)) return;
    for (const id of ids) await deleteStudent(id);
    await refresh();
    toast.success(`تم حذف ${ids.length} صف`);
  }

  async function handleSaveEdit(s: Student) {
    await upsertStudent(s);
    setEditing(null);
    await refresh();
    toast.success(t("saved"));
  }

  const HEADERS = ["#", "الرقم", "الاسم", "المستوى", "الهاتف", "تاريخ الميلاد", "الخادم المسؤول"];

  async function exportStage(stage: string, format: "xlsx" | "docx" | "pdf") {
    if (!stage) { toast.error("اختر المرحلة أولاً"); return; }
    const list = students.filter((s) => (s.stage || "") === stage);
    if (!list.length) { toast.error("لا يوجد مخدومون في هذه المرحلة"); return; }
    const safe = stage.replace(/[^a-z0-9-_\u0600-\u06FF]+/gi, "_").slice(0, 40);
    const title = `مرحلة ${stage}`;
    const subtitle = `عدد المخدومين: ${list.length}`;
    let fileName = "";

    if (format === "xlsx") {
      const rows = list.map((s, i) => ({
        "#": i + 1,
        "الرقم": s.id,
        "الاسم": s.name,
        "المرحلة": s.stage || "",
        "المستوى": s.level || "",
        "الهاتف": s.phone || "",
        "العنوان": s.address || "",
        "تاريخ الميلاد": s.birthDate || "",
        "الخادم المسؤول": s.servant || "",
        "ملاحظات": s.notes || "",
      }));
      fileName = `students-${safe}.xlsx`;
      downloadListExcel(title, rows, fileName);
    } else {
      const rows = list.map((s, i) => [
        i + 1, s.id, s.name, s.level || "—", s.phone || "—", s.birthDate || "—", s.servant || "—",
      ]);
      if (format === "docx") {
        const { generateWord } = await import("@/lib/word-export");
        fileName = `students-${safe}.docx`;
        await generateWord(title, subtitle, [{ title, headers: HEADERS, rows }], fileName);
      } else {
        const { generatePdf } = await import("@/lib/pdf-export");
        fileName = `students-${safe}.pdf`;
        await generatePdf(title, subtitle, [{ title, headers: HEADERS, rows }], fileName);
      }
    }
    toast.success(`تم تصدير ${list.length} مخدوم`);
  }

  async function handleDeleteStage(stage: string) {
    const list = students.filter((s) => (s.stage || "") === stage);
    if (!stage || !list.length) { toast.error("اختر مرحلة بها مخدومون"); return; }
    if (!confirm(`سيتم حذف ${list.length} مخدوم من مرحلة "${stage}". متابعة؟`)) return;
    if (!confirm("هذه العملية لا يمكن التراجع عنها. هل أنت متأكد؟")) return;
    for (const s of list) await deleteStudent(s.id);
    setStageToDelete("");
    await refresh();
    toast.success(`تم حذف ${list.length} مخدوم من مرحلة ${stage}`);
  }

  const filtered = students.filter((s) => {
    const q = filter.toLowerCase();
    return !q || [s.id, s.name, s.stage, s.level, s.servant, s.phone].some((v) => v?.toLowerCase().includes(q));
  });
  const stages = Array.from(new Set(students.map((s) => s.stage).filter(Boolean)));

  return (
    <div className="mx-auto max-w-xl space-y-5 px-4 pb-24 pt-16">
      <header>
        <h1 className="text-2xl font-bold">{t("students")}</h1>
        <p className="text-sm text-muted-foreground">
          {students.length} {t("students_count")} · {stages.length} {t("stages_count")}
        </p>
      </header>

      <div className="space-y-2 rounded-2xl border border-border bg-card p-4">
        <p className="text-sm font-semibold">{t("import_title")}</p>
        <p className="text-xs text-muted-foreground">{t("import_desc")}</p>
        <div className="flex gap-2">
          <button onClick={() => fileRef.current?.click()} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:opacity-90">
            <Upload className="h-4 w-4" /> {t("import_file")}
          </button>
          <button onClick={downloadStudentsTemplate} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-accent">
            <FileDown className="h-4 w-4" /> {t("template")}
          </button>
        </div>
        <input
          ref={fileRef} type="file" accept=".csv,.xlsx,.xls" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = ""; }}
        />
      </div>

      {stages.length > 0 && (
        <div className="space-y-2 rounded-2xl border border-border bg-card p-4">
          <p className="text-sm font-semibold">📥 تصدير بيانات مرحلة</p>
          <p className="text-xs text-muted-foreground">
            لتسليم قوائم كل مرحلة لخدام المرحلة التالية بعد التخرج.
          </p>
          <select
            value={stageToExport}
            onChange={(e) => setStageToExport(e.target.value)}
            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="">— اختر المرحلة —</option>
            {stages.map((st) => (
              <option key={st} value={st}>
                {st} ({students.filter((s) => s.stage === st).length})
              </option>
            ))}
          </select>
          <div className="grid grid-cols-3 gap-2">
            <button
              onClick={() => exportStage(stageToExport, "xlsx")}
              disabled={!stageToExport}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-border bg-background px-2 py-2 text-xs font-medium hover:bg-accent disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" /> Excel
            </button>
            <button
              onClick={() => exportStage(stageToExport, "docx")}
              disabled={!stageToExport}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-border bg-background px-2 py-2 text-xs font-medium hover:bg-accent disabled:opacity-40"
            >
              <FileText className="h-3.5 w-3.5" /> Word
            </button>
            <button
              onClick={() => exportStage(stageToExport, "pdf")}
              disabled={!stageToExport}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-border bg-background px-2 py-2 text-xs font-medium hover:bg-accent disabled:opacity-40"
            >
              <FileDown className="h-3.5 w-3.5" /> PDF
            </button>
          </div>
        </div>
      )}


      <form onSubmit={handleAdd} className="space-y-2 rounded-2xl border border-border bg-card p-4">
        <p className="text-sm font-semibold">{t("add_manual")}</p>
        <div className="grid grid-cols-2 gap-2">
          <input placeholder={t("id")} value={form.id} onChange={(e) => setForm({ ...form, id: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input placeholder={t("name")} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input placeholder={t("stage_full")} value={form.stage} onChange={(e) => setForm({ ...form, stage: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input placeholder={t("level")} value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input placeholder={t("phone")} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input placeholder={t("servant")} value={form.servant} onChange={(e) => setForm({ ...form, servant: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input type="date" placeholder={t("birth_date")} value={form.birthDate} onChange={(e) => setForm({ ...form, birthDate: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input placeholder={t("address")} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
        </div>
        <button type="submit" className="flex w-full items-center justify-center gap-1 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:opacity-90">
          <Plus className="h-4 w-4" /> {t("add")}
        </button>
      </form>

      <div className="flex items-center gap-2">
        <input
          placeholder={t("search_ph")} value={filter} onChange={(e) => setFilter(e.target.value)}
          className="flex-1 rounded-lg border border-input bg-background px-3 py-2 text-sm"
        />
        {students.length > 0 && (
          <button
            onClick={handleDeleteAll}
            className="inline-flex items-center gap-1 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs font-medium text-destructive hover:bg-destructive/10"
            title="حذف الكل"
          >
            <AlertTriangle className="h-4 w-4" /> مسح الكل
          </button>
        )}
      </div>

      {filtered.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs">
          <label className="flex items-center gap-2 font-medium">
            <input
              type="checkbox"
              className="h-4 w-4 accent-primary"
              checked={filtered.every((s) => selected.has(s.id))}
              onChange={(e) =>
                setSelected(e.target.checked ? new Set(filtered.map((s) => s.id)) : new Set())
              }
            />
            تحديد المعروضين ({selected.size})
          </label>
          <button
            onClick={handleDeleteSelected}
            disabled={selected.size === 0}
            className="inline-flex items-center gap-1 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-1.5 font-medium text-destructive hover:bg-destructive/10 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" /> مسح الصفوف المحددة
          </button>
          {stages.length > 0 && (
            <div className="flex w-full items-center gap-2 border-t border-border pt-2">
              <select
                value={stageToDelete}
                onChange={(e) => setStageToDelete(e.target.value)}
                className="flex-1 rounded-lg border border-input bg-background px-2 py-1.5 text-xs"
              >
                <option value="">— مسح مرحلة كاملة —</option>
                {stages.map((st) => (
                  <option key={st} value={st}>
                    {st} ({students.filter((s) => s.stage === st).length})
                  </option>
                ))}
              </select>
              <button
                onClick={() => handleDeleteStage(stageToDelete)}
                disabled={!stageToDelete}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-1.5 font-medium text-destructive hover:bg-destructive/10 disabled:opacity-40"
              >
                <AlertTriangle className="h-3.5 w-3.5" /> مسح المرحلة
              </button>
            </div>
          )}
        </div>
      )}

      <ul className="space-y-2">
        {filtered.length === 0 && (
          <li className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            {t("no_students")}
          </li>
        )}
        {filtered.map((s) => (
          <li key={s.id} className="flex items-start justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4 shrink-0 accent-primary"
              checked={selected.has(s.id)}
              onChange={() => toggleSelected(s.id)}
              aria-label={`تحديد ${s.name}`}
            />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{s.name}</p>
              <p className="truncate text-xs text-muted-foreground">
                {s.id} · {s.stage || "—"}{s.level ? ` · ${s.level}` : ""}
              </p>
              {(s.phone || s.servant) && (
                <p className="truncate text-xs text-muted-foreground">
                  {s.servant && <>👤 {s.servant}</>}{s.servant && s.phone && " · "}{s.phone && <>📞 {s.phone}</>}
                </p>
              )}
              {s.address && <p className="truncate text-xs text-muted-foreground">🏠 {s.address}</p>}
              {s.birthDate && <p className="text-xs text-muted-foreground">🎂 {s.birthDate}</p>}
            </div>
            <div className="flex shrink-0 flex-col gap-1">
              {whatsappLink(s.phone || "") && (
                <a
                  href={whatsappLink(s.phone || "")!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-lg p-2 text-green-600 hover:bg-green-500/10 dark:text-green-400"
                  aria-label={`واتساب ولي أمر ${s.name}`}
                  title="مراسلة ولي الأمر على واتساب"
                >
                  <MessageCircle className="h-4 w-4" />
                </a>
              )}
              <button onClick={() => setEditing(s)} className="rounded-lg p-2 text-muted-foreground hover:bg-accent" aria-label="Edit">
                <Pencil className="h-4 w-4" />
              </button>
              <button onClick={() => handleDelete(s.id)} className="rounded-lg p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" aria-label="Delete">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </li>
        ))}
      </ul>

      {editing && (
        <EditModal student={editing} onClose={() => setEditing(null)} onSave={handleSaveEdit} />
      )}
    </div>
  );
}

function EditModal({
  student, onClose, onSave,
}: { student: Student; onClose: () => void; onSave: (s: Student) => void }) {
  const { t } = useI18n();
  const [s, setS] = useState<Student>(student);
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center" onClick={onClose}>
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-t-2xl bg-card p-5 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">{t("edit_person")}</h2>
          <button onClick={onClose} className="rounded-lg p-1 hover:bg-accent"><X className="h-5 w-5" /></button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <input placeholder={t("id")} value={s.id} disabled className="col-span-2 rounded-lg border border-input bg-muted px-3 py-2 text-sm" />
          <input placeholder={t("name")} value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} className="col-span-2 rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input placeholder={t("stage_full")} value={s.stage || ""} onChange={(e) => setS({ ...s, stage: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input placeholder={t("level")} value={s.level || ""} onChange={(e) => setS({ ...s, level: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input placeholder={t("phone")} value={s.phone || ""} onChange={(e) => setS({ ...s, phone: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input placeholder={t("servant")} value={s.servant || ""} onChange={(e) => setS({ ...s, servant: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input type="date" value={s.birthDate || ""} onChange={(e) => setS({ ...s, birthDate: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
          <input placeholder={t("address")} value={s.address || ""} onChange={(e) => setS({ ...s, address: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2 text-sm" />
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
