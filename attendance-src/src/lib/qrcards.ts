import QRCode from "qrcode";
import JSZip from "jszip";
import jsPDF from "jspdf";
import type { Student } from "./db";

export function encodeStudentQr(s: Pick<Student, "id" | "name" | "stage">) {
  return `${s.id}|${s.name}|${s.stage}`;
}

export interface CardDisplayOptions {
  showServant?: boolean;
  showPhone?: boolean;
  /** Fallback photo dataURL to use per stage when a student has none. */
  stagePhotos?: Record<string, string>;
}

const W = 1100;
const H = 680;

// ---- Font loader ----------------------------------------------------------
let fontPromise: Promise<void> | null = null;
function ensureFont(): Promise<void> {
  if (typeof document === "undefined") return Promise.resolve();
  if (fontPromise) return fontPromise;

  const id = "cairo-font-link";
  if (!document.getElementById(id)) {
    const link = document.createElement("link");
    link.id = id;
    link.rel = "stylesheet";
    link.href =
      "https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;900&family=Inter:wght@500;600;700&display=swap";
    document.head.appendChild(link);
  }
  const fonts: FontFaceSet | undefined = (document as Document & { fonts?: FontFaceSet }).fonts;
  fontPromise = Promise.all([
    fonts?.load('700 44px "Cairo"'),
    fonts?.load('900 60px "Cairo"'),
    fonts?.load('600 22px "Cairo"'),
    fonts?.load('700 24px "Inter"'),
  ])
    .then(() => undefined)
    .catch(() => undefined);
  return fontPromise;
}

// ---- Helpers --------------------------------------------------------------
async function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function isArabic(s: string) {
  return /[\u0600-\u06FF]/.test(s);
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0] ?? "").join("").toUpperCase() || "•";
}

// Deterministic accent per student so the roster has visual variety
function pickGradient(seed: string): [string, string] {
  const palettes: Array<[string, string]> = [
    ["#0f172a", "#1e3a8a"], // navy
    ["#134e4a", "#0f766e"], // teal
    ["#3b0764", "#6d28d9"], // violet
    ["#7c2d12", "#c2410c"], // burnt orange
    ["#831843", "#be185d"], // berry
    ["#1e293b", "#0e7490"], // slate-cyan
    ["#064e3b", "#047857"], // emerald
    ["#3f3f46", "#52525b"], // graphite
  ];
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return palettes[h % palettes.length];
}

