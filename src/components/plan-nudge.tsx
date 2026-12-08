/**
 * Today's slice of the study plan, on the home screen.
 *
 * The plan page owns the plan; this card only answers two questions without opening it:
 * what is left today, and did anything slip from the days before. Ticking a task here
 * writes the same `done` flag the plan page reads, so the two never disagree.
 */
import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Bell, Check, CalendarClock } from "lucide-react";
import { KEYS, useLocal, writeLocal } from "@/lib/store";

type Task = { text: string; minutes: number; done?: boolean; start?: string; end?: string };
type Day = { date: string; tasks: Task[] };

const dayStr = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function PlanNudge({ ar }: { ar: boolean }) {
  const [plan, setPlan] = useLocal<Day[]>(KEYS.plan, []);
  const [perm, setPerm] = useState<string>("default");
  const fired = useRef<string>("");

  useEffect(() => {
    if (typeof Notification !== "undefined") setPerm(Notification.permission);
  }, []);

  const today = dayStr(new Date());
  const nowHM = `${String(new Date().getHours()).padStart(2, "0")}:${String(new Date().getMinutes()).padStart(2, "0")}`;
  const todayTasks = (plan.find((d) => d.date === today)?.tasks ?? []).filter((t) => t && t.text);
  const doneCount = todayTasks.filter((t) => t.done).length;
  const next = todayTasks.find((t) => !t.done && (t.start ?? "99:99") >= nowHM) ?? todayTasks.find((t) => !t.done);
  const missed = plan
    .filter((d) => d.date < today)
    .flatMap((d) => (Array.isArray(d.tasks) ? d.tasks : []).filter((t) => t && t.text && !t.done))
    .length;

  const tick = () => {
    if (!next) return;
    const updated = plan.map((d) =>
      d.date !== today ? d : { ...d, tasks: d.tasks.map((t) => (t.text === next.text && !t.done ? { ...t, done: true } : t)) },
    );
    setPlan(updated);
    writeLocal(KEYS.plan, updated);
  };

  // One nudge per task, only while the tab is open, and only if he asked for it.
  useEffect(() => {
    if (perm !== "granted" || !next?.start) return;
    const key = `${today}|${next.start}|${next.text}`;
    if (fired.current === key) return;
    const [h, m] = next.start.split(":").map(Number);
    const at = new Date();
    at.setHours(h ?? 0, m ?? 0, 0, 0);
    const ms = at.getTime() - Date.now();
    if (ms <= 0 || ms > 6 * 3600 * 1000) return;
    fired.current = key;
    const id = setTimeout(() => {
      try {
        new Notification(ar ? "وقت المذاكرة" : "Study time", { body: `${next.start} — ${next.text}` });
      } catch { /* a blocked notification must not break the page */ }
    }, ms);
    return () => clearTimeout(id);
  }, [perm, next?.start, next?.text, today, ar]);

  if (!todayTasks.length && !missed) return null;

  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-bold">
          <CalendarClock className="h-4 w-4" /> {ar ? "خطة النهاردة" : "Today's plan"}
        </p>
        <Link to="/plan" className="text-xs font-semibold text-primary underline-offset-2 hover:underline">
          {ar ? "الخطة كلها" : "Full plan"}
        </Link>
      </div>

      {todayTasks.length ? (
        <>
          <p className="mt-1 text-xs text-muted-foreground">
            {ar ? `خلصت ${doneCount} من ${todayTasks.length}` : `${doneCount} of ${todayTasks.length} done`}
            {next?.start ? ` · ${ar ? "الجاي" : "next"} ${next.start}` : ""}
          </p>
          {next ? (
            <div className="mt-2 flex items-start gap-2 rounded-xl bg-muted/60 p-2.5">
              <button onClick={tick} className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 border-primary text-primary" aria-label={ar ? "خلصتها" : "Mark done"}>
                <Check className="h-3.5 w-3.5" />
              </button>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold leading-snug" dir="auto">{next.text}</p>
                <p className="text-[11px] text-muted-foreground">{next.minutes} {ar ? "دقيقة" : "min"}{next.start && next.end ? ` · ${next.start}–${next.end}` : ""}</p>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-sm font-semibold text-primary">{ar ? "خلصت خطة النهاردة كلها." : "Today's plan is finished."}</p>
          )}
        </>
      ) : null}

      {missed ? (
        <p className="mt-2 text-xs font-semibold text-destructive">
          {ar ? `فاتك ${missed} مهمة من أيام فاتت.` : `${missed} task(s) slipped from earlier days.`}
        </p>
      ) : null}

      {next?.start && perm !== "granted" ? (
        <button
          onClick={async () => { try { const p = await Notification.requestPermission(); setPerm(p); } catch { setPerm("denied"); } }}
          className="mt-2 inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-[11px] font-bold hover:bg-muted"
        >
          <Bell className="h-3 w-3" /> {ar ? "ذكّرني بوقت المهمة" : "Remind me at the task time"}
        </button>
      ) : null}
    </div>
  );
}
