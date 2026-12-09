import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { CalendarClock, ImagePlus, Pause, Play, RotateCcw, ScanText, Sparkles } from "lucide-react";
import { Btn, ErrorNote, PageTitle } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { KEYS, WEAK_KEY, useDocs, useLocal, writeLocal, type Card, type QuizResult, type Weakness } from "@/lib/store";
import { arDate, daysBetween, planDates, todayYmd } from "@/lib/today";
import { runJob } from "@/lib/jobs";
import { Reminders } from "@/components/reminders";
import { mmss, usePomodoro } from "@/lib/pomodoro";

import { geminiJSON, langHint } from "@/lib/gemini";
import { meta } from "@/lib/meta";


export const Route = createFileRoute("/plan")({
  head: () => meta("خطة المذاكرة — Studley AI", "خطة مذاكرة تكيفية حسب موعد الامتحان ومستواك مع مؤقت بومودورو."),
  component: Plan,
});

type Day = { date: string; tasks: { text: string; minutes: number; done?: boolean; start?: string; end?: string }[] };

function Pomodoro() {
  const { tr } = useI18n();
  const p = usePomodoro();
  const pct = 1 - p.left / p.total;
  return (
    <div className="rounded-3xl border border-border bg-card p-6 text-center">
      <div className="mb-2 text-sm font-semibold text-muted-foreground">{p.mode === "focus" ? tr("تركيز", "Focus") : tr("استراحة", "Break")}</div>
      <div className="relative mx-auto grid h-48 w-48 place-items-center rounded-full" style={{ background: `conic-gradient(var(--${p.mode === "focus" ? "primary" : "accent-strong"}) ${pct * 360}deg, var(--muted) 0)` }}>
        <div className="grid h-40 w-40 place-items-center rounded-full bg-card font-display text-4xl font-bold" dir="ltr">{mmss(p.left)}</div>
      </div>
      <div className="mt-4 flex justify-center gap-2">
        <Btn onClick={p.toggle}>{p.running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}</Btn>
        <Btn variant="outline" onClick={p.reset}><RotateCcw className="h-4 w-4" /></Btn>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">{tr("المؤقت يكمل معك في كل الصفحات.", "The timer keeps running on every page.")}</p>
      <div className="mt-1 text-sm text-muted-foreground">{tr("جلسات مكتملة:", "Sessions done:")} {p.count}</div>
    </div>
  );
}


type Schedule = { text: string; img?: { mime: string; data: string } };
type Read = { busy?: string[]; free?: string[]; exams?: string[]; notes?: string[] };


