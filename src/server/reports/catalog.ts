/**
 * Hisobotlar katalogi (docs/pages/admin-reports-auth.md §13; D-85). Sof modul — sahifa va servis birga ishlatadi.
 * PII siyosati: telefon, manzil, pasport, PINFL hech qaysi hisobotda YO'Q (ustunlar ro'yxati shu yerda qat'iy).
 * Jadvallarda ID emas — NOM (D-66); GPA 5 ballik (D-65).
 */
export const REPORT_TYPES = ["students", "tutors", "faculties", "contract_debtors", "attendance_zones", "academic_debtors"] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const isReportType = (v: unknown): v is ReportType => typeof v === "string" && (REPORT_TYPES as readonly string[]).includes(v);

/** `text` — matn; `int` — butun son; `num1`/`num2` — o'nlik (1/2 xona); `pct` — foiz (0–100, 1 xona); `money` — so'm (butun). */
export type ReportColumnKind = "text" | "int" | "num1" | "num2" | "pct" | "money";
export type ReportColumn = { key: string; header: string; kind: ReportColumnKind; width?: number };

export type ReportFilterKey = "faculty" | "course" | "group" | "tutor" | "period";

export type ReportDef = {
  type: ReportType;
  title: string;
  /** Tyutor uchun nom ("Mening …") */
  tutorTitle?: string;
  description: string;
  filters: readonly ReportFilterKey[];
  /** Davr nimaga ta'sir qiladi (UI izohi) */
  periodNote?: string;
  columns: readonly ReportColumn[];
  /** Fayl nomi asosi (lotin, bo'sh joysiz) */
  fileBase: string;
  icon: "graduation" | "users" | "layers" | "fileText" | "calendar" | "xCircle";
};

const N: ReportColumn = { key: "n", header: "№", kind: "int", width: 6 };

