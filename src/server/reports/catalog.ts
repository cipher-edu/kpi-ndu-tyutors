/**
 * Hisobotlar katalogi (docs/pages/admin-reports-auth.md §13; D-85). Sof modul — sahifa va servis birga ishlatadi.
 * PII siyosati: telefon, manzil, pasport, PINFL hech qaysi hisobotda YO'Q (ustunlar ro'yxati shu yerda qat'iy).
 * Jadvallarda ID emas — NOM (D-66); GPA 5 ballik (D-65).
 */
export const REPORT_TYPES = [
  "students",
  "tutors",
  "faculties",
  "contract_debtors",
  // D-130: kontrakt qarzdorligi jamlanmasi (fakultet va kurs kesimi)
  "contract_debt",
  "attendance_zones",
  "academic_debtors",
  // D-122: vazirlik shaklidagi rasmiy hisobotlar (XLSX + chop etish/PDF, imzo joylari bilan)
  "tutor_quarterly",
  "kpi_annual",
  "housing_visits",
  "unassigned",
] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const isReportType = (v: unknown): v is ReportType => typeof v === "string" && (REPORT_TYPES as readonly string[]).includes(v);

/** `text` — matn; `int` — butun son; `num1`/`num2` — o'nlik (1/2 xona); `pct` — foiz (0–100, 1 xona); `money` — so'm (butun). */
export type ReportColumnKind = "text" | "int" | "num1" | "num2" | "pct" | "money";
export type ReportColumn = { key: string; header: string; kind: ReportColumnKind; width?: number };

export type ReportFilterKey = "faculty" | "course" | "group" | "tutor" | "period" | "quarter" | "year" | "contractYear";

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
  icon: "graduation" | "users" | "layers" | "fileText" | "calendar" | "xCircle" | "star" | "home" | "alert";
  /** D-122: rasmiy (vazirlik shakli) — sarlavha (universitet, davr, sana), imzo joylari, chop etish sahifasi; tyutorga yopiq. */
  official?: boolean;
};

const N: ReportColumn = { key: "n", header: "№", kind: "int", width: 6 };

