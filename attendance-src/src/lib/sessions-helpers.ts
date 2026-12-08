// Helpers for Friday-of-the-month detection and month keys.

export function monthKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function monthLabelAr(d: Date = new Date()): string {
  const months = [
    "يناير","فبراير","مارس","أبريل","مايو","يونيو",
    "يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر",
  ];
  return `${months[d.getMonth()]} ${d.getFullYear()}`;
}

// Returns the Friday-of-month index (1..5) for `date`.
// If `date` is not a Friday, returns the upcoming Friday's index.
export function fridayOfMonth(date: Date = new Date()): number {
  const d = new Date(date);
  // Move to the nearest Friday (today if Fri, else next Fri).
  const day = d.getDay(); // 0=Sun, 5=Fri
  const diff = (5 - day + 7) % 7;
  d.setDate(d.getDate() + diff);
  return Math.floor((d.getDate() - 1) / 7) + 1;
}

// All Fridays of a given month (1-indexed list of day numbers).
export function fridaysInMonth(year: number, month0: number): number[] {
  const out: number[] = [];
  const d = new Date(year, month0, 1);
  while (d.getMonth() === month0) {
    if (d.getDay() === 5) out.push(d.getDate());
    d.setDate(d.getDate() + 1);
  }
  return out;
}
