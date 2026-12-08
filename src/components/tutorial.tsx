import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import {
  BellRing,
  BookOpen,
  CalendarClock,
  Download,
  GraduationCap,
  KeyRound,
  Layers,
  ListChecks,
  Mic,
  Network,
  Sparkles,
  Target,
  Timer,
  TrendingUp,
  X,
} from "lucide-react";
import { readLocal, writeLocal } from "@/lib/store";
import { enableReminders } from "@/lib/push";
import { requestInstall } from "@/components/install";
import { KeyVideo } from "@/components/key-video";

// Shown once on the first open, then only when he asks for it again from the header.
const KEY = "studley.tour.v2";
const EVENT = "studley:tour";

type Step = {
  id?: string;
  icon: typeof Sparkles;
  title: string;
  body: string;
  /** The page this step lives on: the tour moves there itself. */
  route?: string;
  /** The real element the spotlight sits on. */
  target?: string;
  /** A real action the step performs on the app itself. */
  action?: "notify" | "install";
};

const SECTION = "main h1";

const STEPS: Step[] = [
  {
    icon: Sparkles,
    title: "جولة سريعة",
    body: "هلفّ معاك على الموقع قسم قسم، وأوقف عند الحاجات اللي محتاجة منك خطوة. تقدر تخرج في أي وقت من «تخطي».",
  },
  {
    id: "key",
    icon: KeyRound,
    title: "مفتاح Gemini أول خطوة",
    body: "١) افتح aistudio.google.com  ٢) سجّل دخول بحساب جوجل  ٣) اضغط Create API key  ٤) انسخ المفتاح  ٥) الصقه في الخانة دي واضغط «تحقق واحفظ». المفتاح مجاني وبيفضل على جهازك.",
    route: "/",
    target: '[data-tour="key"] input',
  },
  {
    icon: BookOpen,
    title: "المكتبة",
    body: "ارفع محاضراتك وملفاتك هنا. كل الأدوات بتشتغل من الملفات دي، وتقدر تفتح أي ملف وتشوفه.",
    route: "/library",
    target: SECTION,
  },
  {
    icon: GraduationCap,
    title: "المدرس الذكي",
    body: "اسأل عن أي حاجة في محاضراتك، ويجاوبك من الملف نفسه بمصادره.",
    route: "/tutor",
    target: SECTION,
  },
  {
    icon: Layers,
    title: "البطاقات",
    body: "بطاقات مراجعة تتولّد من الدرس، تقدّر تقلبها وتذاكر منها.",
    route: "/flashcards",
    target: SECTION,
  },
  {
    icon: ListChecks,
    title: "الاختبارات",
    body: "أسئلة على الدرس مع تصحيح، وبتشوف غلطك فين.",
    route: "/quiz",
    target: SECTION,
  },
  {
    icon: Timer,
    title: "محاكي الامتحان",
    body: "امتحان بالوقت زي الحقيقي، عشان تتعوّد على ضغط الوقت.",
    route: "/exam",
    target: SECTION,
  },
  {
    icon: Target,
    title: "التدريب الذكي",
    body: "تمارين على النقط اللي بتغلط فيها أكتر، وبتزيد صعوبتها معاك.",
    route: "/drill",
    target: SECTION,
  },
  {
    icon: Mic,
    title: "المحاضرة الذكية",
    body: "سجّل المحاضرة وهي شغالة، وارجع لها ملخص ونقاط.",
    route: "/lecture",
    target: SECTION,
  },
  {
    icon: Network,
    title: "خريطة المفاهيم",
    body: "الخريطة بتتبني من عناوين الدرس: اسحب وكبّر واضغط أي فرع.",
    route: "/mindmap",
    target: SECTION,
  },
  {
    icon: CalendarClock,
    title: "خطة المذاكرة",
    body: "قسّم مذاكرتك على الأيام، والتطبيق يذكّرك بمعاد كل مهمة.",
    route: "/plan",
    target: SECTION,
  },
  {
    icon: TrendingUp,
    title: "تقدّمي",
    body: "شوف مذاكرتك ونتايجك على مدار الأسبوع.",
    route: "/progress",
    target: SECTION,
  },
  {
    icon: BellRing,
    title: "فعّل الإشعارات",
    body: "دوس هنا مرة واحدة، وبعدها يجيلك إشعار في معاد كل مهمة حتى لو التطبيق مقفول.",
    route: "/plan",
    target: '[data-tour="reminders"]',
    action: "notify",
  },
  {
    icon: Download,
    title: "ثبّت التطبيق",
    body: "ثبّت Studley على شاشتك الرئيسية، ويفتح زي أي تطبيق من غير شريط المتصفح.",
    target: '[data-tour="install"]',
    action: "install",
  },
];

/** Opens the tour from anywhere, without threading state through the shell. */
export function startTour() {
  try {
    window.dispatchEvent(new Event(EVENT));
  } catch {
    /* the tour is a nicety, never a reason for the app to fail */
  }
}

type Rect = { top: number; left: number; width: number; height: number };