const BASE: Record<Exclude<ReportType, OfficialReportType>, ReportDef> = {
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
  contract_debt: {
    type: "contract_debt",
    title: "Kontrakt qarzdorligi",
    description: "Kontrakt summasi, to'langan va qarz — jami, fakultetlar va kurslar (bakalavr / magistratura) kesimida, JAMI qatorlari bilan.",
    filters: ["faculty", "course", "contractYear"],
    periodNote: "O'quv yili — HEMIS contract-list yili; qarz = summa − to'langan (faol talabalar).",
    icon: "fileText",
    fileBase: "kontrakt_qarzdorligi",
    columns: [
      { key: "section", header: "Kesim", kind: "text", width: 12 },
      { key: "name", header: "Nomi", kind: "text", width: 36 },
      { key: "students", header: "Talabalar (kontraktli)", kind: "int", width: 12 },
      { key: "debtors", header: "Qarzdorlar", kind: "int", width: 11 },
      { key: "debtorPct", header: "Qarzdorlar, %", kind: "pct", width: 10 },
      { key: "amount", header: "Kontrakt summasi, so'm", kind: "money", width: 18 },
      { key: "paid", header: "To'langan, so'm", kind: "money", width: 18 },
      { key: "debt", header: "Qarz, so'm", kind: "money", width: 18 },
      { key: "paidPct", header: "To'lov, %", kind: "pct", width: 9 },
      { key: "share", header: "Ulush (jami qarzdan), %", kind: "pct", width: 11 },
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

/* ───────── D-122: rasmiy hisobotlar ───────── */

/** 501-son nizom bloklari (KPI modeli bloklari kodlari) — yillik hisobot ustunlari. */
export const KPI_501_BLOCKS = ["I", "II", "III", "IV", "V", "VI", "VII"] as const;

type OfficialReportType = "tutor_quarterly" | "kpi_annual" | "housing_visits" | "unassigned";

const OFFICIAL: Record<OfficialReportType, ReportDef> = {
  tutor_quarterly: {
    type: "tutor_quarterly",
    title: "Tyutorlar faoliyati choraklik hisoboti",
    description: "Har tyutor: biriktirilgan talabalar, tashrif normasi va bajarilishi, tashriflar, talabalar davomati, akademik qarzdorlar va choraklik KPI ball.",
    filters: ["faculty", "quarter"],
    periodNote: "Chorak tashriflar, tashrif normasi, davomat va KPI natijasiga ta'sir qiladi.",
    icon: "users",
    fileBase: "tyutorlar_choraklik_hisoboti",
    official: true,
    columns: [
      N,
      { key: "tutor", header: "Tyutor (F.I.O.)", kind: "text", width: 34 },
      { key: "faculty", header: "Fakultet", kind: "text", width: 30 },
      { key: "groups", header: "Guruhlar", kind: "int", width: 9 },
      { key: "students", header: "Biriktirilgan talabalar", kind: "int", width: 11 },
      { key: "normDen", header: "Tashrif normasi (jami)", kind: "int", width: 11 },
      { key: "normNum", header: "Bajarilgan (hisobga olingan)", kind: "int", width: 12 },
      { key: "visitPct", header: "Normaning bajarilishi, %", kind: "pct", width: 11 },
      { key: "visitsApproved", header: "Qabul qilingan tashriflar", kind: "int", width: 11 },
      { key: "visitsPending", header: "Tasdiq kutayotgan tashriflar", kind: "int", width: 11 },
      { key: "attendancePct", header: "Talabalar davomati, %", kind: "pct", width: 10 },
      { key: "academicDebtors", header: "Akademik qarzdor talabalar", kind: "int", width: 11 },
      { key: "kpi", header: "KPI ball (chorak)", kind: "num2", width: 10 },
      { key: "category", header: "KPI toifasi", kind: "text", width: 14 },
    ],
  },
  kpi_annual: {
    type: "kpi_annual",
    title: "Yillik yakuniy KPI hisoboti (501-son nizom bo'yicha)",
    description: "O'quv yili bo'yicha har tyutorning choraklik KPI ballari, 501-son nizom bloklari kesimida yillik ball, toifa va o'rin.",
    filters: ["faculty", "year"],
    periodNote: "Yillik ball — yillik KPI davri natijasi (bo'lsa), aks holda hisoblangan choraklar o'rtachasi.",
    icon: "star",
    fileBase: "yillik_kpi_hisoboti_501",
    official: true,
    columns: [
      N,
      { key: "tutor", header: "Tyutor (F.I.O.)", kind: "text", width: 34 },
      { key: "faculty", header: "Fakultet", kind: "text", width: 30 },
      { key: "q1", header: "1-chorak", kind: "num2", width: 9 },
      { key: "q2", header: "2-chorak", kind: "num2", width: 9 },
      { key: "q3", header: "3-chorak", kind: "num2", width: 9 },
      { key: "q4", header: "4-chorak", kind: "num2", width: 9 },
      ...KPI_501_BLOCKS.map((b): ReportColumn => ({ key: `b${b}`, header: `${b} blok`, kind: "num1", width: 8 })),
      { key: "total", header: "Yillik ball", kind: "num2", width: 10 },
      { key: "category", header: "Toifa", kind: "text", width: 14 },
      { key: "rank", header: "O'rin", kind: "int", width: 7 },
      { key: "basis", header: "Asos", kind: "text", width: 26 },
    ],
  },
  housing_visits: {
    type: "housing_visits",
    title: "Talabalar turar joyi va tashriflar hisoboti",
    description: "Fakultet va turar joy turi kesimida: faol talabalar, tyutorga biriktirilganlar, chorakda tashrif qilingan talabalar va tashriflar soni.",
    filters: ["faculty", "quarter"],
    periodNote: "Chorak — tashriflar hisoblanadigan oraliq; turar joy turi — HEMIS ma'lumoti (joriy holat).",
    icon: "home",
    fileBase: "turar_joy_va_tashriflar",
    official: true,
    columns: [
      N,
      { key: "faculty", header: "Fakultet", kind: "text", width: 32 },
      { key: "accommodation", header: "Turar joy turi", kind: "text", width: 24 },
      { key: "students", header: "Faol talabalar", kind: "int", width: 11 },
      { key: "linked", header: "Tyutorga biriktirilgan", kind: "int", width: 11 },
      { key: "visitedStudents", header: "Tashrif qilingan talabalar", kind: "int", width: 12 },
      { key: "coverage", header: "Qamrov, %", kind: "pct", width: 9 },
      { key: "visits", header: "Qabul qilingan tashriflar", kind: "int", width: 11 },
      { key: "offline", header: "Shundan joyida", kind: "int", width: 10 },
      { key: "pending", header: "Tasdiq kutayotgan", kind: "int", width: 10 },
    ],
  },
  unassigned: {
    type: "unassigned",
    title: "Tyutorsiz talabalar",
    description: "Faol, lekin tyutorga biriktirilmagan talabalar va sababi (guruhga tyutor tayinlanmagan, konflikt, yoyilmagan, guruhsiz).",
    filters: ["faculty", "course"],
    icon: "alert",
    fileBase: "tyutorsiz_talabalar",
    official: true,
    columns: [
      N,
      { key: "fullName", header: "F.I.O.", kind: "text", width: 34 },
      { key: "studentIdNumber", header: "Talaba ID (HEMIS)", kind: "text", width: 16 },
      { key: "faculty", header: "Fakultet", kind: "text", width: 30 },
      { key: "specialty", header: "Yo'nalish", kind: "text", width: 30 },
      { key: "group", header: "Guruh", kind: "text", width: 14 },
      { key: "course", header: "Kurs", kind: "text", width: 9 },
      { key: "educationForm", header: "Ta'lim shakli", kind: "text", width: 14 },
      { key: "payment", header: "To'lov shakli", kind: "text", width: 16 },
      { key: "accommodation", header: "Turar joy", kind: "text", width: 20 },
      { key: "reason", header: "Sabab", kind: "text", width: 30 },
    ],
  },
};

export const REPORTS: Record<ReportType, ReportDef> = { ...BASE, ...OFFICIAL };

export const isOfficialReport = (t: ReportType): boolean => REPORTS[t].official === true;

/** Taqiqlangan (PII) ustun kalitlari — testlar shu ro'yxat bilan tekshiradi. */
export const PII_FORBIDDEN_KEYS = ["phone", "address", "passport", "pinfl", "email", "birthDate"] as const;

export const ZONE_LABEL = { good: "Yashil (≥ 85%)", warn: "Sariq (75–85%)", bad: "Qizil (< 75%)", none: "Qayd yo'q" } as const;
export type AttendanceZoneKey = keyof typeof ZONE_LABEL;

export const EXPORT_FORMATS = ["xlsx", "csv"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

/** Sinxron eksport chegarasi (D-85): ko'p bo'lsa — filtrlarni toraytirish. */
export const EXPORT_MAX_ROWS = 20_000;