export const REPORTS: Record<ReportType, ReportDef> = {
  students: {
    type: "students",
    title: "Talabalar reyestri",
    tutorTitle: "Mening talabalarim reyestri",
    description: "Har talaba: GPA, davomat, qoldirilgan soatlar, qarzdor fanlar, kontrakt qarzi va tyutori.",
    filters: ["faculty", "course", "group", "tutor"],
    icon: "graduation",
    fileBase: "talabalar_reyestri",
    columns: [
      N,
      { key: "fullName", header: "F.I.O.", kind: "text", width: 34 },
      { key: "studentIdNumber", header: "Talaba ID (HEMIS)", kind: "text", width: 16 },
      { key: "faculty", header: "Fakultet", kind: "text", width: 30 },
      { key: "group", header: "Guruh", kind: "text", width: 14 },
      { key: "course", header: "Kurs", kind: "text", width: 9 },
      { key: "payment", header: "To'lov shakli", kind: "text", width: 16 },
      { key: "gpa", header: "GPA (5 ballik)", kind: "num2", width: 10 },
      { key: "attendancePct", header: "Davomat, % (guruh, o'quv yili)", kind: "pct", width: 12 },
      { key: "absentExcused", header: "Qoldirilgan soat: sababli", kind: "int", width: 12 },
      { key: "absentUnexcused", header: "Qoldirilgan soat: sababsiz", kind: "int", width: 12 },
      { key: "debtSubjects", header: "Qarzdor fanlar", kind: "int", width: 10 },
      { key: "contractAmount", header: "Kontrakt summasi, so'm", kind: "money", width: 14 },
      { key: "contractPaid", header: "To'langan, so'm", kind: "money", width: 14 },
      { key: "contractDebt", header: "Kontrakt qarzi, so'm", kind: "money", width: 14 },
      { key: "tutor", header: "Tyutor", kind: "text", width: 30 },
      { key: "visits", header: "Tashriflar", kind: "int", width: 9 },
    ],
  },
  tutors: {
    type: "tutors",
    title: "Tyutorlar kesimi",
    tutorTitle: "Mening ko'rsatkichlarim",
    description: "Har tyutor: guruhlar, biriktirilgan talabalar, yuklama (me'yorga nisbatan) va davr ichidagi tashriflar.",
    filters: ["faculty", "course", "group", "tutor", "period"],
    periodNote: "Davr tashriflar soni va qamroviga ta'sir qiladi.",
    icon: "users",
    fileBase: "tyutorlar_kesimi",
    columns: [
      N,
      { key: "tutor", header: "Tyutor", kind: "text", width: 34 },
      { key: "faculty", header: "Fakultet", kind: "text", width: 30 },
      { key: "groups", header: "Guruhlar", kind: "int", width: 9 },
      { key: "students", header: "Talabalar", kind: "int", width: 10 },
      { key: "norm", header: "Me'yor", kind: "text", width: 10 },
      { key: "load", header: "Yuklama", kind: "text", width: 14 },
      { key: "visits", header: "Tashriflar (davr)", kind: "int", width: 12 },
      { key: "visitedStudents", header: "Tashrif qilingan talabalar (davr)", kind: "int", width: 14 },
      { key: "coverage", header: "Qamrov, %", kind: "pct", width: 10 },
    ],
  },
  faculties: {
    type: "faculties",
    title: "Fakultetlar kesimi",
    description: "Fakultet bo'yicha jamlanma: talabalar, tyutorlar, GPA, davomat, qarzdorlik va tashriflar.",
    filters: ["faculty", "course", "period"],
    periodNote: "Davr faqat tashriflar soniga ta'sir qiladi.",
    icon: "layers",
    fileBase: "fakultetlar_kesimi",
    columns: [
      N,
      { key: "faculty", header: "Fakultet", kind: "text", width: 34 },
      { key: "students", header: "Talabalar", kind: "int", width: 10 },
      { key: "groups", header: "Guruhlar", kind: "int", width: 9 },
      { key: "tutors", header: "Tyutorlar (faol, fakultet bo'yicha)", kind: "int", width: 12 },
      { key: "linkedPct", header: "Tyutorga biriktirilgan, %", kind: "pct", width: 12 },
      { key: "avgGpa", header: "O'rtacha GPA", kind: "num2", width: 10 },
      { key: "lowGpa", header: "Past GPA (< 3.0)", kind: "int", width: 10 },
      { key: "debtors", header: "Qarzdor fanli talabalar", kind: "int", width: 12 },
      { key: "avgAttendance", header: "O'rtacha davomat, %", kind: "pct", width: 11 },
      { key: "redAttendance", header: "Davomat < 75% talabalar", kind: "int", width: 12 },
      { key: "contractDebtors", header: "Kontrakt qarzdorlari", kind: "int", width: 12 },
      { key: "contractDebt", header: "Kontrakt qarzi, so'm", kind: "money", width: 16 },
      { key: "visits", header: "Tashriflar (davr)", kind: "int", width: 11 },
    ],
  },
  contract_debtors: {
    type: "contract_debtors",
    title: "Kontrakt qarzdorlari",
    description: "Oxirgi o'quv yili kontrakti bo'yicha qarzi bor talabalar — qarz kamayish tartibida.",
    filters: ["faculty", "course", "group", "tutor"],
    icon: "fileText",
    fileBase: "kontrakt_qarzdorlari",
    columns: [
      N,
      { key: "fullName", header: "F.I.O.", kind: "text", width: 34 },
      { key: "studentIdNumber", header: "Talaba ID (HEMIS)", kind: "text", width: 16 },
      { key: "faculty", header: "Fakultet", kind: "text", width: 30 },
      { key: "group", header: "Guruh", kind: "text", width: 14 },
      { key: "course", header: "Kurs", kind: "text", width: 9 },
      { key: "contractAmount", header: "Kontrakt summasi, so'm", kind: "money", width: 14 },
      { key: "contractPaid", header: "To'langan, so'm", kind: "money", width: 14 },
      { key: "paidPct", header: "To'langan, %", kind: "pct", width: 10 },
      { key: "contractDebt", header: "Qarz, so'm", kind: "money", width: 14 },
      { key: "tutor", header: "Tyutor", kind: "text", width: 30 },
    ],
  },
  attendance_zones: {
    type: "attendance_zones",
    title: "Davomat hududlari",
    description: "Guruhlar kesimida davomat foizi va hududi: yashil (≥ 85%), sariq (75–85%), qizil (< 75%).",
    filters: ["faculty", "course", "group", "tutor", "period"],
    periodNote: "Davr — davomat hisoblanadigan kunlar oralig'i.",
    icon: "calendar",
    fileBase: "davomat_hududlari",
    columns: [
      N,
      { key: "group", header: "Guruh", kind: "text", width: 14 },
      { key: "faculty", header: "Fakultet", kind: "text", width: 30 },
      { key: "course", header: "Kurs", kind: "text", width: 9 },
      { key: "tutor", header: "Tyutor", kind: "text", width: 30 },
      { key: "students", header: "Talabalar", kind: "int", width: 10 },
      { key: "attendancePct", header: "Davomat, %", kind: "pct", width: 10 },
      { key: "zone", header: "Hudud", kind: "text", width: 16 },
      { key: "days", header: "Qayd etilgan kunlar", kind: "int", width: 11 },
    ],
  },
  academic_debtors: {
    type: "academic_debtors",
    title: "Qarzdor fanli talabalar",
    description: "Oxirgi yopilgan o'quv yili bo'yicha akademik qarzi bor talabalar — qarzdor fanlar soni bo'yicha.",
    filters: ["faculty", "course", "group", "tutor"],
    icon: "xCircle",
    fileBase: "qarzdor_fanli_talabalar",
    columns: [
      N,
      { key: "fullName", header: "F.I.O.", kind: "text", width: 34 },
      { key: "studentIdNumber", header: "Talaba ID (HEMIS)", kind: "text", width: 16 },
      { key: "faculty", header: "Fakultet", kind: "text", width: 30 },
      { key: "group", header: "Guruh", kind: "text", width: 14 },
      { key: "course", header: "Kurs", kind: "text", width: 9 },
      { key: "debtSubjects", header: "Qarzdor fanlar", kind: "int", width: 10 },
      { key: "gpa", header: "GPA (5 ballik)", kind: "num2", width: 10 },
      { key: "absentUnexcused", header: "Sababsiz qoldirgan soat", kind: "int", width: 12 },
      { key: "tutor", header: "Tyutor", kind: "text", width: 30 },
    ],
  },
};

/** Taqiqlangan (PII) ustun kalitlari — testlar shu ro'yxat bilan tekshiradi. */
export const PII_FORBIDDEN_KEYS = ["phone", "address", "passport", "pinfl", "email", "birthDate"] as const;

export const ZONE_LABEL = { good: "Yashil (≥ 85%)", warn: "Sariq (75–85%)", bad: "Qizil (< 75%)", none: "Qayd yo'q" } as const;
export type AttendanceZoneKey = keyof typeof ZONE_LABEL;

export const EXPORT_FORMATS = ["xlsx", "csv"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

/** Sinxron eksport chegarasi (D-85): ko'p bo'lsa — filtrlarni toraytirish. */
export const EXPORT_MAX_ROWS = 20_000;