export function Tutorial() {
  const nav = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [note, setNote] = useState("");
  const skips = useRef(0);
  const cardRef = useRef<HTMLDivElement | null>(null);

  const finish = useCallback(() => {
    try {
      writeLocal(KEY, "done");
    } catch {
      /* still close: the tour must never trap him */
    }
    setOpen(false);
    setRect(null);
    setNote("");
  }, []);

  useEffect(() => {
    let timer: number | undefined;
    try {
      if (readLocal<string>(KEY, "") !== "done") timer = window.setTimeout(() => setOpen(true), 900);
    } catch {
      /* no storage: just skip the tour */
    }
    const replay = () => {
      skips.current = 0;
      setI(0);
      setNote("");
      setOpen(true);
    };
    window.addEventListener(EVENT, replay);
    return () => {
      if (timer) window.clearTimeout(timer);
      window.removeEventListener(EVENT, replay);
    };
  }, []);

  const next = useCallback(
    (skipped = false) => {
      skips.current = skipped ? skips.current + 1 : 0;
      setNote("");
      setI((n) => {
        if (n >= STEPS.length - 1) {
          finish();
          return n;
        }
        return n + 1;
      });
    },
    [finish],
  );

  // Walk to the step's page, then put the spotlight on the real element. A target that is not
  // there is skipped rather than left on screen pointing at nothing.
  useEffect(() => {
    if (!open) return;
    const step = STEPS[i];
    if (!step) {
      finish();
      return;
    }
    if (skips.current > STEPS.length) {
      finish();
      return;
    }
    let cancelled = false;
    if (step.route && pathname !== step.route) nav({ to: step.route });
    if (!step.target) {
      setRect(null);
      return;
    }
    const measure = (el: Element) => {
      const r = el.getBoundingClientRect();
      setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    const find = (tries: number) => {
      if (cancelled) return;
      const el = document.querySelector(step.target as string);
      if (el) {
        try {
          el.scrollIntoView({ block: "center", behavior: "smooth" });
        } catch {
          /* older browsers: the element is still measured where it is */
        }
        window.setTimeout(() => {
          if (!cancelled && el.isConnected) measure(el);
        }, 340);
        return;
      }
      if (tries <= 0) {
        // The element is not on this page: show the step without a spotlight and let him read
        // it. It never moves on by itself — only his tap changes the step.
        setRect(null);
        return;
      }
      window.setTimeout(() => find(tries - 1), 150);
    };
    find(14);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, i, pathname]);

  // Keep the spotlight on its element while he scrolls or turns the phone.
  useEffect(() => {
    if (!open) return;
    const step = STEPS[i];
    const follow = () => {
      const el = step?.target ? document.querySelector(step.target) : null;
      if (!el) return;
      const r = el.getBoundingClientRect();
      setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    window.addEventListener("scroll", follow, { passive: true });
    window.addEventListener("resize", follow);
    return () => {
      window.removeEventListener("scroll", follow);
      window.removeEventListener("resize", follow);
    };
  }, [open, i]);

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open, finish]);

  const act = async () => {
    const step = STEPS[i];
    try {
      if (step?.action === "notify") {
        const r = await enableReminders();
        setNote(
          r === "on"
            ? "تمام، الإشعارات اتفعّلت على الجهاز ده."
            : r === "denied"
              ? "المتصفح رفض الإذن. تقدر تفعّلها بعدين من إعدادات المتصفح."
              : "مقدرتش أفعّلها دلوقتي، تقدر تجربها بعدين من صفحة خطة المذاكرة.",
        );
      } else if (step?.action === "install") {
        requestInstall();
      }
    } catch {
      /* a refusal or a failure must not hold him here */
    }
    next();
  };

  if (!open) return null;
  const step: Step = STEPS[Math.min(i, STEPS.length - 1)] ?? STEPS[0]!;
  const Icon = step.icon;
  const vh = typeof window === "undefined" ? 800 : window.innerHeight;
  // A target low on the screen gets the card above it; anything else gets the card below.
  const cardTop = rect ? rect.top + rect.height + 16 > vh - 180 : false;
  const pad = 8;

  return (
    <div className="fixed inset-0 z-[70]" dir="rtl" role="dialog" aria-label="جولة تعريفية">
      {rect ? (
        <div
          className="pointer-events-none absolute rounded-2xl ring-2 ring-primary transition-all duration-300"
          style={{
            top: rect.top - pad,
            left: rect.left - pad,
            width: rect.width + pad * 2,
            height: rect.height + pad * 2,
            boxShadow: "0 0 0 9999px rgba(20, 30, 25, 0.55)",
          }}
        />
      ) : (
        <div className="pointer-events-none absolute inset-0 bg-foreground/50" />
      )}

      <div
        ref={cardRef}
        className="absolute inset-x-3 mx-auto max-w-sm rounded-3xl border border-border bg-card p-4 shadow-2xl transition-all duration-300"
        style={rect ? (cardTop ? { top: 12 } : { bottom: 96 }) : { top: "50%", transform: "translateY(-50%)" }}
      >
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-muted-foreground">
            {i + 1} من {STEPS.length}
          </span>
          <button type="button" onClick={finish} className="rounded-lg px-2 py-1 text-xs font-semibold text-muted-foreground hover:bg-muted">
            تخطي
          </button>
        </div>

        <div className="mt-2 flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
            <Icon className="h-5 w-5" />
          </span>
          <h2 className="font-display text-base font-bold">{step.title}</h2>
        </div>
        {step.id === "key" ? <KeyVideo cap="min(34vh, 290px)" compact /> : null}
        <p className="mt-2 text-sm leading-7 text-muted-foreground">{step.body}</p>
        {note ? <p className="mt-1 text-xs font-semibold text-primary">{note}</p> : null}

        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => void act()}
            className="flex-1 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground"
          >
            {step.action === "notify" ? "فعّل الإشعارات" : step.action === "install" ? "ثبّت التطبيق" : i === STEPS.length - 1 ? "ابدأ" : "التالي"}
          </button>
          {i > 0 ? (
            <button type="button" onClick={() => setI(i - 1)} className="rounded-xl border border-input px-4 py-2.5 text-sm font-semibold">
              رجوع
            </button>
          ) : null}
          <button type="button" onClick={finish} className="rounded-xl p-2.5 text-muted-foreground hover:bg-muted" aria-label="إغلاق">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
