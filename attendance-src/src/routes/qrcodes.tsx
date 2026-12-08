import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Image as ImageIcon, Printer, X, Package, FileText } from "lucide-react";
import { listStudents, type Student } from "@/lib/db";
import {
  downloadSingleCard, downloadStudentsQrZip, downloadStudentsQrPdf,
  fileToDataUrl, renderStudentCard, type CardDisplayOptions,
} from "@/lib/qrcards";
import { useI18n } from "@/lib/i18n";
import { toast } from "sonner";

export const Route = createFileRoute("/qrcodes")({
  head: () => ({ meta: [{ title: "البطاقات — حضور المخدومين" }] }),
  component: QrCardsPage,
});

function QrCardsPage() {
  const { t, lang } = useI18n();
  const [students, setStudents] = useState<Student[]>([]);
  const [filterStage, setFilterStage] = useState("");
  const [filterLevel, setFilterLevel] = useState("");
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [stagePhotos, setStagePhotos] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem("qrcards_stage_photos") || "{}"); }
    catch { return {}; }
  });
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [opts, setOpts] = useState<CardDisplayOptions>({ showServant: false, showPhone: false });
  const photoInputRef = useRef<HTMLInputElement>(null);
  const singlePhotoRef = useRef<HTMLInputElement>(null);
  const stagePhotoRef = useRef<HTMLInputElement>(null);
  const [singleTarget, setSingleTarget] = useState<string | null>(null);
  const [stageTarget, setStageTarget] = useState<string | null>(null);

  useEffect(() => { listStudents().then(setStudents); }, []);
  useEffect(() => {
    try { localStorage.setItem("qrcards_stage_photos", JSON.stringify(stagePhotos)); } catch { /* quota */ }
  }, [stagePhotos]);

  const stages = useMemo(
    () => Array.from(new Set(students.map((s) => s.stage).filter(Boolean))).sort(),
    [students],
  );
  const levels = useMemo(
    () => Array.from(new Set(
      students
        .filter((s) => !filterStage || s.stage === filterStage)
        .map((s) => s.level)
        .filter((l): l is string => !!l),
    )).sort(),
    [students, filterStage],
  );

  const filtered = useMemo(
    () => students.filter((s) =>
      (!filterStage || s.stage === filterStage) &&
      (!filterLevel || s.level === filterLevel),
    ),
    [students, filterStage, filterLevel],
  );

  const mergedOpts: CardDisplayOptions = { ...opts, stagePhotos };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const next: Record<string, string> = {};
      for (const s of filtered) {
        const canvas = await renderStudentCard(s, photos[s.id] ?? null, mergedOpts);
        next[s.id] = canvas.toDataURL("image/png");
        if (cancelled) return;
      }
      if (!cancelled) setPreviews(next);
    })();
    return () => { cancelled = true; };
  }, [filtered, photos, opts, stagePhotos]);

  async function handleBulkPhotos(files: FileList) {
    const map: Record<string, string> = { ...photos };
    let matched = 0;
    for (const f of Array.from(files)) {
      const base = f.name.replace(/\.[^.]+$/, "").trim();
      const student = students.find((s) => s.id.toLowerCase() === base.toLowerCase());
      if (!student) continue;
      map[student.id] = await fileToDataUrl(f);
      matched++;
    }
    setPhotos(map);
    toast.success(`${matched} ${lang === "ar" ? "صورة مطابقة" : "matched"}`);
  }

  async function handleSinglePhoto(file: File) {
    if (!singleTarget) return;
    const url = await fileToDataUrl(file);
    setPhotos({ ...photos, [singleTarget]: url });
    setSingleTarget(null);
  }

  async function handleStagePhoto(file: File) {
    if (!stageTarget) return;
    const url = await fileToDataUrl(file);
    setStagePhotos({ ...stagePhotos, [stageTarget]: url });
    setStageTarget(null);
    toast.success(lang === "ar" ? "تم تعيين صورة موحّدة للمرحلة" : "Stage image set");
  }
  function removeStagePhoto(stage: string) {
    const copy = { ...stagePhotos };
    delete copy[stage];
    setStagePhotos(copy);
  }

  function removePhoto(id: string) {
    const copy = { ...photos };
    delete copy[id];
    setPhotos(copy);
  }

  async function handleZip() {
    if (!filtered.length) return;
    setBusy(true);
    try { await downloadStudentsQrZip(filtered, photos, mergedOpts); toast.success("ZIP"); }
    finally { setBusy(false); }
  }

  async function handlePdf() {
    if (!filtered.length) return;
    setBusy(true);
    try { await downloadStudentsQrPdf(filtered, photos, mergedOpts); toast.success("PDF"); }
    finally { setBusy(false); }
  }

  function handlePrint() {
    document.body.classList.add("printing-cards");
    const cleanup = () => {
      document.body.classList.remove("printing-cards");
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    setTimeout(() => window.print(), 50);
  }

  return (
    <div className="mx-auto max-w-xl space-y-5 px-4 pb-24 pt-16 print:max-w-none print:pt-0">
      <header className="print:hidden">
        <h1 className="text-2xl font-bold">{lang === "ar" ? "بطاقات QR" : "QR Cards"}</h1>
        <p className="text-sm text-muted-foreground">
          {lang === "ar"
            ? "أنشئ بطاقة QR لكل مخدوم، صفّ حسب المرحلة والمستوى، ثم صدّر PDF."
            : "Generate per-student QR cards, filter by stage & level, export PDF."}
        </p>
      </header>

      <div className="space-y-3 rounded-2xl border border-border bg-card p-4 print:hidden">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-xs font-medium text-muted-foreground">{t("stage_full")}</label>
            <select
              value={filterStage}
              onChange={(e) => { setFilterStage(e.target.value); setFilterLevel(""); }}
              className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="">{t("all_stages")}</option>
              {stages.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">{t("level")}</label>
            <select
              value={filterLevel}
              onChange={(e) => setFilterLevel(e.target.value)}
              className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="">{t("all_levels")}</option>
              {levels.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 rounded-lg border border-border bg-background p-2 text-xs">
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={!!opts.showServant}
              onChange={(e) => setOpts({ ...opts, showServant: e.target.checked })}
            />
            {t("servant")}
          </label>
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={!!opts.showPhone}
              onChange={(e) => setOpts({ ...opts, showPhone: e.target.checked })}
            />
            {t("phone")}
          </label>
        </div>

        <div>
          <button
            onClick={() => photoInputRef.current?.click()}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-accent"
          >
            <ImageIcon className="h-4 w-4" />
            {lang === "ar" ? "إضافة صور (الاسم = رقم المخدوم)" : "Add photos (filename = ID)"}
          </button>
          <input
            ref={photoInputRef} type="file" accept="image/*" multiple className="hidden"
            onChange={(e) => { if (e.target.files?.length) handleBulkPhotos(e.target.files); e.target.value = ""; }}
          />
          <input
            ref={singlePhotoRef} type="file" accept="image/*" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) handleSinglePhoto(f); e.target.value = ""; }}
          />
          <input
            ref={stagePhotoRef} type="file" accept="image/*" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) handleStagePhoto(f); e.target.value = ""; }}
          />
        </div>

        {/* Per-stage default image */}
        <div className="rounded-lg border border-dashed border-border bg-muted/30 p-2.5">
          <div className="mb-1.5 text-xs font-semibold text-muted-foreground">
            {lang === "ar" ? "صورة موحّدة لكل مرحلة (تُستخدم عند غياب الصورة الفردية)" : "Uniform image per stage (used when no individual photo)"}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {stages.map((st) => (
              <div key={st} className="flex items-center gap-1 rounded-full border border-border bg-card px-2 py-1 text-[11px]">
                {stagePhotos[st] && (
                  <img src={stagePhotos[st]} alt="" className="h-5 w-5 rounded-full object-cover" />
                )}
                <span className="max-w-[100px] truncate">{st}</span>
                <button
                  onClick={() => { setStageTarget(st); stagePhotoRef.current?.click(); }}
                  className="rounded-full p-0.5 hover:bg-accent" title={lang === "ar" ? "تعيين صورة" : "Set image"}
                >
                  <ImageIcon className="h-3 w-3" />
                </button>
                {stagePhotos[st] && (
                  <button onClick={() => removeStagePhoto(st)} className="rounded-full p-0.5 text-destructive hover:bg-destructive/10">
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
            {stages.length === 0 && (
              <span className="text-[11px] text-muted-foreground">
                {lang === "ar" ? "لا توجد مراحل بعد." : "No stages yet."}
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <button
            onClick={handlePdf} disabled={busy || !filtered.length}
            className="flex items-center justify-center gap-1 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            <FileText className="h-4 w-4" /> PDF
          </button>
          <button
            onClick={handleZip} disabled={busy || !filtered.length}
            className="flex items-center justify-center gap-1 rounded-lg border border-border px-3 py-2 text-sm font-semibold hover:bg-accent disabled:opacity-50"
          >
            <Package className="h-4 w-4" /> ZIP
          </button>
          <button
            onClick={handlePrint} disabled={!filtered.length}
            className="flex items-center justify-center gap-1 rounded-lg border border-border px-3 py-2 text-sm font-semibold hover:bg-accent disabled:opacity-50"
          >
            <Printer className="h-4 w-4" /> {lang === "ar" ? "طباعة" : "Print"}
          </button>
        </div>
      </div>

      {filtered.length === 0 && (
        <p className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground print:hidden">
          {lang === "ar" ? "لا يوجد مخدومون." : "No students."}
        </p>
      )}

      <div className="qr-print-grid grid grid-cols-1 gap-4 print:grid-cols-2 print:gap-2">
        {filtered.map((s) => (
          <div key={s.id} className="overflow-hidden rounded-2xl border border-border bg-card print:break-inside-avoid">
            {previews[s.id] ? (
              <img src={previews[s.id]} alt={`QR ${s.name}`} className="w-full" />
            ) : (
              <div className="aspect-[11/7] animate-pulse bg-muted" />
            )}
            <div className="flex items-center justify-between gap-2 border-t border-border p-3 text-xs print:hidden">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{s.name}</p>
                <p className="truncate text-muted-foreground">
                  {s.id} · {s.stage || "—"}{s.level ? ` · ${s.level}` : ""}
                </p>
              </div>
              <div className="flex shrink-0 gap-1">
                {photos[s.id] && (
                  <button onClick={() => removePhoto(s.id)} className="rounded-lg border border-border p-1.5 hover:bg-destructive/10 hover:text-destructive" aria-label="X">
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  onClick={() => { setSingleTarget(s.id); singlePhotoRef.current?.click(); }}
                  className="rounded-lg border border-border p-1.5 hover:bg-accent" aria-label="photo"
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => downloadSingleCard(s, photos[s.id] ?? null, opts)}
                  className="rounded-lg border border-border p-1.5 hover:bg-accent" aria-label="download"
                >
                  <Download className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
