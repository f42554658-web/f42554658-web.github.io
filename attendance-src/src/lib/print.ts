// Direct printing helpers.
// Everything is rendered into an isolated print window so nothing from the
// platform UI (nav bar, toasts, banners) can leak into the printout.

function openPrintWindow(title: string, css: string, body: string) {
  if (typeof window === "undefined") return false;
  const w = window.open("", "_blank", "width=420,height=700");
  if (!w) return false;
  w.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700&display=swap" />
<style>${css}</style></head><body>${body}</body></html>`);
  w.document.close();
  const go = () => {
    w.focus();
    w.print();
  };
  // Give fonts/images a moment, then print.
  if (w.document.readyState === "complete") setTimeout(go, 400);
  else w.onload = () => setTimeout(go, 400);
  return true;
}

function escapeHtml(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ---------------- Thermal (80mm) roster ----------------

export interface ThermalRow {
  name: string;
  stage?: string;
  status?: string;
}

export interface ThermalOptions {
  title: string;
  subtitle?: string;
  /** 80 or 58 mm rolls. */
  widthMm?: 80 | 58;
  rows: ThermalRow[];
  footer?: string;
}

export function printThermalRoster(o: ThermalOptions): boolean {
  const width = o.widthMm ?? 80;
  const css = `
@page { size: ${width}mm auto; margin: 3mm; }
* { box-sizing: border-box; }
body { font-family: Cairo, "Segoe UI", sans-serif; margin: 0; width: ${width - 6}mm; color: #000; }
h1 { font-size: 13pt; margin: 0 0 2mm; text-align: center; }
.sub { font-size: 8.5pt; text-align: center; margin-bottom: 2mm; }
hr { border: none; border-top: 1px dashed #000; margin: 2mm 0; }
table { width: 100%; border-collapse: collapse; font-size: 9pt; }
td { padding: 1mm 0; vertical-align: top; }
td.i { width: 7mm; }
td.s { width: 18mm; text-align: left; font-size: 8pt; }
.foot { margin-top: 3mm; font-size: 8pt; text-align: center; }
`;
  const rows = o.rows
    .map(
      (r, i) => `<tr><td class="i">${i + 1}</td><td>${escapeHtml(r.name)}${
        r.stage ? `<div style="font-size:7.5pt">${escapeHtml(r.stage)}</div>` : ""
      }</td><td class="s">${escapeHtml(r.status ?? "")}</td></tr>`,
    )
    .join("");
  const body = `<h1>${escapeHtml(o.title)}</h1>
${o.subtitle ? `<div class="sub">${escapeHtml(o.subtitle)}</div>` : ""}
<hr />
<table>${rows}</table>
<hr />
<div class="foot">${escapeHtml(o.footer ?? `الإجمالي: ${o.rows.length}`)}</div>`;
  return openPrintWindow(o.title, css, body);
}

// ---------------- QR cards sheet (A4, 8 per page) ----------------

export interface CardImage {
  name: string;
  dataUrl: string;
}

export function printCardsSheet(cards: CardImage[]): boolean {
  const css = `
@page { size: A4 portrait; margin: 6mm; }
* { box-sizing: border-box; }
body { font-family: Cairo, sans-serif; margin: 0; }
.grid { display: grid; grid-template-columns: 1fr 1fr; grid-auto-rows: 1fr; gap: 4mm; }
.card { break-inside: avoid; page-break-inside: avoid; border: 1px solid #ddd; border-radius: 3mm; overflow: hidden; height: 66mm; display: flex; align-items: center; justify-content: center; }
.card img { width: 100%; height: 100%; object-fit: contain; }
.page { page-break-after: always; }
.page:last-child { page-break-after: auto; }
`;
  const pages: string[] = [];
  for (let i = 0; i < cards.length; i += 8) {
    const chunk = cards.slice(i, i + 8);
    pages.push(
      `<div class="page"><div class="grid">${chunk
        .map((c) => `<div class="card"><img alt="${escapeHtml(c.name)}" src="${c.dataUrl}" /></div>`)
        .join("")}</div></div>`,
    );
  }
  return openPrintWindow("بطاقات المخدومين", css, pages.join(""));
}

// ---------------- A4 list ----------------

export interface A4Row { name: string; stage?: string; phone?: string; servant?: string; detail?: string }

export function printA4List(title: string, rows: A4Row[]): boolean {
  const date = new Date().toLocaleDateString("ar-EG", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
  const css = `@page{size:A4;margin:14mm}body{font-family:Cairo,sans-serif;color:#111}
h1{font-size:20px;margin:0}p.sub{color:#555;margin:4px 0 14px;font-size:12px}
table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #999;padding:6px;text-align:right}
th{background:#eee}td.n{width:28px;text-align:center}td.c{width:90px}`;
  const body = `<h1>${escapeHtml(title)}</h1><p class="sub">${escapeHtml(date)} · العدد: ${rows.length}</p>
<table><thead><tr><th>#</th><th>الاسم</th><th>المرحلة</th><th>الهاتف</th><th>الخادم</th><th>الحالة</th><th>ملاحظة الافتقاد</th></tr></thead><tbody>
${rows.map((r, i) => `<tr><td class="n">${i + 1}</td><td>${escapeHtml(r.name)}</td><td>${escapeHtml(r.stage ?? "")}</td><td>${escapeHtml(r.phone ?? "")}</td><td>${escapeHtml(r.servant ?? "")}</td><td>${escapeHtml(r.detail ?? "")}</td><td class="c"></td></tr>`).join("")}
</tbody></table>`;
  return openPrintWindow(title, css, body);
}
