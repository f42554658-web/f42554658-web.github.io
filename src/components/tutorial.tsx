import { useEffect, useState } from "react";
import {
  BookOpen,
  CalendarClock,
  GraduationCap,
  Layers,
  ListChecks,
  Mic,
  Network,
  Target,
  Timer,
  TrendingUp,
} from "lucide-react";
import { readLocal, writeLocal } from "@/lib/store";

// Shown once on the first open, then only when he asks for it again from the header.
const KEY = "studley.tour.v1";
const EVENT = "studley:tour";

const STEPS = [
  { icon: BookOpen, title: "المكتبة", body: "ارفع محاضراتك وملفاتك هنا. كل الأدوات بتشتغل من الملفات دي." },
  { icon: GraduationCap, title: "المدرس الذكي", body: "اسأل عن أي حاجة في محاضراتك، ويجاوبك من الملف نفسه." },
  { icon: Layers, title: "البطاقات", body: "بطاقات مراجعة تتولّد من الدرس، تقدّر تقلبها وتذاكر منها." },
  { icon: ListChecks, title: "الاختبارات", body: "أسئلة على الدرس مع تصحيح، وبتشوف غلطك فين." },
  { icon: Timer, title: "محاكي الامتحان", body: "امتحان بالوقت زي الحقيقي، عشان تتعوّد على الضغط." },
  { icon: Target, title: "التدريب الذكي", body: "تمارين على النقط اللي بتغلط فيها أكتر." },
  { icon: Mic, title: "المحاضرة الذكية", body: "سجّل المحاضرة وهي شغالة، وارجع لها ملخص ونقاط." },
  { icon: Network, title: "خريطة المفاهيم", body: "الخريطة بتتبني من عناوين الدرس: اسحب وكبّر واضغط أي فرع." },
  { icon: CalendarClock, title: "خطة المذاكرة", body: "قسّم مذاكرتك على الأيام، والتطبيق يذكّرك بمعاد كل مهمة." },
  { icon: TrendingUp, title: "تقدّمي", body: "شوف مذاكرتك ونتايجك على مدار الأسبوع." },
];

/** Opens the tour from anywhere, without threading state through the shell. */
export function startTour() {
  try {
    window.dispatchEvent(new Event(EVENT));
  } catch {
    /* the tour is a nicety, never a reason for the app to fail */
  }
}

export function Tutorial() {
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);

  useEffect(() => {
    let timer: number | undefined;
    try {
      if (readLocal<string>(KEY, "") !== "done") timer = window.setTimeout(() => setOpen(true), 900);
    } catch {
      /* no storage: just skip the tour */
    }
    const replay = () => {
      setI(0);
      setOpen(true);
    };
    window.addEventListener(EVENT, replay);
    return () => {
      if (timer) window.clearTimeout(timer);
      window.removeEventListener(EVENT, replay);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const finish = () => {
    try {
      writeLocal(KEY, "done");
    } catch {
      /* still close: the tour must never trap him */
    }
    setOpen(false);
  };

  if (!open) return null;
  const step: (typeof STEPS)[number] = STEPS[Math.min(i, STEPS.length - 1)] ?? STEPS[0]!;
  const Icon = step.icon;
  const last = i >= STEPS.length - 1;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-foreground/40 p-3 pb-8 sm:items-center"
      dir="rtl"
      role="dialog"
      aria-label="جولة تعريفية"
    >
      <div className="w-full max-w-sm rounded-3xl border border-border bg-card p-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-muted-foreground">
            {i + 1} من {STEPS.length}
          </span>
          <button type="button" onClick={finish} className="rounded-lg px-2 py-1 text-xs font-semibold text-muted-foreground hover:bg-muted">
            تخطي
          </button>
        </div>

        <div className="mt-4 flex items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
            <Icon className="h-5 w-5" />
          </span>
          <h2 className="font-display text-lg font-bold">{step.title}</h2>
        </div>
        <p className="mt-3 min-h-14 text-sm leading-7 text-muted-foreground">{step.body}</p>

        <div className="mt-4 flex items-center gap-1.5">
          {STEPS.map((s, n) => (
            <span key={s.title} className={`h-1.5 flex-1 rounded-full ${n <= i ? "bg-primary" : "bg-muted"}`} />
          ))}
        </div>

        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            onClick={() => (last ? finish() : setI(i + 1))}
            className="flex-1 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground"
          >
            {last ? "ابدأ" : "التالي"}
          </button>
          {i > 0 ? (
            <button type="button" onClick={() => setI(i - 1)} className="rounded-xl border border-input px-4 py-2.5 text-sm font-semibold">
              رجوع
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
