// Word (.docx) export for simple tables — generated in the browser.
import {
  Document, Packer, Paragraph, Table, TableRow, TableCell, TextRun,
  WidthType, AlignmentType, BorderStyle, ShadingType, HeadingLevel,
} from "docx";

export interface WordTable {
  title: string;
  headers: string[];
  rows: Array<Array<string | number>>;
}

const border = { style: BorderStyle.SINGLE, size: 1, color: "CCCCCC" };
const borders = { top: border, bottom: border, left: border, right: border };

function cell(text: string, width: number, head = false) {
  return new TableCell({
    borders,
    width: { size: width, type: WidthType.DXA },
    ...(head ? { shading: { fill: "E2E8F0", type: ShadingType.CLEAR, color: "auto" } } : {}),
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    children: [
      new Paragraph({
        bidirectional: true,
        alignment: AlignmentType.RIGHT,
        children: [new TextRun({ text, bold: head, rightToLeft: true })],
      }),
    ],
  });
}

export async function generateWord(
  title: string,
  subtitle: string,
  tables: WordTable[],
  fileName: string,
) {
  const children: Array<Paragraph | Table> = [
    new Paragraph({
      bidirectional: true,
      alignment: AlignmentType.RIGHT,
      heading: HeadingLevel.HEADING_1,
      children: [new TextRun({ text: title, bold: true, rightToLeft: true })],
    }),
    new Paragraph({
      bidirectional: true,
      alignment: AlignmentType.RIGHT,
      children: [new TextRun({ text: subtitle, color: "666666", rightToLeft: true })],
    }),
  ];

  for (const t of tables) {
    const total = 9360;
    const w = Math.floor(total / Math.max(1, t.headers.length));
    const widths = t.headers.map(() => w);
    children.push(
      new Paragraph({
        bidirectional: true,
        alignment: AlignmentType.RIGHT,
        spacing: { before: 240, after: 120 },
        children: [new TextRun({ text: t.title, bold: true, size: 26, rightToLeft: true })],
      }),
      new Table({
        width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
        columnWidths: widths,
        visuallyRightToLeft: true,
        rows: [
          new TableRow({ children: t.headers.map((h, i) => cell(String(h), widths[i], true)) }),
          ...t.rows.map(
            (r) => new TableRow({ children: r.map((c, i) => cell(String(c ?? ""), widths[i] ?? w)) }),
          ),
        ],
      }),
    );
  }

  const doc = new Document({
    styles: { default: { document: { run: { font: "Arial", size: 22 } } } },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1134, right: 1134, bottom: 1134, left: 1134 },
          },
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
  return blob;
}
