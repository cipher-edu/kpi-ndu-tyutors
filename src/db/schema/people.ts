/** B1 — xodimlar (HEMIS keshi) va tyutorlar. ARCHITECTURE §6 #4–5. */
import { boolean, check, date, index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { hemisCache, pk, timestamps } from "./_shared";
import { departments } from "./org";

/**
 * HEMIS xodimlari. PINFL saqlanmaydi — faqat `pinfl_hash = HMAC-SHA256(PII_HASH_KEY, pinfl)` (D-11).
 * `passport_*` ustunlari yo'q.
 */
export const employees = pgTable(
  "employees",
  {
    id: pk(),
    ...hemisCache(),
    employeeIdNumber: text("employee_id_number").unique(),
    pinflHash: text("pinfl_hash").unique(),
    fullName: text("full_name").notNull(),
    genderCode: text("gender_code"),
    departmentId: uuid("department_id").references(() => departments.id, { onDelete: "set null" }),
    staffPositionCode: text("staff_position_code"),
    staffPositionName: text("staff_position_name"),
    employeeStatusCode: text("employee_status_code"),
    hiredAt: date("hired_at"),
    phone: text("phone"),
    email: text("email"),
    imageUrl: text("image_url"),
    ...timestamps,
  },
  (t) => [index("employees_department_idx").on(t.departmentId), index("employees_full_name_idx").on(t.fullName)],
);

/**
 * Tyutorlar (xodimning roli). `user_id` → `users.id` (B2, auth.ts) — FK auth.ts paydo bo'lgach keyingi migratsiyada qo'shiladi.
 * Me'yor: 120–150 talaba (VM 656 yuklama koeffitsienti).
 */
export const tutors = pgTable(
  "tutors",
  {
    id: pk(),
    employeeId: uuid("employee_id")
      .notNull()
      .unique()
      .references(() => employees.id, { onDelete: "restrict" }),
    userId: uuid("user_id").unique(),
    hemisTutorId: integer("hemis_tutor_id").unique(),
    facultyId: uuid("faculty_id").references(() => departments.id, { onDelete: "set null" }),
    normMin: integer("norm_min").notNull().default(120),
    normMax: integer("norm_max").notNull().default(150),
    kpiParticipant: boolean("kpi_participant").notNull().default(true),
    active: boolean("active").notNull().default(true),
    ...timestamps,
  },
  (t) => [
    check("tutors_norm_chk", sql`${t.normMin} >= 0 and ${t.normMin} <= ${t.normMax}`),
    index("tutors_faculty_idx").on(t.facultyId),
  ],
);
