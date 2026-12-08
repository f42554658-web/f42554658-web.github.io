import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Lang = "ar" | "en";

const dict = {
  // nav
  nav_home: { ar: "الرئيسية", en: "Home" },
  nav_scan: { ar: "مسح", en: "Scan" },
  nav_students: { ar: "المخدومون", en: "Students" },
  nav_servants: { ar: "الخدام", en: "Servants" },
  nav_activities: { ar: "النشاطات", en: "Activities" },
  nav_coupons: { ar: "الكوبونات", en: "Coupons" },
  nav_qrcodes: { ar: "البطاقات", en: "Cards" },
  nav_sessions: { ar: "التقارير", en: "Reports" },
  nav_settings: { ar: "الإعدادات", en: "Settings" },

  // common
  cancel: { ar: "إلغاء", en: "Cancel" },
  save: { ar: "حفظ", en: "Save" },
  edit: { ar: "تعديل", en: "Edit" },
  close: { ar: "إغلاق", en: "Close" },
  delete: { ar: "حذف", en: "Delete" },
  add: { ar: "إضافة", en: "Add" },
  search: { ar: "بحث…", en: "Search…" },
  all_stages: { ar: "كل المراحل", en: "All stages" },
  all_levels: { ar: "كل المستويات", en: "All levels" },
  active: { ar: "نشطة", en: "ACTIVE" },
  language: { ar: "English", en: "العربية" },
  show_more: { ar: "عرض المزيد", en: "Show more" },
  show_less: { ar: "عرض أقل", en: "Show less" },
  confirm: { ar: "تأكيد", en: "Confirm" },
  visited: { ar: "تم الافتقاد", en: "Visited" },
  export_excel: { ar: "Excel", en: "Excel" },
  export_pdf: { ar: "PDF", en: "PDF" },

  // dashboard
  tag_offline: { ar: "بدون إنترنت · يعمل في أي مكان", en: "Offline · Works anywhere" },
  app_title: { ar: "إدارة الخدمة", en: "Service Manager" },
  app_desc: {
    ar: "إدارة حضور المخدومين والخدام في الخدمة الكنسية.",
    en: "Manage church service attendance.",
  },
  stat_students: { ar: "إجمالي المخدومين", en: "Total" },
  stat_regular: { ar: "المنتظمون", en: "Regular" },
  stat_missed: { ar: "يحتاجون افتقاد", en: "Need follow-up" },
  stat_birthdays: { ar: "مواليد الشهر", en: "Birthdays" },
  stat_sessions: { ar: "الجلسات", en: "Sessions" },
  stat_scans: { ar: "المسحات", en: "Scans" },
  current_session: { ar: "الجلسة الحالية", en: "Current session" },
  this_friday: { ar: "جمعة هذا الأسبوع", en: "This Friday" },
  session_of: { ar: "جلسة", en: "Session" },
  active_session: { ar: "جلسة نشطة", en: "Active session" },
  tap_continue: { ar: "اضغط للمتابعة", en: "tap to continue scanning" },
  start_session: { ar: "ابدأ جلسة", en: "Start a session" },
  open_camera: { ar: "افتح الكاميرا وابدأ المسح", en: "Open camera and begin scanning" },
  manage_students: { ar: "إدارة المخدومين", en: "Manage" },
  import_roster: { ar: "استيراد من Excel", en: "Import from Excel" },
  sessions_exports: { ar: "التقارير والتصدير", en: "Reports & exports" },
  download_per: { ar: "تنزيل Excel الشهر", en: "Download monthly Excel" },
  supported_formats: { ar: "صيغ QR المدعومة", en: "Supported QR formats" },
  data_local: {
    ar: "جميع البيانات محفوظة على هذا الجهاز فقط.",
    en: "All data stays on this device.",
  },
  missed_list: { ar: "قائمة الافتقاد (غياب جمعتين متتاليتين)", en: "Follow-up (2+ consecutive)" },
  no_missed: { ar: "لا يوجد افتقاد حالياً 🎉", en: "No follow-up needed 🎉" },
  birthdays_this_month: { ar: "أعياد ميلاد الشهر", en: "Birthdays this month" },
  no_birthdays: { ar: "لا يوجد أعياد ميلاد هذا الشهر.", en: "No birthdays this month." },
  regulars_list: { ar: "المنتظمون (4 جمعات متتالية)", en: "Regulars (4 consecutive)" },
  no_regulars: { ar: "لا أحد أكمل 4 جمعات متتالية بعد.", en: "Nobody has 4 consecutive Fridays yet." },
  reg_same_month: { ar: "منتظمو الشهر بالكامل", en: "Full-month regulars" },
  reg_cross_month: { ar: "منتظمو شهرين متتاليين (تتابع مستمر)", en: "Two-month steady streak" },
  honor_all_btn: { ar: "تم تكريم الجميع وبدء دورة جديدة 🎁", en: "All honored — start new cycle 🎁" },
  honor_confirm: {
    ar: "تأكيد التكريم الجماعي؟ من أكمل 4 جمعات يبدأ دورة جديدة من الجمعة القادمة، ومن كان أقل من 4 يحتفظ برصيده المتواصل.",
    en: "Confirm group honoring? 4-Friday regulars start a new cycle; unfinished streaks are kept.",
  },
  honored_toast: { ar: "تم تسجيل التكريم — بدأت دورة جديدة 🎁", en: "Honoring recorded — new cycle started 🎁" },
  split_note: { ar: "التقسيمة", en: "Split" },
  attendance_chart: { ar: "نسبة الحضور — آخر 8 جمعات", en: "Attendance — last 8 Fridays" },
  stage_breakdown: { ar: "الحضور حسب المرحلة", en: "By stage" },

  // scan
  start_a_session: { ar: "ابدأ جلسة جديدة", en: "Start a session" },
  name_then_scan: { ar: "أدخل اسم الجلسة ثم ابدأ المسح.", en: "Name your session, then begin scanning." },
  session_name: { ar: "اسم الجلسة", en: "Session name" },
  session_name_ph: { ar: "مثال: جمعة 2/4", en: "e.g. Friday 2/4" },
  stage_opt: { ar: "المرحلة (اختياري)", en: "Stage (optional)" },
  stage_ph: { ar: "مثال: الإعدادي", en: "e.g. Middle" },
  exceptional_session: { ar: "جلسة استثنائية (لا تُحسب)", en: "Exceptional (not counted)" },
  start: { ar: "ابدأ الجلسة", en: "Start session" },
  view_past: { ar: "عرض التقارير السابقة ←", en: "View reports →" },
  scanning: { ar: "جارٍ المسح", en: "Scanning" },
  scanned_count: { ar: "تم مسح", en: "scanned" },
  end: { ar: "إنهاء", en: "End" },
  end_confirm: { ar: "إنهاء الجلسة؟", en: "End this session?" },
  session_ended: { ar: "تم إنهاء الجلسة", en: "Session ended" },
  session_name_req: { ar: "اسم الجلسة مطلوب", en: "Session name required" },
  invalid_qr: { ar: "صيغة QR غير صحيحة", en: "Invalid QR format" },
  already_scanned: { ar: "تم مسحه مسبقاً", en: "already scanned" },
  by_stage: { ar: "حسب المرحلة", en: "By stage" },
  recent_scans: { ar: "آخر المسحات", en: "Recent scans" },
  no_scans: { ar: "لا توجد مسحات بعد.", en: "No scans yet." },

  // students
  students: { ar: "المخدومون", en: "Students" },
  servants_p: { ar: "الخدام", en: "Servants" },
  students_count: { ar: "مخدوم", en: "students" },
  servants_count: { ar: "خادم", en: "servants" },
  stages_count: { ar: "مرحلة", en: "stages" },
  import_title: { ar: "استيراد قائمة المخدومين", en: "Import roster" },
  import_servants_title: { ar: "استيراد قائمة الخدام", en: "Import servants" },
  import_desc: {
    ar: "Excel/CSV بأعمدة: id, name, stage, level, phone, address, birthDate, servant",
    en: "Excel/CSV: id, name, stage, level, phone, address, birthDate, servant",
  },
  import_file: { ar: "استيراد ملف", en: "Import file" },
  template: { ar: "نموذج", en: "Template" },
  add_manual: { ar: "إضافة يدوية", en: "Add manually" },
  edit_person: { ar: "تعديل البيانات", en: "Edit details" },
  id: { ar: "الرقم", en: "ID" },
  name: { ar: "الاسم", en: "Name" },
  stage_full: { ar: "المرحلة", en: "Stage" },
  level: { ar: "المستوى", en: "Level" },
  phone: { ar: "الهاتف", en: "Phone" },
  address: { ar: "العنوان", en: "Address" },
  birth_date: { ar: "تاريخ الميلاد", en: "Birth date" },
  servant: { ar: "الخادم المسؤول", en: "Servant" },
  notes: { ar: "ملاحظات", en: "Notes" },
  search_ph: { ar: "بحث بالاسم أو الرقم أو المرحلة…", en: "Search…" },
  no_students: { ar: "لا يوجد مخدومون. ابدأ بالاستيراد.", en: "No students yet." },
  no_servants: { ar: "لا يوجد خدام بعد.", en: "No servants yet." },
  id_name_req: { ar: "الرقم والاسم مطلوبان", en: "ID and name required" },
  imported_n: { ar: "تم استيراد", en: "Imported" },
  no_valid_rows: { ar: "لا توجد صفوف صالحة.", en: "No valid rows." },
  student_added: { ar: "تمت الإضافة", en: "Added" },
  saved: { ar: "تم الحفظ", en: "Saved" },

  // servants attendance
  manual_attendance: { ar: "تسجيل حضور يدوي", en: "Manual attendance" },
  mark_present: { ar: "تسجيل حضور", en: "Mark present" },
  confirm_attendance: { ar: "تأكيد الحضور", en: "Confirm attendance" },
  servants_session_started: { ar: "بدأت جلسة الخدام", en: "Servants session started" },

  // reports
  sessions: { ar: "التقارير", en: "Reports" },
  total_export: { ar: "بالمجمل · صدّر Excel الشهر", en: "total · export monthly" },
  no_sessions: { ar: "لا توجد جلسات بعد.", en: "No sessions yet." },
  excel: { ar: "Excel", en: "Excel" },
  monthly_excel: { ar: "تصدير Excel الشهر", en: "Export monthly Excel" },
  monthly_pdf: { ar: "تصدير PDF الشهر", en: "Export monthly PDF" },
  excel_downloaded: { ar: "تم التنزيل", en: "Downloaded" },
  delete_session_confirm: { ar: "حذف الجلسة وكل مسحاتها؟", en: "Delete session and scans?" },
  backup: { ar: "نسخة احتياطية", en: "Backup" },
  download_backup: { ar: "تنزيل Backup.json", en: "Download Backup.json" },
  restore_backup: { ar: "استعادة من ملف", en: "Restore from file" },
  restored: { ar: "تم الدمج بنجاح", en: "Merged successfully" },
  archives: { ar: "الأرشيف", en: "Archives" },
  no_archives: { ar: "لا يوجد أرشيف بعد. يتم الأرشفة تلقائياً بعد 4 جمع.", en: "No archives yet." },
  archived_on: { ar: "تمت الأرشفة", en: "Archived" },
  download_archive: { ar: "تحميل تقرير الشهر", en: "Download month report" },
  per_session_export: { ar: "تصدير الجلسة", en: "Export session" },

  // activities
  activities: { ar: "النشاطات", en: "Activities" },
  new_activity: { ar: "نشاط جديد", en: "New activity" },
  activity_name: { ar: "اسم النشاط", en: "Activity name" },
  activity_name_ph: { ar: "مثال: رحلة الإسكندرية", en: "e.g. Alexandria trip" },
  no_activities: { ar: "لا توجد نشاطات بعد.", en: "No activities yet." },
  delete_activity_confirm: { ar: "حذف النشاط وكل مسحاته؟", en: "Delete activity and scans?" },

  // rewards
  rewards_cycles: { ar: "دورات المكافآت السابقة", en: "Past reward cycles" },
  closed_on: { ar: "أُغلقت في", en: "Closed on" },
  no_cycles: { ar: "لم تُغلق أي دورة بعد.", en: "No reward cycles closed yet." },

  // settings
  settings: { ar: "الإعدادات", en: "Settings" },
  dark_mode: { ar: "الوضع الليلي", en: "Dark mode" },
  language_setting: { ar: "اللغة", en: "Language" },
  about: { ar: "عن التطبيق", en: "About" },
  about_desc: {
    ar: "تطبيق يعمل بدون إنترنت (IndexedDB)، يدعم أكثر من 1000 شخص.",
    en: "Offline-first app (IndexedDB), supports 1000+ people.",
  },
  data_safety: { ar: "سلامة البيانات", en: "Data safety" },
  data_safety_desc: {
    ar: "لا يتم حذف أو مسح بياناتك الحالية عند تحديث التطبيق. يُنصح بأخذ نسخة احتياطية بشكل دوري.",
    en: "Your existing data is preserved across updates. Back up regularly.",
  },
  cleanup_year: { ar: "حذف بيانات أقدم من سنة", en: "Delete data older than 1 year" },
  cleanup_confirm: { ar: "سيتم حذف الجلسات والأرشيف الأقدم من 12 شهر. متابعة؟", en: "Sessions and archives older than 12 months will be deleted. Continue?" },
  cleanup_done: { ar: "تم التنظيف", en: "Cleanup done" },

  // visit-all & manual attendance & sync
  visit_all: { ar: "تم افتقاد الكل", en: "Mark all visited" },
  visit_all_confirm: { ar: "تأكيد افتقاد كل المعروضين؟", en: "Mark all displayed as visited?" },
  visited_n: { ar: "تم افتقاد", en: "Visited" },
  manual_lookup: { ar: "تسجيل يدوي — بحث بالاسم/الكود/الهاتف/العنوان", en: "Manual entry — search name/ID/phone/address" },
  manual_search_ph: { ar: "ابحث…", en: "Search…" },
  no_results: { ar: "لا توجد نتائج", en: "No results" },
  sync_online: { ar: "متصل — تمت المزامنة", en: "Online — synced" },
  sync_syncing: { ar: "جاري المزامنة…", en: "Syncing…" },
  sync_offline: { ar: "بدون اتصال — يعمل محلياً", en: "Offline — local only" },
  sync_synced_at: { ar: "تمت المزامنة", en: "Synced" },
  sync_never: { ar: "لم تتم المزامنة بعد", en: "Not synced yet" },
  sync_error: { ar: "تعذرت المزامنة", en: "Sync failed" },
  sync_retry: { ar: "اضغط لإعادة المحاولة", en: "tap to retry" },
  sync_section: { ar: "المزامنة", en: "Sync" },
  sync_pending: { ar: "في الانتظار للإرسال", en: "Waiting to send" },
  sync_now: { ar: "مزامنة الآن", en: "Sync now" },
  sync_nothing_waiting: { ar: "لا شيء في الانتظار", en: "nothing waiting" },
  sync_other_portal: { ar: "بوابة أخرى", en: "other portal" },
  sync_need_password: { ar: "افتح البوابة بكلمة سرها ليُرسل ما في الانتظار", en: "unlock the portal to send what is waiting" },
};

type Key = keyof typeof dict;

interface I18nCtx {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (k: Key) => string;
  dir: "rtl" | "ltr";
}

const Ctx = createContext<I18nCtx | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("ar");

  useEffect(() => {
    const saved = (typeof window !== "undefined" && localStorage.getItem("lang")) as Lang | null;
    if (saved === "ar" || saved === "en") setLangState(saved);
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  }, [lang]);

  const setLang = (l: Lang) => {
    setLangState(l);
    try { localStorage.setItem("lang", l); } catch { /* */ }
  };

  const t = (k: Key) => dict[k]?.[lang] ?? String(k);

  return (
    <Ctx.Provider value={{ lang, setLang, t, dir: lang === "ar" ? "rtl" : "ltr" }}>
      {children}
    </Ctx.Provider>
  );
}

export function useI18n() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useI18n must be used inside I18nProvider");
  return c;
}

export function LangToggle({ className = "" }: { className?: string }) {
  const { lang, setLang, t } = useI18n();
  return (
    <button
      type="button"
      onClick={() => setLang(lang === "ar" ? "en" : "ar")}
      className={
        "rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold hover:bg-accent " +
        className
      }
      aria-label="Toggle language"
    >
      {t("language")}
    </button>
  );
}
