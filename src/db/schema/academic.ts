/**
 * B1 — HEMIS'dan olinadigan akademik/holat/davomat/kontrakt ma'lumotlari (SOURCE-MAP §2 E7, E8, E10, E11, E13; §10 B1 2/4/5/6).
 * Hammasi HEMIS keshi: kalit — HEMIS identifikatori (idempotent upsert), `student_id` — bizdagi talaba (topilmasa NULL,
 * keyingi sinxron qayta bog'laydi). PII yo'q: F.I.O., PINFL, pasport, telefon SAQLANMAYDI (faqat HEMIS id va raqamlar).
 */
import { date, index, integer, numeric, pgTable, smallint, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { pk, timestamps, tstz } from "./_shared";
import { students } from "./students";

/** E7 `student-meta-log-list` — talaba holati o'zgarishlari (chetlatish, akademik ta'til, ...). `hemis_id` = log yozuvi id. */
export const studentStatusEvents = pgTable(
  "student_status_events",
  {
    id: pk(),
    hemisId: integer("hemis_id").notNull().unique(),
    studentHemisId: integer("student_hemis_id").notNull(),
    studentId: uuid("student_id").references(() => students.id, { onDelete: "set null" }),
    educationYear: text("education_year"),
    semesterCode: text("semester_code"),
    levelCode: text("level_code"),
    groupHemisId: integer("group_hemis_id"),
    departmentHemisId: integer("department_hemis_id"),
    paymentFormCode: text("payment_form_code"),
    statusCode: text("status_code").notNull(),
    reasonCode: text("reason_code"),
    occurredAt: tstz("occurred_at"),
    syncedAt: tstz("synced_at").notNull(),
    ...timestamps,
  },
  (t) => [
    index("student_status_events_student_idx").on(t.studentHemisId),
    index("student_status_events_status_idx").on(t.statusCode, t.educationYear),
  ],
);

/** E8 `student-gpa-list` — o'quv yili bo'yicha GPA va akademik qarz. */
export const studentAcademic = pgTable(
  "student_academic",
  {
    id: pk(),
    hemisId: integer("hemis_id"),
    studentHemisId: integer("student_hemis_id").notNull(),
    studentId: uuid("student_id").references(() => students.id, { onDelete: "set null" }),
    educationYear: text("education_year").notNull(),
    levelCode: text("level_code"),
    /** `<= 0` → NULL (baholanmagan). */
    gpa: numeric("gpa", { precision: 4, scale: 2, mode: "number" }),
    creditSum: numeric("credit_sum", { precision: 7, scale: 2, mode: "number" }),
    subjects: smallint("subjects"),
    debtSubjects: smallint("debt_subjects"),
    method: text("method"),
    syncedAt: tstz("synced_at").notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("student_academic_uq").on(t.studentHemisId, t.educationYear), index("student_academic_student_idx").on(t.studentId)],
);

/** E11 `student-absence-count-list` — semestr bo'yicha qoldirilgan soatlar (talaba darajasi). */
export const studentAbsence = pgTable(
  "student_absence",
  {
    id: pk(),
    studentHemisId: integer("student_hemis_id").notNull(),
    studentId: uuid("student_id").references(() => students.id, { onDelete: "set null" }),
    groupHemisId: integer("group_hemis_id"),
    educationYear: text("education_year").notNull(),
    semester: text("semester").notNull().default(""),
    absentExcused: integer("absent_excused").notNull().default(0),
    absentUnexcused: integer("absent_unexcused").notNull().default(0),
    totalAbsences: integer("total_absences").notNull().default(0),
    syncedAt: tstz("synced_at").notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("student_absence_uq").on(t.studentHemisId, t.educationYear, t.semester), index("student_absence_student_idx").on(t.studentId)],
);

/** E10 `attendance-stat?group_by=group` — guruh × kun davomat agregati. */
export const attendanceGroupDaily = pgTable(
  "attendance_group_daily",
  {
    id: pk(),
    groupHemisId: integer("group_hemis_id").notNull(),
    departmentHemisId: integer("department_hemis_id"),
    day: date("day").notNull(),
    students: integer("students"),
    lessons: integer("lessons"),
    absentOn: integer("absent_on"),
    absentOff: integer("absent_off"),
    onPercent: numeric("on_percent", { precision: 6, scale: 2, mode: "number" }),
    offPercent: numeric("off_percent", { precision: 6, scale: 2, mode: "number" }),
    totalPercent: numeric("total_percent", { precision: 6, scale: 2, mode: "number" }),
    syncedAt: tstz("synced_at").notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("attendance_group_daily_uq").on(t.groupHemisId, t.day), index("attendance_group_daily_day_idx").on(t.day)],
);

/** E13 `contract-list` — o'quv yili bo'yicha kontrakt summasi/to'lovi (faqat raqamlar va tur kodi). */
export const studentContracts = pgTable(
  "student_contracts",
  {
    id: pk(),
    hemisId: integer("hemis_id").notNull().unique(),
    studentHemisId: integer("student_hemis_id").notNull(),
    studentId: uuid("student_id").references(() => students.id, { onDelete: "set null" }),
    educationYear: text("education_year").notNull(),
    contractTypeCode: text("contract_type_code"),
    amount: numeric("amount", { precision: 14, scale: 2, mode: "number" }),
    paid: numeric("paid", { precision: 14, scale: 2, mode: "number" }),
    debt: numeric("debt", { precision: 14, scale: 2, mode: "number" }),
    hemisUpdatedAt: tstz("hemis_updated_at"),
    syncedAt: tstz("synced_at").notNull(),
    ...timestamps,
  },
  (t) => [index("student_contracts_student_idx").on(t.studentHemisId, t.educationYear), index("student_contracts_student_id_idx").on(t.studentId)],
);
