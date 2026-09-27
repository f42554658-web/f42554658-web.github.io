import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { BookOpen, Check, ChevronRight, FilePlus2, Folder, FolderPlus, Headphones, KeyRound, Layers3, ListChecks, MoreHorizontal, Search, ShieldCheck, Trash2, X } from "lucide-react";
import { Btn, ErrorNote } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { KEYS, uid, useDocs, useLocal, type Card, type StudyFolder } from "@/lib/store";
import { gemini } from "@/lib/gemini";
import { meta } from "@/lib/meta";

export const Route = createFileRoute("/")({
  head: () => meta("مجموعات المذاكرة — Studley AI", "نظّم موادك ومجلداتك وتابع تقدمك في كل مجموعة مذاكرة."),
  component: Home,
});

function Home() {
  const { tr } = useI18n();
  const [docs, setDocs] = useDocs();
  const [folders, setFolders] = useLocal<StudyFolder[]>(KEYS.folders, []);
  const [cards] = useLocal<Card[]>(KEYS.cards, []);
  const [key, setKey] = useLocal<string>(KEYS.apiKey, "");
  const [search, setSearch] = useState("");
  const [folder, setFolder] = useState<string | null>(null);
  const [folderName, setFolderName] = useState("");
  const [showFolder, setShowFolder] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { const open = () => setShowFolder(true); window.addEventListener("studley-create-folder", open); return () => window.removeEventListener("studley-create-folder", open); }, []);
  const visible = useMemo(() => docs.filter((d) => (!folder || d.folderId === folder) && d.title.toLowerCase().includes(search.toLowerCase())).sort((a,b) => b.createdAt - a.createdAt), [docs, folder, search]);
  const createFolder = () => {
    if (!folderName.trim()) return;
    setFolders((p) => [...p, { id: uid(), name: folderName.trim(), createdAt: Date.now() }]);
    setFolderName(""); setShowFolder(false);
  };
  const saveKey = async () => {
    if (!input.trim()) return;
    setBusy(true); setErr(null);
    try { await gemini({ contents: "Reply with OK", key: input.trim() }); setKey(input.trim()); setInput(""); setShowKey(false); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  return <div className="space-y-10 pb-10">
    <div className="flex min-w-0 items-start justify-between gap-4">
      <div className="min-w-0"><p className="mb-1 text-sm font-medium text-muted-foreground">Studley AI / {tr("مكتبتي", "My library")}</p><h1 className="font-display text-3xl font-bold md:text-4xl">{folder ? folders.find(f => f.id === folder)?.name : tr("مجموعات المذاكرة", "Study Sets")}</h1></div>
      <Btn variant="outline" title={tr("إعداد مفتاح Gemini", "Gemini key settings")} onClick={() => setShowKey(true)} className="shrink-0 !px-3"><KeyRound className="h-4 w-4" /><span className="hidden sm:inline">{key ? tr("المفتاح محفوظ", "Key saved") : tr("إعداد المفتاح", "Set up key")}</span></Btn>
    </div>
    {!key && <div className="flex flex-wrap items-center justify-between gap-3 border-s-4 border-accent-strong bg-accent px-4 py-3 text-sm"><span>{tr("أضف مفتاح Gemini لتوليد أدوات المذاكرة من دروسك.", "Add your Gemini key to generate study tools from your lessons.")}</span><Btn onClick={() => setShowKey(true)}>{tr("إعداد المفتاح", "Set up key")}</Btn></div>}
    <div className="relative max-w-lg"><Search className="absolute start-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><input aria-label={tr("ابحث في الدروس", "Search study sets")} value={search} onChange={e => setSearch(e.target.value)} placeholder={tr("ابحث في مجموعات المذاكرة...", "Search study sets...")} className="w-full rounded-lg border border-input bg-card py-3 pe-4 ps-11 outline-none focus:border-primary" /></div>
    <section><div className="mb-4 flex items-center justify-between"><h2 className="font-display text-xl font-bold">{folder ? tr("الدروس", "Lessons") : tr("الأخيرة", "Recents")}</h2>{folder && <Btn variant="ghost" onClick={() => setFolder(null)}>{tr("عرض الكل", "See all")} <ChevronRight className="h-4 w-4" /></Btn>}</div>
      {visible.length ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{visible.map(d => {
        const deck = cards.filter(c => c.docId === d.id);
        const counts = [deck.filter(c => c.reps === 0).length, deck.filter(c => c.reps > 0 && c.interval < 6).length, deck.filter(c => c.interval >= 6 && c.interval < 21).length, deck.filter(c => c.interval >= 21).length];
        return <article key={d.id} className="group rounded-lg border border-border bg-card p-5 shadow-sm transition hover:border-primary/40 hover:shadow-md">
          <div className="mb-3 flex items-start justify-between gap-2"><div className="min-w-0"><Link to="/study/$docId" params={{ docId: d.id }} className="line-clamp-2 text-lg font-bold hover:text-primary">{d.title}</Link><p className="mt-1 text-xs text-muted-foreground">{d.pages.length} {tr("صفحة / قسم", "pages / sections")}</p></div><select aria-label={tr("نقل إلى مجلد", "Move to folder")} value={d.folderId ?? ""} onChange={e => setDocs(p => p.map(x => x.id === d.id ? { ...x, folderId: e.target.value || undefined } : x))} title={tr("نقل إلى مجلد", "Move to folder")} className="max-w-8 cursor-pointer appearance-none bg-transparent text-muted-foreground outline-none"><option value="">—</option>{folders.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select><MoreHorizontal className="h-5 w-5 shrink-0 text-muted-foreground" /></div>
          <div className="space-y-1.5 border-t border-border pt-3">{[tr("غير مألوف", "Unfamiliar"), tr("قيد التعلم", "Learning"), tr("مألوف", "Familiar"), tr("متقن", "Mastered")].map((label, i) => <div key={label} className="flex items-center gap-3 text-xs"><span className={`w-7 text-center font-semibold ${["text-destructive","text-accent-strong","text-info","text-success"][i]}`}>{counts[i]}</span><span className="text-muted-foreground">{label}</span></div>)}</div>
          <div className="mt-4 flex items-center gap-1 border-t border-border pt-3">{([{ icon: BookOpen, tab: "notes", label: tr("ملاحظات", "Notes") }, {icon: ListChecks, tab: "quiz", label: tr("اختبار", "Quiz")}, {icon: Layers3, tab: "flashcards", label: tr("بطاقات", "Flashcards")}, {icon: Headphones, tab: "podcast", label: tr("بودكاست", "Podcast")} ] as const).map(({icon: Icon,tab,label}) => <Link key={tab} to="/study/$docId" params={{docId:d.id}} search={{tab}} title={label} className="grid h-9 w-9 place-items-center rounded-md bg-accent text-accent-foreground hover:bg-primary hover:text-primary-foreground"><Icon className="h-4 w-4" /></Link>)}<Link to="/study/$docId" params={{docId:d.id}} className="ms-auto text-xs font-semibold text-primary">{tr("افتح الدرس", "Open set")} →</Link></div>
        </article>;
      })}</div> : <div className="border-t border-border py-16 text-center text-muted-foreground"><BookOpen className="mx-auto mb-3 h-8 w-8" />{tr("لا توجد دروس هنا بعد.", "No study sets here yet.")}<div className="mt-4"><Link to="/library"><Btn><FilePlus2 className="h-4 w-4" />{tr("أضف درساً", "Add a lesson")}</Btn></Link></div></div>}</section>
    <section><div className="mb-4 flex items-center justify-between"><h2 className="font-display text-xl font-bold">{tr("المجلدات", "Folders")}</h2></div><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">{folders.map(f => <div key={f.id} className="group relative rounded-lg border border-border bg-card p-5"><Btn variant="ghost" className="w-full !flex-col !items-start !p-0 text-start" onClick={() => setFolder(f.id)}><Folder className="mb-3 h-7 w-7 text-primary" /><span className="max-w-full truncate">{f.name}</span><span className="text-xs font-normal text-muted-foreground">{docs.filter(d => d.folderId === f.id).length} {tr("دروس", "sets")}</span></Btn><Btn variant="ghost" title={tr("حذف المجلد", "Delete folder")} className="absolute end-2 top-2 !p-1 opacity-0 group-hover:opacity-100 focus:opacity-100" onClick={() => { if(confirm(tr("حذف المجلد؟ ستبقى الدروس محفوظة.", "Delete folder? Lessons will remain saved."))) { setFolders(p => p.filter(x => x.id !== f.id)); setDocs(p => p.map(d => d.folderId === f.id ? {...d, folderId: undefined} : d)); if(folder === f.id) setFolder(null); } }}><Trash2 className="h-4 w-4" /></Btn></div>)}<Btn variant="outline" className="min-h-32 !flex-col !border-dashed" onClick={() => setShowFolder(true)}><FolderPlus className="h-6 w-6 text-primary" />{tr("+ إنشاء مجلد", "+ Create Folder")}</Btn></div></section>
    {showFolder && <div className="fixed inset-0 z-50 grid place-items-center bg-foreground/40 p-4" onClick={() => setShowFolder(false)}><div role="dialog" aria-label={tr("إنشاء مجلد", "Create folder")} className="w-full max-w-md rounded-lg bg-card p-6 shadow-xl" onClick={e => e.stopPropagation()}><div className="mb-5 flex justify-between"><h2 className="text-xl font-bold">{tr("مجلد جديد", "New folder")}</h2><Btn variant="ghost" onClick={() => setShowFolder(false)} aria-label={tr("إغلاق", "Close")} className="!p-1"><X className="h-5 w-5" /></Btn></div><form onSubmit={e => {e.preventDefault(); createFolder();}} className="flex gap-2"><input autoFocus value={folderName} onChange={e => setFolderName(e.target.value)} placeholder={tr("اسم المادة", "Subject name")} className="min-w-0 flex-1 rounded-lg border border-input px-3 py-2" /><Btn type="submit" disabled={!folderName.trim()}>{tr("إنشاء", "Create")}</Btn></form></div></div>}
    {showKey && <div className="fixed inset-0 z-50 grid place-items-center bg-foreground/40 p-4" onClick={() => setShowKey(false)}><div role="dialog" aria-label={tr("مفتاح Gemini", "Gemini key")} className="w-full max-w-lg rounded-lg bg-card p-6 shadow-xl" onClick={e => e.stopPropagation()}><div className="mb-4 flex justify-between"><h2 className="flex items-center gap-2 text-xl font-bold"><ShieldCheck className="h-5 w-5 text-primary" />{tr("إعداد مفتاح Gemini", "Gemini key setup")}</h2><Btn variant="ghost" aria-label={tr("إغلاق", "Close")} className="!p-1" onClick={() => setShowKey(false)}><X className="h-5 w-5" /></Btn></div>{key && <p className="mb-4 flex items-center gap-2 text-sm text-success"><Check className="h-4 w-4" />{tr("مفتاح محفوظ على هذا الجهاز", "Key saved on this device")} · {key.slice(0,5)}…</p>}<ol className="mb-4 list-decimal space-y-2 ps-5 text-sm text-muted-foreground"><li>{tr("افتح Google AI Studio وسجّل الدخول.", "Open Google AI Studio and sign in.")}</li><li>{tr("اضغط Get API key ثم Create API key.", "Select Get API key, then Create API key.")}</li><li>{tr("انسخ المفتاح والصقه هنا.", "Copy the key and paste it here.")}</li></ol><a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noreferrer" className="mb-4 block text-sm font-semibold text-primary underline">Google AI Studio ↗</a><input dir="ltr" type="password" value={input} onChange={e => setInput(e.target.value)} placeholder="AIza..." className="w-full rounded-lg border border-input bg-background px-4 py-3" /><ErrorNote error={err} /><div className="mt-3 flex gap-2"><Btn onClick={saveKey} disabled={busy || !input.trim()}>{busy ? tr("جارٍ التحقق…", "Verifying…") : tr("تحقق واحفظ", "Verify & save")}</Btn>{key && <Btn variant="outline" onClick={() => setKey("")}>{tr("حذف المفتاح", "Remove key")}</Btn>}</div><p className="mt-4 text-xs text-muted-foreground">{tr("يُحفظ المفتاح في متصفحك فقط ويُرسل مباشرةً إلى Google.", "Your key stays in this browser and is sent directly to Google.")}</p></div></div>}
  </div>;
}