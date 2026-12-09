import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Check, ExternalLink, KeyRound, ShieldCheck, Trash2 } from "lucide-react";
import { BackupCard, Btn, ErrorNote } from "@/components/studley";
import { KeyVideo } from "@/components/key-video";
import { PlanNudge } from "@/components/plan-nudge";
import { useI18n } from "@/lib/i18n";
import { KEYS, useLocal } from "@/lib/store";
import { gemini } from "@/lib/gemini";
import { meta } from "@/lib/meta";

export const Route = createFileRoute("/")({
  head: () => meta("Studley AI — مذاكرة ذكية بمفتاح Gemini الخاص بك", "منصة مذاكرة ذكية: مدرس افتراضي، بطاقات تكرار متباعد، اختبارات وخرائط مفاهيم بمفتاح Gemini المجاني."),
  component: Home,
});

function Home() {
  const { tr, lang } = useI18n();
  const [key, setKey] = useLocal<string>(KEYS.apiKey, "");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      await gemini({ contents: "Reply with OK", key: input.trim() });
      setKey(input.trim());
      setInput("");
    } catch (e) {
      setErr(tr("تعذّر التحقق من المفتاح: ", "Could not verify key: ") + (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const steps = [
    tr("افتح Google AI Studio وسجّل الدخول بحساب Google.", "Open Google AI Studio and sign in with your Google account."),
    tr("اضغط على «Get API key» ثم «Create API key».", "Click “Get API key”, then “Create API key”."),
    tr("انسخ المفتاح (يبدأ عادةً بـ AIza).", "Copy the key (it usually starts with AIza)."),
    tr("الصقه هنا واضغط حفظ — يُخزَّن في متصفحك فقط.", "Paste it here and save — it stays in your browser only."),
  ];

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1.1fr_1fr]">
      <section className="flex flex-col justify-center">
        <span className="mb-4 inline-flex w-fit items-center gap-2 rounded-full bg-accent px-3 py-1 text-sm text-accent-foreground">
          <ShieldCheck className="h-4 w-4" /> BYOK · {tr("مفتاحك يبقى معك", "Your key stays with you")}
        </span>
        <h1 className="font-display text-4xl font-bold leading-tight md:text-6xl">
          {tr("ذاكر دروسك مع", "Study your lessons with")} <span className="text-accent-strong">Studley AI</span>
        </h1>
        <p className="mt-4 max-w-xl text-lg text-muted-foreground">
          {tr(
            "ارفع محاضراتك أو روابط يوتيوب، وتحدّث مع مدرس ذكي، وولّد بطاقات واختبارات وخرائط مفاهيم وخطة مذاكرة — كل ذلك بمفتاح Gemini المجاني الخاص بك.",
            "Upload lectures or YouTube links, chat with an AI tutor, and generate flashcards, quizzes, mind maps and a study plan — all with your own free Gemini key.",
          )}
        </p>
        {key ? (
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/library"><Btn>{tr("ابدأ بالمكتبة", "Go to Library")}</Btn></Link>
            <Link to="/tutor"><Btn variant="outline">{tr("المدرس الذكي", "AI Tutor")}</Btn></Link>
          </div>
        ) : null}
      </section>

      <section className="rounded-3xl border border-border bg-card p-6 shadow-sm md:p-8" data-tour="key">
        <div className="mb-5 flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-secondary text-secondary-foreground"><KeyRound className="h-5 w-5" /></span>
          <div>
            <h2 className="text-xl font-bold">{tr("إعداد مفتاح Gemini", "Gemini key setup")}</h2>
            <p className="text-sm text-muted-foreground">{tr("مجاني ويستغرق دقيقة واحدة", "Free and takes a minute")}</p>
          </div>
        </div>
        <KeyVideo />
        <div className="mb-4">
          <PlanNudge ar={lang !== "en"} />
        </div>
        {key ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2 rounded-xl bg-secondary p-4 text-secondary-foreground">
              <Check className="h-5 w-5" /> {tr("المفتاح محفوظ:", "Key saved:")} <code dir="ltr">{key.slice(0, 6)}…{key.slice(-4)}</code>
            </div>
            <Btn variant="outline" onClick={() => setKey("")}><Trash2 className="h-4 w-4" /> {tr("حذف المفتاح", "Remove key")}</Btn>
          </div>
        ) : (
          <>
            <ol className="mb-6 space-y-3">
              {steps.map((s, i) => (
                <li key={i} className="flex gap-3">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary text-sm font-bold text-primary-foreground">{i + 1}</span>
                  <span className="pt-0.5">{s}</span>
                </li>
              ))}
            </ol>
            <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noreferrer" className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-primary underline">
              aistudio.google.com/app/apikey <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <input dir="ltr" type="password" value={input} onChange={(e) => setInput(e.target.value)} placeholder="AIza..." className="w-full rounded-xl border border-input bg-background px-4 py-3" />
            <ErrorNote error={err} />
            <Btn className="mt-3 w-full" disabled={!input.trim() || busy} onClick={save}>{busy ? tr("جارٍ التحقق…", "Verifying…") : tr("تحقق واحفظ", "Verify & save")}</Btn>
            <p className="mt-3 text-xs text-muted-foreground">{tr("يُحفظ المفتاح في localStorage على هذا الجهاز ويُرسل مباشرة إلى Google فقط.", "The key is stored in localStorage on this device and sent only to Google.")}</p>
          </>
        )}
      </section>
      <div className="lg:col-span-2"><BackupCard /></div>
    </div>
  );
}
