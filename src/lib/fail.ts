/**
 * A few failures are thrown from plain modules that have no access to the translation helper.
 * They throw a short code; this turns it into the sentence the student reads. Anything not in
 * the map is already a human sentence and is passed through unchanged.
 */
const MAP: Record<string, { ar: string; en: string }> = {
  "yt-no-transcript": {
    ar: "الفيديو ده مرجّعش كلام — يمكن يكون خاص أو مفيهوش كلام مسموع. جرّب فيديو تاني.",
    en: "That video returned no transcript — it may be private or have no speech. Try another video.",
  },
  "audio-read-failed": {
    ar: "مقدرتش أقرأ ملف التسجيل من الجهاز. اختاره تاني وجرّب.",
    en: "Couldn't read the recording from this device. Pick it again and retry.",
  },
};

export const humanFail = (msg: string, lang: string): string => {
  const hit = MAP[msg.trim()];
  if (!hit) return msg;
  return lang === "ar" ? hit.ar : hit.en;
};
