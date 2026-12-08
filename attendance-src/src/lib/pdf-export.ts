// PDF exports — jsPDF + autoTable with Arabic font + reshaping.
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { applyArabicFont, shape, shapeRow } from "./pdf-arabic";

export interface PdfTable {
  title: string;
  headers: string[];
  rows: Array<Array<string | number>>;
}

export async function generatePdf(
  title: string,
  subtitle: string,
  tables: PdfTable[],
  fileName: string,
) {
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const hasArabic = await applyArabicFont(doc);
  const font = hasArabic ? "Amiri" : "helvetica";

  doc.setFont(font, "normal");
  doc.setFontSize(16);
  doc.text(shape(title), 200, 18, { align: "right" });
  doc.setFontSize(10);
  doc.setTextColor(120);
  doc.text(shape(subtitle), 200, 25, { align: "right" });
  doc.setTextColor(0);

  let cursor = 32;
  for (const t of tables) {
    doc.setFont(font, "normal");
    doc.setFontSize(12);
    doc.text(shape(t.title), 200, cursor, { align: "right" });
    autoTable(doc, {
      startY: cursor + 3,
      head: [shapeRow(t.headers)],
      body: t.rows.map(shapeRow),
      styles: {
        font,
        fontStyle: "normal",
        fontSize: 9,
        cellPadding: 2,
        halign: "right",
      },
      headStyles: {
        font,
        fontStyle: "normal",
        fillColor: [15, 23, 42],
        textColor: 255,
        halign: "right",
      },
      theme: "striped",
    });
    // @ts-expect-error autotable adds lastAutoTable to doc
    cursor = (doc.lastAutoTable?.finalY ?? cursor + 20) + 10;
    if (cursor > 270) {
      doc.addPage();
      cursor = 18;
    }
  }
  doc.save(fileName);
  const blob = doc.output("blob") as Blob;
  return blob;
}
