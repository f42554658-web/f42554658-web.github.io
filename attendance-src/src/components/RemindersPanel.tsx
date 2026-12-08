import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { Scan, Session, Student } from "@/lib/db";
import { logVisit } from "@/lib/db";
import {
  absenceMessage, birthdayMessage, buildReminders, maybeNotifyReminders,
  notifyPermission, requestNotifyPermission, waLink, type ReminderItem,
} from "@/lib/reminders";
import { printA4List } from "@/lib/print";

const NOTE_OPTS = ["تم الاتصال 📞", "تمت الزيارة 🏠", "محتاج صلاة 🙏"];

export function RemindersPanel({
  students, sessions, scans, portalId, onChanged,
}: { students: Student[]; sessions: Session[]; scans: Scan[]; portalId: string | null; onChanged?: () => void }) {
  const r = useMemo(() => buildReminders(students, sessions, scans), [students, sessions, scans]);
  const [perm, setPerm] = useState<string>("default");
  useEffect(() => {
    setPerm(notifyPermission());
    void maybeNotifyReminders(portalId, r);
  }, [portalId, r]);

  async function note(it: ReminderItem, n: string) {
    await logVisit(it.id, "students", n);
    toast.success(`${it.name}: ${n}`);
    onChanged?.();
  }

  function print() {
    const ok = printA4List("قائمة الافتقاد والتذكيرات", [
      ...r.absent.map((a) => ({ name: a.name, stage: a.stage, phone: a.phone, servant: a.servant, detail: a.detail })),
      ...r.birthdays.map((b) => ({ name: b.name, stage: b.stage, phone: b.phone, servant: b.servant, detail: b.detail })),
    ]);
    if (!ok) toast.error("اسمح بفتح النوافذ المنبثقة للطباعة");
  }

  const Row = ({ it, msg }: { it: ReminderItem; msg: string }) => {
    const wa = waLink(it.phone, msg);
    return (
      <li className="rounded-xl border border-border p-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="font-semibold">{it.name}</p>
            <p className="text-xs text-muted-foreground">{it.detail}{it.stage ? ` · ${it.stage}` : ""}</p>
          </div>
          {wa && <a href={wa} target="_blank" rel="noreferrer" className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground">واتساب</a>}
        </div>
        {it.kind === "absent" && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {NOTE_OPTS.map((n) => (
              <button key={n} onClick={() => note(it, n)} className="rounded-full border border-border px-2.5 py-1 text-[11px] hover:bg-muted">{n}</button>
            ))}
          </div>
        )}
      </li>
    );
  };

  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-bold">🔔 التذكيرات والافتقاد ({r.total})</h2>
        <div className="flex gap-1.5">
          {perm === "default" && (
            <button onClick={async () => setPerm(await requestNotifyPermission())} className="rounded-lg border border-border px-2.5 py-1 text-xs">تفعيل التنبيهات</button>
          )}
          <button onClick={print} className="rounded-lg border border-border px-2.5 py-1 text-xs">🖨️ طباعة A4</button>
        </div>
      </div>
      {r.total === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">لا يوجد غياب متكرر أو أعياد ميلاد قريبة 🙏</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {r.absent.map((it) => <Row key={"a" + it.id} it={it} msg={absenceMessage(it)} />)}
          {r.birthdays.map((it) => <Row key={"b" + it.id} it={it} msg={birthdayMessage(it)} />)}
        </ul>
      )}
    </section>
  );
}
