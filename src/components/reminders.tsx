import { useEffect, useState } from "react";
import { BellOff, BellRing, Smartphone } from "lucide-react";
import { Btn } from "@/components/studley";
import { useI18n } from "@/lib/i18n";
import { disableReminders, enableReminders, pushConfigured, pushSupport, remindersOn, syncReminders } from "@/lib/push";

type Plan = { date: string; tasks: { text: string; minutes: number; start?: string; done?: boolean }[] }[];

/** "Enable reminders on this phone", and keeping the task times up to date once it is on. */
export function Reminders({ plan }: { plan: Plan }) {
  const { tr } = useI18n();
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const support = pushSupport();

  useEffect(() => {
    if (pushConfigured) void remindersOn().then(setOn);
  }, []);

  useEffect(() => {
    if (on) void syncReminders(plan);
  }, [on, plan]);

  if (!pushConfigured) return null;

  const tap = async () => {
    setBusy(true);
    setNote("");
    try {
      if (on) {
        await disableReminders();
        setOn(false);
      } else {
        const r = await enableReminders();
        if (r === "on") {
          setOn(true);
        } else {
          setNote(
            r === "ios-install"
              ? tr("على الآيفون: أضف الموقع للشاشة الرئيسية أولاً (مشاركة ← إضافة إلى الشاشة الرئيسية)، وافتحه من الأيقونة، ثم فعّل التذكير.", "On iPhone: add the site to the Home Screen first (Share → Add to Home Screen), open it from that icon, then turn reminders on.")
              : r === "denied"
                ? tr("المتصفح رفض الإذن. فعّل الإشعارات للموقع من إعدادات المتصفح ثم جرّب تاني.", "The browser refused. Allow notifications for this site in the browser settings, then try again.")
                : r === "no-push"
                  ? tr("المتصفح ده ما بيدعمش الإشعارات.", "This browser does not support notifications.")
                  : r === "no-config" || r === "no-key"
                    ? tr("إعداد التذكير ناقص على السيرفر. ابعت الرسالة دي:", "The reminder setup is incomplete on the server. Send this along:")
                    : `${tr("مش قادر يفعّل التذكير دلوقتي.", "Could not turn reminders on just now.")} ${r}`,
          );
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const count = plan.reduce((n, d) => n + (Array.isArray(d.tasks) ? d.tasks.filter((t) => !t.done && /^\d{1,2}:\d{2}$/.test(t.start ?? "")).length : 0), 0);

  return (
    <div className="mb-4 rounded-3xl border border-border bg-card p-4" data-tour="reminders">
      <div className="mb-1 flex items-center gap-2 font-semibold">
        {on ? <BellRing className="h-4 w-4 text-primary" /> : <Smartphone className="h-4 w-4 text-primary" />}
        {tr("تذكير على الموبايل والتطبيق مقفول", "A reminder on your phone, with the app closed")}
      </div>
      <p className="mb-3 text-sm text-muted-foreground">
        {on
          ? tr(`مفعّل. هنبعتلك إشعار على الجهاز ده في ميعاد كل مهمة في خطتك (${count} مهمة بوقت محدد).`, `On. This device gets a notification at each task's start time in your plan (${count} tasks with a set time).`)
          : tr("فعّله مرة واحدة، وبعدها الإشعار يجيلك في ميعاد المهمة حتى لو التطبيق مقفول.", "Turn it on once, and each task's reminder reaches you even with the app closed.")}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Btn onClick={() => void tap()} disabled={busy || (on === null && support === "ok")}>
          {on ? <BellOff className="h-4 w-4" /> : <BellRing className="h-4 w-4" />}
          {busy ? tr("لحظة…", "One moment…") : on ? tr("أوقف التذكير على الجهاز ده", "Turn reminders off on this device") : tr("فعّل التذكير على الجهاز ده", "Turn on reminders on this device")}
        </Btn>
        {!on && <span className="text-xs text-muted-foreground">{tr("المتصفح هيسألك إذن الإشعارات.", "Your browser will ask for notification permission.")}</span>}
      </div>
      {note && <p className="mt-2 text-xs text-destructive">{note}</p>}
    </div>
  );
}