function Plan() {
  const { t, tr, lang } = useI18n();
  const [docs] = useDocs();
  const [cards] = useLocal<Card[]>(KEYS.cards, []);
  const [plan, setPlan] = useLocal<Day[]>(KEYS.plan, []);
  const [sched, setSched] = useLocal<Schedule>("studley.schedule", { text: "" });
  const [results] = useLocal<QuizResult[]>(KEYS.quizResults, []);
  const [weak] = useLocal<Weakness[]>(WEAK_KEY, []);
  // Kept on the device: a reload used to empty the exam date while the plan itself survived.
  const [exam, setExam] = useLocal<string>("studley.examDate", "");
  const [hours, setHours] = useLocal<number>("studley.planHours", 2);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [read, setRead] = useLocal<Read | null>("studley.schedRead", null);

  const addImage = (f: File) => {
    const r = new FileReader();
    r.onload = () => {
      const s = String(r.result);
      setSched((p) => ({ ...p, img: { mime: f.type || "image/png", data: s.slice(s.indexOf(",") + 1) } }));
    };
    r.readAsDataURL(f);
  };

  const imgPart = () => (sched.img ? [{ inline_data: { mime_type: sched.img.mime, data: sched.img.data } }] : []);

  /** Read the timetable photo / notes and show what was understood. */
  const scan = async () => {
    setBusy("scan");
    setErr(null);
    try {
      const prompt = `Today is ${todayYmd()} (${arDate(todayYmd())}) in Africa/Cairo — resolve any relative date in the notes against it.
You are reading a student's own timetable. It may be a photo of a printed lecture/exam table or handwritten notes, plus typed text. Extract exactly what it says.
Typed notes: ${sched.text || "none"}
Return JSON {"busy":[string],"free":[string],"exams":[string],"notes":[string]} where busy = the hours/days they are occupied (lectures, work, sections), free = the day+time windows left for studying, exams = any exam or deadline dates you can see, notes = other useful remarks. Use short lines. ${langHint(lang)}`;
      const r = await geminiJSON<Read>({ contents: [{ role: "user", parts: [{ text: prompt }, ...imgPart()] }] });
      setRead(r);
      const firstExam = r.exams?.map((s) => /(\d{4}-\d{2}-\d{2})/.exec(s)?.[1]).find(Boolean);
      if (firstExam && !exam) setExam(firstExam);
      return r;
    } catch (e) {
      setErr((e as Error).message);
      return null;
    } finally {
      setBusy(null);
    }
  };

  const gen = async (info?: Read | null) => {
    setBusy("plan");
    setErr(null);
    try {
      const stats = docs.map((d) => {
        const dc = cards.filter((c) => c.docId === d.id);
        return `- "${d.title}" (${d.pages.length} pages, subject: ${d.subject ?? "-"}): ${dc.length} cards, ${dc.filter((c) => c.interval >= 6).length} mastered, ${dc.reduce((s, c) => s + c.lapses, 0)} lapses`;
      });
      const done = plan.flatMap((d) => d.tasks.filter((x) => x.done).map((x) => x.text));
      const quiz = results.slice(0, 10).map((r) => `- "${r.docTitle}": ${r.right}/${r.total}`).join("\n") || "none";
      const weakTxt = weak.slice(0, 25).map((w) => `- "${w.docTitle}": ${w.topic}${w.page ? ` (p. ${w.page})` : ""}`).join("\n") || "none";
      const info2 = info ?? read;
      const readTxt = info2
        ? `Busy: ${(info2.busy ?? []).join("; ") || "-"}\nFree slots: ${(info2.free ?? []).join("; ") || "-"}\nExams/deadlines: ${(info2.exams ?? []).join("; ") || "-"}\nNotes: ${(info2.notes ?? []).join("; ") || "-"}`
        : "not analysed yet";
      const dates = planDates(today, exam);
      const dayList = dates.map((d) => `${d} (${new Date(d + "T00:00:00").toLocaleDateString("en-US", { weekday: "long" })}): ${hours}h`).join("\n");
      const prompt = `Today is ${today} (Africa/Cairo, the student's own date). Exam date: ${exam}. Days from today until the exam: ${Math.max(0, daysBetween(today, exam))}.
The plan starts TODAY, ${today}. Never write a date before ${today} and never schedule anything in the past. Create the plan for EXACTLY these ${dates.length} days (one entry per date, use these exact dates, do not skip any, do not add others):\n${dayList}
Each task must include "start" and "end" as "HH:MM" (24h) inside the student's FREE windows for that weekday, never overlapping a BUSY block (lectures, work, sections), tasks must not overlap each other, and the day's total must not exceed its hours. Respect the student's own timetable below: never schedule study during their busy hours, and fit sessions into their free slots. Prioritise their recorded weak points, then material with few mastered cards and many lapses. Mix reading, flashcard review, quizzes and pomodoro-sized tasks (25 min blocks) and add review days before the exam. Mention the weak topic and page number inside the task text when relevant.
Already completed: ${done.join("; ") || "none"}.
Timetable understood from their notes/photo:\n${readTxt}
Recorded weak points:\n${weakTxt}
Recent quiz scores:\n${quiz}
Materials:\n${stats.join("\n") || "none"}
Student's timetable (text): ${sched.text || "not provided"}${sched.img ? "\nA photo of their timetable is attached — read it carefully and use it." : ""}
Return JSON {"days":[{"date":"YYYY-MM-DD","tasks":[{"start":"HH:MM","end":"HH:MM","text":string,"minutes":number}]}]}. ${langHint(lang)}`;
      const built = await runJob({
        title: tr("خطة المذاكرة", "Study plan"),
        to: "/plan",
        run: async (progress) => {
          progress(tr("بيوزّع الأيام", "spreading the days"));
          const r = await geminiJSON<{ days: Day[] }>({ contents: [{ role: "user", parts: [{ text: prompt }, ...imgPart()] }] });
          const byDate = new Map((Array.isArray(r.days) ? r.days : []).map((d) => [d?.date, d]));
          const days2 = dates.map((d) => ({
            date: d,
            tasks: (byDate.get(d)?.tasks ?? [])
              .map((x) => {
                const text = String(x?.text ?? "").trim();
                const start = typeof x?.start === "string" ? x.start : "";
                const end = typeof x?.end === "string" ? x.end : "";
                const minutes = Number(x?.minutes);
                return { ...x, text: start && !text.startsWith(start) ? `${start}–${end} · ${text}` : text, minutes: Number.isFinite(minutes) && minutes > 0 ? minutes : 25 };
              })
              .filter((x) => x.text),
          }));
          // An empty answer must never replace a plan that works.
          if (!days2.some((d) => d.tasks.length)) throw new Error(tr("الخطة رجعت فاضية من الموديل، فمسحتهاش عشان محوّلش خطتك الشغالة لفراغ. جرّب تاني.", "The model returned an empty plan, so nothing was changed. Try again."));
          // Written by the job, so the plan is kept even if he leaves the page while it builds.
          writeLocal(KEYS.plan, days2);
          return days2;
        },
      });
      setPlan(built);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  /** One tap: read the photo/notes, then build the plan from them. */
  const scanAndPlan = async () => {
    const r = await scan();
    if (r) await gen(r);
  };


  const toggle = (di: number, ti: number) =>
    setPlan((p) => p.map((d, i) => (i !== di ? d : { ...d, tasks: (Array.isArray(d.tasks) ? d.tasks : []).map((x, j) => (j === ti ? { ...x, done: !x.done } : x)) })));

  // The real Cairo date, not the device clock: the plan and the tutor both work from it.
  const today = todayYmd();
  const remaining = exam ? daysBetween(today, exam) : null;
  const left = remaining === null ? "" : remaining === 0 ? tr("الامتحان النهاردة", "the exam is today") : remaining === 1 ? tr("فاضل يوم واحد", "1 day left") : remaining === 2 ? tr("فاضل يومين", "2 days left") : remaining > 0 ? tr(`فاضل ${remaining} يوم`, `${remaining} days left`) : tr("التاريخ ده عدّى", "that date has passed");
  const todayLine = remaining === null
    ? tr(`النهاردة ${arDate(today)}`, `Today is ${arDate(today)}`)
    : tr(`النهاردة ${arDate(today)}، ${left}`, `Today is ${arDate(today)} — ${left}`);
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="min-w-0">
        <PageTitle title={t("plan")} sub={tr("ارفع جدولك وستتكيّف الخطة مع أوقاتك ونقاط ضعفك.", "Upload your timetable and the plan adapts to your times and weak points.")} />
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-secondary px-3 py-1 text-sm font-semibold text-secondary-foreground">{todayLine}</span>
          {plan.length ? <span className="text-xs text-muted-foreground">{tr(`الخطة من ${arDate(plan[0]!.date)} لـ ${arDate(plan[plan.length - 1]!.date)}`, `Plan runs ${plan[0]!.date} → ${plan[plan.length - 1]!.date}`)}</span> : null}
        </div>
        <Reminders plan={plan} />
        <div className="mb-4 flex flex-wrap items-end gap-3 rounded-3xl border border-border bg-card p-4">
          <label className="text-sm">{tr("موعد الامتحان", "Exam date")}<input type="date" value={exam} onChange={(e) => setExam(e.target.value)} className="mt-1 block rounded-xl border border-input bg-background px-3 py-2" /></label>
          <label className="text-sm">{tr("ساعات يومياً", "Hours/day")}<input type="number" min={1} max={12} value={hours} onChange={(e) => setHours(+e.target.value)} className="mt-1 block w-24 rounded-xl border border-input bg-background px-3 py-2" /></label>
          <Btn onClick={() => void gen()} disabled={!exam || !!busy}><Sparkles className="h-4 w-4" /> {busy === "plan" ? tr("بيوزّع الأيام…", "Spreading the days…") : plan.length ? tr("أعد التكييف حسب مستواي", "Re-adapt to my level") : t("generate")}</Btn>
          {!exam && <span className="text-xs text-muted-foreground">{tr("اختر موعد الامتحان أولاً لتفعيل الزر", "Pick the exam date first to enable this")}</span>}
        </div>
        <div className="mb-4 rounded-3xl border border-border bg-card p-4">
          <div className="mb-2 flex items-center gap-2 font-semibold"><CalendarClock className="h-4 w-4 text-primary" /> {tr("جدولي (كتابة أو صورة أو الاثنين)", "My timetable (text, photo, or both)")}</div>
          <textarea
            rows={3}
            value={sched.text}
            onChange={(e) => setSched((p) => ({ ...p, text: e.target.value }))}
            placeholder={tr("مثال: محاضرات السبت والاثنين 9-2، شغل يومياً 4-8، متفرغ بعد 8 مساءً…", "e.g. Lectures Sat & Mon 9-2, work daily 4-8, free after 8pm…")}
            className="w-full resize-none rounded-xl border border-input bg-background px-3 py-2 text-sm"
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-border px-3 py-2 text-sm hover:bg-muted">
              <ImagePlus className="h-4 w-4" /> {sched.img ? tr("استبدل الصورة", "Replace photo") : tr("ارفع صورة الجدول", "Upload timetable photo")}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && addImage(e.target.files[0])} />
            </label>
            {sched.img ? (
              <>
                <img src={`data:${sched.img.mime};base64,${sched.img.data}`} alt="timetable" className="h-16 rounded-lg border border-border object-cover" />
                <Btn variant="ghost" onClick={() => { setSched((p) => ({ text: p.text })); setRead(null); }}>{tr("احذف الصورة", "Remove photo")}</Btn>
              </>
            ) : null}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Btn onClick={() => void scanAndPlan()} disabled={!!busy || (!sched.img && !sched.text.trim())}>
              <ScanText className="h-4 w-4" /> {busy === "scan" ? tr("جارٍ قراءة الجدول…", "Reading your timetable…") : busy === "plan" ? t("working") : tr("حلّل الجدول ونظّم خطتي فوراً", "Analyse my timetable & build the plan")}
            </Btn>
            <Btn variant="outline" onClick={() => void scan()} disabled={!!busy || (!sched.img && !sched.text.trim())}>{tr("حلّل فقط", "Analyse only")}</Btn>
          </div>
          {read ? (
            <div className="mt-3 grid grid-cols-1 gap-2 rounded-2xl bg-secondary p-3 text-sm text-secondary-foreground sm:grid-cols-2">
              {([
                [tr("أوقات انشغالك", "Your busy hours"), read.busy],
                [tr("أوقات فراغك", "Your free windows"), read.free],
                [tr("امتحانات ومواعيد", "Exams & deadlines"), read.exams],
                [tr("ملاحظات", "Notes"), read.notes],
              ] as const).map(([label, list]) =>
                list?.length ? (
                  <div key={label} className="min-w-0">
                    <div className="font-semibold">{label}</div>
                    <ul className="list-disc break-words ps-5">{list.slice(0, 8).map((x, i) => <li key={i}>{x}</li>)}</ul>
                  </div>
                ) : null,
              )}
            </div>
          ) : null}
        </div>

        {weak.length ? (
          <div className="mb-4 rounded-3xl border border-border bg-card p-4">
            <div className="mb-2 font-semibold">{tr("نقاط ضعفي المسجّلة", "My recorded weak points")}</div>
            <ul className="list-disc space-y-1 ps-5 text-sm text-muted-foreground">
              {weak.slice(0, 8).map((w, i) => (
                <li key={i} className="break-words">{w.topic} <span className="text-xs">— {w.docTitle}{w.page ? ` · ${t("page")} ${w.page}` : ""}</span></li>
              ))}
            </ul>
          </div>
        ) : null}
        <ErrorNote error={err} />
        <div className="space-y-3">
          {plan.map((d, di) => (
            <div key={di} className={`rounded-2xl border bg-card p-4 ${d.date === today ? "border-primary" : "border-border"}`}>
              <div className="mb-2 font-semibold">{new Date(d.date + "T00:00:00").toLocaleDateString(lang === "ar" ? "ar-EG" : "en-US", { weekday: "long", day: "numeric", month: "short" })}</div>
              {(Array.isArray(d.tasks) ? d.tasks : []).map((x, ti) => (
                <label key={ti} className="flex cursor-pointer items-start gap-3 py-1.5">
                  <input type="checkbox" checked={!!x.done} onChange={() => toggle(di, ti)} className="mt-1 h-4 w-4 accent-[var(--primary)]" />
                  <span className={"break-words " + (x.done ? "text-muted-foreground line-through" : "")}>{x.text} <span className="text-xs text-muted-foreground">· {x.minutes} {tr("د", "min")}</span></span>
                </label>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="min-w-0 lg:sticky lg:top-20 lg:self-start"><Pomodoro /></div>
    </div>
  );
}

