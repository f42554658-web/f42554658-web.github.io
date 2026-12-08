/**
 * Changes to an existing study plan, worked out from what he says.
 * Pure functions: the assistant applies them and the plan page shows the result.
 */

export type PlanTask = { start?: string; end?: string; text: string; minutes?: number };
export type PlanDay = { date: string; tasks: PlanTask[] };

const WEEKDAYS: [RegExp, number, string][] = [
  [/الأحد|الاحد|sunday/i, 0, "الأحد"],
  [/الاتنين|الاثنين|monday/i, 1, "الاتنين"],
  [/الثلاثاء|التلات|tuesday/i, 2, "الثلاثاء"],
  [/الأربعاء|الاربع|wednesday/i, 3, "الأربعاء"],
  [/الخميس|thursday/i, 4, "الخميس"],
  [/الجمعة|friday/i, 5, "الجمعة"],
  [/السبت|saturday/i, 6, "السبت"],
];

const NUMBERS: [RegExp, number][] = [
  [/يومين|اتنين|2/, 2],
  [/تلات|ثلاث|3/, 3],
  [/أربع|اربع|4/, 4],
  [/خمس|5/, 5],
  [/يوم|واحد|1/, 1],
];

function numberIn(text: string): number {
  for (const [re, n] of NUMBERS) if (re.test(text)) return n;
  return 1;
}

function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00`);
  if (Number.isNaN(d.getTime())) return date;
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function weekdayOf(date: string): number {
  const d = new Date(`${date}T00:00:00`);
  return Number.isNaN(d.getTime()) ? -1 : d.getDay();
}

/** Returns the changed plan, or null when the message is not a change it understands. */
export function editPlan(plan: PlanDay[], text: string): { plan: PlanDay[]; note: string } | null {
  const t = text || "";
  if (!plan.length) return null;

  // "أجّل الخطة يومين" / "قدّم الخطة يوم"
  if (/أجّل|أجل|أخّر|أخر|قدّم|قدم|زوّد|زود|shift|move/i.test(t)) {
    const back = /قدّم|قدم|before|earlier/i.test(t);
    const n = numberIn(t) * (back ? -1 : 1);
    const moved = plan.map((d) => ({ ...d, date: shiftDate(d.date, n) }));
    return {
      plan: moved,
      note: back ? `قدّمت الخطة ${Math.abs(n)} يوم` : `أجّلت الخطة ${n} يوم`,
    };
  }

  // "شيل يوم الجمعة" / "امسح السبت"
  if (/شيل|اشيل|امسح|احذف|الغى|ألغى|drop|remove|skip/i.test(t)) {
    const hit = WEEKDAYS.find(([re]) => re.test(t));
    if (!hit) return null;
    const kept = plan.map((d) => (weekdayOf(d.date) === hit[1] ? { ...d, tasks: [] } : d));
    const freed = plan.filter((d) => weekdayOf(d.date) === hit[1]).reduce((s, d) => s + d.tasks.length, 0);
    if (!freed) return null;
    return { plan: kept, note: `شلت ${freed} مهمة من يوم ${hit[2]}` };
  }

  // "خلّي المذاكرة ساعة" / "قلّل لساعتين في اليوم"
  if (/ساعة|ساعتين|ساعات|hour/i.test(t)) {
    const n = numberIn(t);
    const cap = n * 60;
    const trimmed = plan.map((d) => {
      const out: PlanTask[] = [];
      let used = 0;
      for (const task of d.tasks) {
        const m = task.minutes ?? 25;
        if (used + m > cap) continue;
        used += m;
        out.push(task);
      }
      return { ...d, tasks: out };
    });
    return { plan: trimmed, note: `خليت المذاكرة ${n} ساعة في اليوم` };
  }

  return null;
}
