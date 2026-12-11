/**
 * B1 — HEMIS Backend element sxemalari (zod). Kerakli maydonlar qat'iy, qolgani `strip` (§10.1).
 * `passport_*`, telefon, manzil sxemada YO'Q — ular hech qachon DB'ga tushmaydi (PINFL faqat xesh, `pinOf` orqali xotirada).
 * Noto'g'ri element → `sync_errors` (faqat id + maydon yo'li, qiymatsiz), sinxron davom etadi.
 */
import { z } from "zod";

const intId = z.coerce.number().int().refine((n) => n !== 0, "id 0");
const ref = z
  .union([z.object({ id: z.coerce.number().int() }).loose(), z.coerce.number().int()])
  .nullish();
const coded = z
  .union([z.object({ code: z.union([z.string(), z.number()]).nullish(), name: z.string().nullish() }).loose(), z.string(), z.number()])
  .nullish();
const time = z.union([z.number(), z.string()]).nullish();

export const departmentItem = z.object({
  id: intId,
  name: z.string().trim().min(1),
  code: z.union([z.string(), z.number()]).nullish(),
  structureType: coded,
  parent: ref,
  active: z.boolean().nullish(),
  updated_at: time,
});
export type DepartmentItem = z.infer<typeof departmentItem>;

export const groupItem = z.object({
  id: intId,
  name: z.string().trim().min(1),
  department: ref,
  specialty: z.object({ code: z.union([z.string(), z.number()]).nullish(), name: z.string().nullish() }).loose().nullish(),
  educationLang: coded,
  educationForm: coded,
  educationType: coded,
  level: coded,
  _curriculum: z.union([z.number(), z.object({ id: z.number() }).loose()]).nullish(),
  updated_at: time,
});
export type GroupItem = z.infer<typeof groupItem>;

export const classifierItem = z.object({
  classifier: z.string().trim().min(1),
  name: z.string().nullish(),
  options: z.array(z.object({ code: z.union([z.string(), z.number()]), name: z.string().trim().min(1) }).loose()),
});
export type ClassifierItem = z.infer<typeof classifierItem>;

export const employeeItem = z.object({
  id: intId,
  employee_id_number: z.union([z.string(), z.number()]).nullish(),
  full_name: z.string().trim().min(1),
  gender: coded,
  department: ref,
  staffPosition: coded,
  employeeStatus: coded,
  hire_date: time,
  image: z.string().nullish(),
  updated_at: time,
  /** OpenAPI `EmployeeMeta` da `update_at` (HEMIS yozuvi) — ikkalasi qabul. */
  update_at: time,
});
export type EmployeeItem = z.infer<typeof employeeItem>;

export const studentItem = z.object({
  id: intId,
  student_id_number: z.union([z.string(), z.number()]).nullish(),
  full_name: z.string().trim().min(1),
  gender: coded,
  year_of_birth: z.coerce.number().int().nullish(),
  birth_date: time,
  image: z.string().nullish(),
  group: ref,
  department: ref,
  level: coded,
  semester: coded,
  educationForm: coded,
  educationType: coded,
  paymentForm: coded,
  studentStatus: coded,
  // anketa: HEMIS ikki shaklda beradi — `_accommodation: "12"` yoki `accommodation: {code}`
  _student_living_status: coded,
  studentLivingStatus: coded,
  _accommodation: coded,
  accommodation: coded,
  _social_category: coded,
  socialCategory: coded,
  povertyLevel: coded,
  terrain: coded,
  province: coded,
  district: coded,
  geo_location: z.string().nullish(),
  avg_gpa: z.union([z.number(), z.string()]).nullish(),
  // O'qishga kirgan yil (HEMIS StudentMeta; OpenAPI'da hujjatlanmagan, real javobda bo'lishi mumkin) — "2023" yoki 2023.
  year_of_enter: z.union([z.number(), z.string()]).nullish(),
  roommate_count: z.coerce.number().int().nullish(),
  updated_at: time,
});
export type StudentItem = z.infer<typeof studentItem>;

const int = z.coerce.number().int();
const num = z.union([z.number(), z.string()]).nullish();
const strCode = z.union([z.string(), z.number()]).nullish();

/** E7 `student-meta-log-list` (`StudentMetaLog`). */
export const metaLogItem = z.object({
  id: intId,
  _student: int,
  _department: int.nullish(),
  _education_year: strCode,
  _semester: strCode,
  _level: strCode,
  _group: strCode,
  _payment_form: strCode,
  _student_status: z.union([z.string(), z.number()]),
  _status_change_reason: strCode,
  created_at: time,
});
export type MetaLogItem = z.infer<typeof metaLogItem>;

/** E8 `student-gpa-list` (`StudentGpa`). */
export const gpaItem = z.object({
  id: int.nullish(),
  _student: int,
  educationYear: coded,
  level: coded,
  gpa: num,
  credit_sum: num,
  subjects: int.nullish(),
  debt_subjects: int.nullish(),
  method: z.string().nullish(),
});
export type GpaItem = z.infer<typeof gpaItem>;

/** E11 `student-absence-count-list` (`pnfl`, `full_name` sxemada YO'Q — strip qilinadi). */
export const absenceItem = z.object({
  student_id: int,
  group_id: int.nullish(),
  education_year: strCode,
  semester: strCode,
  // HEMIS haqiqiy javobi (2026-12 probe): absent_with_reason / absent_without_reason; eski nomlar zaxira.
  absent_with_reason: int.nullish(),
  absent_without_reason: int.nullish(),
  absent_sababli: int.nullish(),
  absent_sababsiz: int.nullish(),
  total_absences: int.nullish(),
});
export type AbsenceItem = z.infer<typeof absenceItem>;

/** E10 `attendance-stat?group_by=group` (`AttendanceStat`). */
export const attendanceStatItem = z.object({
  date: z.string().nullish(),
  timestamp: time,
  department: ref,
  group: ref,
  students: int.nullish(),
  lessons: int.nullish(),
  absent_on: int.nullish(),
  absent_off: int.nullish(),
  on_percent: num,
  off_percent: num,
  total_percent: num,
});
export type AttendanceStatItem = z.infer<typeof attendanceStatItem>;

/** E13 `contract-list` (`StudentDataContract`). `_data` shakli OpenAPI'da aniq emas — resurs o'zi tahlil qiladi. */
export const contractItem = z.object({
  id: intId,
  _student: int,
  key: z.string().nullish(),
  _education_year: strCode,
  _data: z.unknown(),
  updated_at: time,
});
export type ContractItem = z.infer<typeof contractItem>;

/** Xom elementdan PINFL (faqat xotirada; zod `strip` uni DB yo'liga o'tkazmaydi). */
export function pinOf(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  return o.passport_pin ?? o.pinfl ?? o.jshshir ?? o.pin ?? null;
}

/** `sync_errors.payload_excerpt` — faqat id va xato yo'llari (qiymatlar YO'Q). */
export function issueExcerpt(raw: unknown, err: z.ZodError): Record<string, unknown> {
  const id = raw && typeof raw === "object" ? (raw as { id?: unknown }).id : undefined;
  return {
    id: typeof id === "number" || typeof id === "string" ? id : null,
    issues: err.issues.slice(0, 5).map((i) => ({ path: i.path.join("."), code: i.code })),
  };
}
