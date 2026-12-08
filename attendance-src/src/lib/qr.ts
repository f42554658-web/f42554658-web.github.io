import type { Student } from "./db";

export type ParsedQr = Pick<Student, "id" | "name" | "stage">;

/**
 * Accepts QR payloads in many shapes. We try hardest to recover ID + Name (+ Stage).
 *  - JSON:  {"id":"123","name":"Ahmed","stage":"Grade 5"}
 *  - Delimited (comma, Arabic comma، semicolon, pipe, tab, newline): 123,Ahmed,Grade 5
 *  - key=value pairs: id=123;name=Ahmed;stage=Grade 5
 *  - Labeled lines: "ID: 123\nName: Ahmed\nStage: Grade 5"
 */
export function parseQrPayload(raw: string): ParsedQr | null {
  if (!raw) return null;
  // Strip BOM, zero-width chars, and trim
  const text = raw
    .replace(/^\uFEFF/, "")
    .replace(/[\u200B-\u200F\u202A-\u202E]/g, "")
    .trim();
  if (!text) return null;

  // 1) JSON
  if (text.startsWith("{") || text.startsWith("[")) {
    try {
      const obj = JSON.parse(text);
      const o = Array.isArray(obj) ? obj[0] : obj;
      const r = pickFields(o);
      if (r) return r;
    } catch {
      /* fall through */
    }
  }

  // 2) Labeled / key=value (id: 1, name: x, stage: y) — also supports Arabic labels
  const labeled = parseLabeled(text);
  if (labeled) return labeled;

  // 3) Delimited (try common separators in order of specificity)
  const seps = ["\n", "\t", "|", ";", "،", ","];
  for (const sep of seps) {
    if (text.includes(sep)) {
      const parts = text
        .split(sep)
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length >= 2) {
        const [id, name, ...rest] = parts;
        return { id, name, stage: rest.join(" ").trim() };
      }
    }
  }

  // 4) Single token — treat as ID only, name = ID
  if (/^\S+$/.test(text)) return { id: text, name: text, stage: "" };

  return null;
}

function pickFields(o: Record<string, unknown>): ParsedQr | null {
  if (!o || typeof o !== "object") return null;
  const get = (...keys: string[]) => {
    for (const k of keys) {
      const v = (o as Record<string, unknown>)[k];
      if (v !== undefined && v !== null && String(v).trim()) return String(v).trim();
    }
    return "";
  };
  const id = get("id", "ID", "Id", "studentId", "student_id", "code", "رقم", "الرقم");
  const name = get("name", "Name", "fullName", "full_name", "studentName", "اسم", "الاسم");
  const stage = get("stage", "Stage", "grade", "Grade", "class", "Class", "level", "المرحلة", "الصف");
  if (id && name) return { id, name, stage };
  return null;
}

function parseLabeled(text: string): ParsedQr | null {
  // Split into pairs by lines OR ; OR , when key=value pattern detected
  const candidates = text.split(/[\n;]+/).flatMap((line) =>
    /[:=]/.test(line) ? [line] : line.split(/,(?=[^,]*[:=])/),
  );
  const obj: Record<string, string> = {};
  let matched = 0;
  for (const part of candidates) {
    const m = part.match(/^\s*([A-Za-z_\u0600-\u06FF]+)\s*[:=]\s*(.+)\s*$/);
    if (m) {
      obj[m[1].toLowerCase()] = m[2].trim();
      matched++;
    }
  }
  if (matched < 2) return null;
  const id = obj.id || obj.code || obj["رقم"] || obj["الرقم"] || "";
  const name = obj.name || obj["اسم"] || obj["الاسم"] || "";
  const stage =
    obj.stage || obj.grade || obj.class || obj.level || obj["المرحلة"] || obj["الصف"] || "";
  if (id && name) return { id, name, stage };
  return null;
}