// ---- Main renderer --------------------------------------------------------
export async function renderStudentCard(
  student: Student,
  photoDataUrl: string | null,
  opts: CardDisplayOptions = {},
): Promise<HTMLCanvasElement> {
  await ensureFont();

  // Fall back to a per-stage default photo when the student has no individual one.
  if (!photoDataUrl && opts.stagePhotos && student.stage) {
    photoDataUrl = opts.stagePhotos[student.stage] ?? null;
  }

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;

  const [g1, g2] = pickGradient(student.id + student.name);

  // ---- Card background ----
  ctx.fillStyle = "#fafaf7";
  ctx.fillRect(0, 0, W, H);

  // Subtle dot pattern
  ctx.fillStyle = "rgba(15,23,42,0.045)";
  for (let y = 0; y < H; y += 18) {
    for (let x = 0; x < W; x += 18) {
      ctx.beginPath();
      ctx.arc(x, y, 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ---- Top header band with gradient ----
  const headerH = 110;
  const grad = ctx.createLinearGradient(0, 0, W, headerH);
  grad.addColorStop(0, g1);
  grad.addColorStop(1, g2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, headerH);

  // Soft diagonal sheen on header
  const sheen = ctx.createLinearGradient(0, 0, W, headerH);
  sheen.addColorStop(0, "rgba(255,255,255,0)");
  sheen.addColorStop(0.5, "rgba(255,255,255,0.08)");
  sheen.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, headerH);

  // Brand mark – monogram circle
  ctx.save();
  ctx.beginPath();
  ctx.arc(60, headerH / 2, 24, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255,255,255,0.14)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.5)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.font = '700 22px "Inter", system-ui, sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("QR", 60, headerH / 2 + 1);
  ctx.restore();

  // Header titles
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.font = '700 22px "Cairo", "Inter", sans-serif';
  ctx.fillText("بطاقة المخدوم", 100, 48);
  ctx.fillStyle = "rgba(255,255,255,0.65)";
  ctx.font = '500 13px "Inter", sans-serif';
  ctx.letterSpacing = "2px" as unknown as string;
  ctx.fillText("SERVED MEMBER CARD", 100, 72);

  // Year badge top-right
  const year = new Date().getFullYear();
  ctx.save();
  const badgeW = 110;
  const badgeH = 34;
  const badgeX = W - badgeW - 36;
  const badgeY = (headerH - badgeH) / 2;
  roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 17);
  ctx.fillStyle = "rgba(255,255,255,0.16)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.45)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.font = '600 13px "Inter", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(`A.Y. ${year}`, badgeX + badgeW / 2, badgeY + badgeH / 2 + 1);
  ctx.restore();

  // ---- Body layout ----
  const bodyTop = headerH + 48;
  const leftColX = 80;
  const photoSize = 200;
  const photoY = bodyTop;

  // Photo / avatar
  ctx.save();
  // ring shadow
  ctx.shadowColor = "rgba(15,23,42,0.18)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.beginPath();
  ctx.arc(leftColX + photoSize / 2, photoY + photoSize / 2, photoSize / 2, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.restore();

  // ring border
  ctx.save();
  ctx.beginPath();
  ctx.arc(leftColX + photoSize / 2, photoY + photoSize / 2, photoSize / 2 + 4, 0, Math.PI * 2);
  ctx.strokeStyle = g2;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  if (photoDataUrl) {
    try {
      const img = await loadImage(photoDataUrl);
      ctx.save();
      ctx.beginPath();
      ctx.arc(leftColX + photoSize / 2, photoY + photoSize / 2, photoSize / 2, 0, Math.PI * 2);
      ctx.clip();
      const ratio = Math.max(photoSize / img.width, photoSize / img.height);
      const w = img.width * ratio;
      const h = img.height * ratio;
      ctx.drawImage(
        img,
        leftColX + (photoSize - w) / 2,
        photoY + (photoSize - h) / 2,
        w,
        h,
      );
      ctx.restore();
    } catch {
      drawInitials();
    }
  } else {
    drawInitials();
  }

  function drawInitials() {
    ctx.save();
    ctx.beginPath();
    ctx.arc(leftColX + photoSize / 2, photoY + photoSize / 2, photoSize / 2, 0, Math.PI * 2);
    ctx.clip();
    const ig = ctx.createLinearGradient(leftColX, photoY, leftColX + photoSize, photoY + photoSize);
    ig.addColorStop(0, g1);
    ig.addColorStop(1, g2);
    ctx.fillStyle = ig;
    ctx.fillRect(leftColX, photoY, photoSize, photoSize);
    ctx.fillStyle = "#ffffff";
    const text = initials(student.name);
    ctx.font = '900 84px "Cairo", "Inter", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, leftColX + photoSize / 2, photoY + photoSize / 2 + 4);
    ctx.restore();
  }

  // Stage chip under photo
  const stageText = student.stage || "—";
  ctx.font = '600 16px "Cairo", "Inter", sans-serif';
  const chipPad = 18;
  const chipTextW = ctx.measureText(stageText).width;
  const chipW = Math.min(photoSize + 20, chipTextW + chipPad * 2);
  const chipH = 36;
  const chipX = leftColX + (photoSize - chipW) / 2;
  const chipY = photoY + photoSize + 22;
  ctx.save();
  roundRectPath(ctx, chipX, chipY, chipW, chipH, chipH / 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.strokeStyle = "rgba(15,23,42,0.12)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = g1;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(stageText, chipX + chipW / 2, chipY + chipH / 2 + 1);
  ctx.restore();

  // ---- Right column: name + meta ----
  const rightX = leftColX + photoSize + 56;
  const rightW = W - rightX - 60;

  // tiny label
  ctx.fillStyle = "#94a3b8";
  ctx.font = '600 12px "Inter", sans-serif';
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText("NAME / الاسم", rightX, bodyTop + 18);

  // Name (auto shrink to fit)
  ctx.fillStyle = "#0f172a";
  const nameDir = isArabic(student.name) ? "rtl" : "ltr";
  ctx.direction = nameDir;
  ctx.textAlign = nameDir === "rtl" ? "right" : "left";
  let nameSize = 48;
  ctx.font = `800 ${nameSize}px "Cairo", "Inter", sans-serif`;
  while (ctx.measureText(student.name).width > rightW && nameSize > 26) {
    nameSize -= 2;
    ctx.font = `800 ${nameSize}px "Cairo", "Inter", sans-serif`;
  }
  const nameX = nameDir === "rtl" ? rightX + rightW : rightX;
  ctx.fillText(student.name, nameX, bodyTop + 70);

  // Divider
  ctx.fillStyle = "rgba(15,23,42,0.08)";
  ctx.fillRect(rightX, bodyTop + 100, rightW, 1);

  // Meta rows
  ctx.direction = "ltr";
  ctx.textAlign = "left";
  ctx.fillStyle = "#94a3b8";
  ctx.font = '600 12px "Inter", sans-serif';
  ctx.fillText("STUDENT ID / الرقم", rightX, bodyTop + 130);
  ctx.fillStyle = "#0f172a";
  ctx.font = '700 26px "Inter", "Cairo", sans-serif';
  ctx.fillText(student.id, rightX, bodyTop + 160);

  ctx.fillStyle = "#94a3b8";
  ctx.font = '600 12px "Inter", sans-serif';
  ctx.fillText("STAGE / المرحلة", rightX, bodyTop + 198);
  ctx.fillStyle = "#0f172a";
  ctx.font = '700 22px "Cairo", "Inter", sans-serif';
  ctx.direction = isArabic(stageText) ? "rtl" : "ltr";
  ctx.textAlign = "left";
  ctx.fillText(stageText, rightX, bodyTop + 228);
  ctx.direction = "ltr";

  // Optional servant / phone
  let metaY = bodyTop + 268;
  if (opts.showServant && student.servant) {
    ctx.fillStyle = "#94a3b8";
    ctx.font = '600 12px "Inter", sans-serif';
    ctx.textAlign = "left";
    ctx.fillText("SERVANT / الخادم", rightX, metaY);
    ctx.fillStyle = "#0f172a";
    ctx.font = '700 18px "Cairo", "Inter", sans-serif';
    ctx.fillText(student.servant, rightX, metaY + 24);
    metaY += 50;
  }
  if (opts.showPhone && student.phone) {
    ctx.fillStyle = "#94a3b8";
    ctx.font = '600 12px "Inter", sans-serif';
    ctx.textAlign = "left";
    ctx.fillText("PHONE / الهاتف", rightX, metaY);
    ctx.fillStyle = "#0f172a";
    ctx.font = '700 18px "Inter", sans-serif';
    ctx.fillText(student.phone, rightX, metaY + 24);
  }

  // ---- QR code card (bottom-right) ----
  const qrSize = 220;
  const qrPad = 18;
  const qrCardW = qrSize + qrPad * 2;
  const qrCardH = qrSize + qrPad * 2 + 28;
  const qrCardX = W - qrCardW - 56;
  const qrCardY = H - qrCardH - 70;

  ctx.save();
  ctx.shadowColor = "rgba(15,23,42,0.16)";
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 10;
  roundRectPath(ctx, qrCardX, qrCardY, qrCardW, qrCardH, 18);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.restore();

  const qrDataUrl = await QRCode.toDataURL(encodeStudentQr(student), {
    margin: 0,
    width: qrSize * 2,
    color: { dark: "#0f172a", light: "#ffffff" },
    errorCorrectionLevel: "M",
  });
  const qrImg = await loadImage(qrDataUrl);
  ctx.drawImage(qrImg, qrCardX + qrPad, qrCardY + qrPad, qrSize, qrSize);

  ctx.fillStyle = "#64748b";
  ctx.font = '600 11px "Inter", sans-serif';
  ctx.textAlign = "center";
  ctx.fillText(
    "SCAN FOR ATTENDANCE",
    qrCardX + qrCardW / 2,
    qrCardY + qrCardH - 12,
  );

  // ---- Footer ----
  ctx.fillStyle = "rgba(15,23,42,0.08)";
  ctx.fillRect(56, H - 48, W - 112, 1);

  ctx.fillStyle = "#94a3b8";
  ctx.font = '500 12px "Inter", sans-serif';
  ctx.textAlign = "left";
  ctx.fillText(
    "This card is the property of the institution · بطاقة شخصية لا تُتداول",
    60,
    H - 22,
  );

  ctx.textAlign = "right";
  ctx.fillText(`#${student.id}`, W - 60, H - 22);

  return canvas;
}

// ---- Export utilities -----------------------------------------------------
function canvasToBlob(canvas: HTMLCanvasElement, type = "image/png"): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("blob failed"))), type);
  });
}

