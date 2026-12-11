/**
 * B1 — `metric_defs` seed: monitoring 9 tab (§9.2 `/monitoring/:tab` id'lari), dashboard va KPI avtomatik mezonlari
 * (§7.10: 656 1.1 qamrov, 2.1 davomat, 2.2 o'zlashtirish …; 501 V.c `visits.coverage_pct`).
 * Kalitlar barqaror (snapshot va KPI `auto_metric` shularga tayanadi) — nomini o'zgartirish mumkin, kalitni emas.
 */
import type { I18n } from "../schema/_shared";

export type MetricDefSeed = { key: string; name: I18n; unit: "count" | "pct" | "gpa" | "hours" | "days" | "ratio" | "index"; tab: string; higherIsBetter: boolean };

const m = (key: string, uz: string, unit: MetricDefSeed["unit"], tab: string, higherIsBetter = true): MetricDefSeed => ({
  key,
  name: { uz },
  unit,
  tab,
  higherIsBetter,
});

export const METRIC_DEFS: readonly MetricDefSeed[] = [
  // students — Talabalar
  m("students.total", "Jami talabalar", "count", "students"),
  m("students.male", "O'g'il bolalar", "count", "students"),
  m("students.female", "Qiz bolalar", "count", "students"),
  m("students.at_home", "Uyda yashaydi", "count", "students"),
  m("students.dorm", "Yotoqxonada", "count", "students"),
  m("students.rent", "Ijarada", "count", "students"),
  m("students.grant", "Grant asosida", "count", "students"),
  m("students.contract", "Kontrakt asosida", "count", "students"),
  // logins — Tizimga kirish
  m("logins.last_days_ago", "Oxirgi kirishdan beri (kun)", "days", "logins", false),
  m("logins.month", "Oylik kirishlar", "count", "logins"),
  m("logins.semester", "Semestrdagi kirishlar", "count", "logins"),
  // tasks — System Task
  m("tasks.total", "Jami vazifalar", "count", "tasks"),
  m("tasks.done", "Bajarilgan vazifalar", "count", "tasks"),
  m("tasks.undone", "Bajarilmagan vazifalar", "count", "tasks", false),
  // academic — O'zlashtirish
  m("academic.passed", "O'zlashtirganlar", "count", "academic"),
  m("academic.debt", "Akademik qarzdorlar", "count", "academic", false),
  m("academic.gpa_avg", "O'rtacha GPA", "gpa", "academic"),
  m("academic.passed_pct", "O'zlashtirish ulushi", "pct", "academic"),
  m("academic.gpa_low", "GPA < 3.0", "count", "academic", false),
  // attendance — Davomat
  m("attendance.daily_pct", "Kunlik davomat", "pct", "attendance"),
  m("attendance.monthly_pct", "Oylik davomat", "pct", "attendance"),
  m("attendance.low", "Past davomat (< 75%)", "count", "attendance", false),
  // status — Talaba holati
  m("status.disciplinary", "Intizomiy chora", "count", "status", false),
  m("status.expelled", "Chetlatilgan", "count", "status", false),
  m("status.dropped", "Qoldirilgan", "count", "status", false),
  m("status.academic_leave", "Akademik ta'til", "count", "status", false),
  m("status.mobility", "Akademik mobillik", "count", "status"),
  // social — Ijtimoiy himoya
  m("social.orphan", "Yetim", "count", "social"),
  m("social.disabled", "Nogironligi bor", "count", "social"),
  m("social.no_parental_care", "Ota-ona qaramog'isiz", "count", "social"),
  m("social.military_child", "Harbiy xizmatchi farzandi", "count", "social"),
  m("social.registry", "Ijtimoiy himoya reyestrida", "count", "social"),
  // contract — Kontrakt to'lovi
  m("contract.total", "Kontraktdagilar", "count", "contract"),
  m("contract.unpaid", "To'lamaganlar", "count", "contract", false),
  m("contract.paid_lt25", "To'lov < 25%", "count", "contract", false),
  m("contract.paid_25", "To'lov 25–49%", "count", "contract", false),
  m("contract.paid_50", "To'lov 50–74%", "count", "contract"),
  m("contract.paid_75", "To'lov 75–99%", "count", "contract"),
  m("contract.paid_100", "To'lov 100%", "count", "contract"),
  m("contract.paid_pct", "Kontrakt to'lov darajasi", "pct", "contract"),
  // visits — Home Visit (ERP tashriflari asosiy manba)
  m("visits.month", "Oylik tashriflar", "count", "visits"),
  m("visits.per_student", "Talabaga o'rtacha tashrif", "ratio", "visits"),
  m("visits.coverage_pct", "Tashrif qamrovi", "pct", "visits"),
  m("visits.not_visited", "Tashrif etilmagan talabalar", "count", "visits", false),
  // dashboard
  m("tutor.load", "Tyutor yuklamasi (talaba)", "count", "dashboard"),
  m("tutor.groups", "Tyutor guruhlari", "count", "dashboard"),
  m("social.activity_index", "Ijtimoiy faollik indeksi", "index", "dashboard"),
  m("social.activity_coverage_pct", "Ijtimoiy faollik qamrovi", "pct", "dashboard"),
  m("risk.high", "Yuqori xavfli talabalar", "count", "dashboard", false),
  m("risk.medium", "O'rta xavfli talabalar", "count", "dashboard", false),
  // kpi — avtomatik mezonlar manbasi (§7.10; kalitlar N1 fiksturalari bilan bir xil: docs/kpi/NORMATIVE-SPEC.md)
  // `visits.coverage_pct` va `social.activity_index` yuqorida (visits / dashboard)
  // D-120: 501 V.c — admin tashrif normalari bo'yicha bajarilish (faqat qabul qilingan tashriflar)
  m("visits.norm_fulfillment_pct", "Tashrif normasi bajarilishi", "pct", "kpi"),
  m("spirit.lessons_pct", "Ma'naviyat soatlari qamrovi", "pct", "kpi"),
  m("attendance.avg_pct", "O'rtacha davomat", "pct", "kpi"),
  m("academic.no_debt_pct", "Akademik qarzsiz talabalar ulushi", "pct", "kpi"),
  m("training.hours", "Malaka oshirish (soat)", "hours", "kpi"),
  m("system.usage_score", "Tizimdan foydalanish bali", "index", "kpi"),
];