function safeName(s: string) {
  return s.replace(/[^a-z0-9-_\u0600-\u06FF]+/gi, "_").slice(0, 60) || "student";
}

export async function downloadStudentsQrZip(
  students: Student[],
  photos: Record<string, string>,
  opts: CardDisplayOptions = {},
  zipName = "student_qr_cards.zip",
) {
  const zip = new JSZip();
  for (const s of students) {
    const canvas = await renderStudentCard(s, photos[s.id] ?? null, opts);
    const blob = await canvasToBlob(canvas);
    zip.file(`${safeName(s.stage || "no-stage")}/${safeName(s.id)}_${safeName(s.name)}.png`, blob);
  }
  const out = await zip.generateAsync({ type: "blob" });
  triggerDownload(out, zipName);
}

export async function downloadSingleCard(
  student: Student,
  photoDataUrl: string | null,
  opts: CardDisplayOptions = {},
) {
  const canvas = await renderStudentCard(student, photoDataUrl, opts);
  const blob = await canvasToBlob(canvas);
  triggerDownload(blob, `${safeName(student.id)}_${safeName(student.name)}.png`);
}

// ---- PDF export, grouped by stage, 2 cards per A4 page ------------------
export async function downloadStudentsQrPdf(
  students: Student[],
  photos: Record<string, string>,
  opts: CardDisplayOptions = {},
  fileName = "student_cards.pdf",
) {
  // Group by stage
  const grouped = new Map<string, Student[]>();
  const sorted = students.slice().sort((a, b) => {
    const c = (a.stage || "").localeCompare(b.stage || "", "ar");
    if (c !== 0) return c;
    return a.name.localeCompare(b.name, "ar");
  });
  sorted.forEach((s) => {
    const k = s.stage || "—";
    const arr = grouped.get(k) ?? [];
    arr.push(s);
    grouped.set(k, arr);
  });

  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 8;
  const cols = 2;
  const rows = 4;
  const perPage = cols * rows;
  const gapX = 4;
  const gapY = 4;
  const cardW = (pageW - margin * 2 - gapX * (cols - 1)) / cols;
  const cardH = (cardW * H) / W;
  // Ensure the 4 rows fit vertically on A4
  const maxCardH = (pageH - margin * 2 - gapY * (rows - 1)) / rows;
  const scale = Math.min(1, maxCardH / cardH);
  const finalCardW = cardW * scale;
  const finalCardH = cardH * scale;

  let firstPage = true;
  for (const [, list] of grouped) {
    for (let i = 0; i < list.length; i++) {
      const positionOnPage = i % perPage;
      if (positionOnPage === 0) {
        if (!firstPage) pdf.addPage();
        firstPage = false;
      }
      const canvas = await renderStudentCard(list[i], photos[list[i].id] ?? null, opts);
      const img = canvas.toDataURL("image/jpeg", 0.9);
      const col = positionOnPage % cols;
      const row = Math.floor(positionOnPage / cols);
      const x = margin + col * (finalCardW + gapX);
      const y = margin + row * (finalCardH + gapY);
      pdf.addImage(img, "JPEG", x, y, finalCardW, finalCardH, undefined, "FAST");
    }
    // Start next stage on a new page
    firstPage = false;
    // add a page break for next group only if it has items handled by outer loop
  }
  pdf.save(fileName);
}

function triggerDownload(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}
