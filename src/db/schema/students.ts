/** B1 — talabalar (HEMIS keshi, PII-minimal), qo'shimcha profil va tyutor biriktirishlari. ARCHITECTURE §6 #14–17. */
import { boolean, check, date, index, numeric, pgTable, smallint, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { geo, hemisCache, inList, pk, timestamps } from "./_shared";
import { departments, groups } from "./org";
import { tutors } from "./people";

/**
 * Talabalar. PII: PINFL faqat HMAC (`pinfl_hash`), `passport_*` yo'q; telefon/manzil — secret-box bilan shifrlangan `*_enc`
 * (ko'rish `students.read_sensitive` + audit). Tug'ilgan sana — faqat yil.
 */
export const students = pgTable(
  "students",
  {
    id: pk(),
    ...hemisCache(),
    studentIdNumber: text("student_id_number"),
    pinflHash: text("pinfl_hash").unique(),
    fullName: text("full_name").notNull(),
    genderCode: text("gender_code"),
    birthYear: smallint("birth_year"),
    /** O'qishga kirgan yil — HEMIS `student-list.year_of_enter` (taxminiy/kursdan hisoblangan qiymat YOZILMAYDI). */
    yearOfEnter: smallint("year_of_enter"),
    imageUrl: text("image_url"),
    groupId: uuid("group_id").references(() => groups.id, { onDelete: "set null" }),
    facultyId: uuid("faculty_id").references(() => departments.id, { onDelete: "set null" }),
    levelCode: text("level_code"),
    semesterCode: text("semester_code"),
    educationFormCode: text("education_form_code"),
    educationTypeCode: text("education_type_code"),
    paymentFormCode: text("payment_form_code"),
    studentStatusCode: text("student_status_code"),
    livingStatusCode: text("living_status_code"),
    accommodationCode: text("accommodation_code"),
    socialCategoryCode: text("social_category_code"),
    povertyLevelCode: text("poverty_level_code"),
    terrainCode: text("terrain_code"),
    provinceCode: text("province_code"),
    districtCode: text("district_code"),
    currentDistrictCode: text("current_district_code"),
    currentAddressEnc: text("current_address_enc"),
    geoLat: geo("geo_lat"),
    geoLng: geo("geo_lng"),
    phoneEnc: text("phone_enc"),
    parentPhoneEnc: text("parent_phone_enc"),
    roommateCount: smallint("roommate_count"),
    gpa: numeric("gpa", { precision: 4, scale: 2, mode: "number" }),
    ...timestamps,
  },
  (t) => [
    index("students_group_idx").on(t.groupId),
    index("students_faculty_idx").on(t.facultyId),
    index("students_status_idx").on(t.studentStatusCode),
    index("students_id_number_idx").on(t.studentIdNumber),
    check("students_year_of_enter_chk", sql`${t.yearOfEnter} is null or (${t.yearOfEnter} between 1950 and 2100)`),
    check("students_birth_year_chk", sql`${t.birthYear} is null or (${t.birthYear} between 1900 and 2100)`),
  ],
);

export const HOUSING_KINDS = [
  "rent_contract",
  "rent_no_contract",
  "dorm",
  "own_home",
  "relative",
  "acquaintance",
  "orphanage",
] as const;
export type HousingKind = (typeof HOUSING_KINDS)[number];

/** ERP'da yuritiladigan qo'shimcha talaba ma'lumotlari (Excel namunasi). HEMIS sync tegmaydi (faqat language_cert). */
export const studentProfileExt = pgTable(
  "student_profile_ext",
  {
    studentId: uuid("student_id")
      .primaryKey()
      .references(() => students.id, { onDelete: "cascade" }),
    shift: smallint("shift"),
    housing: text("housing"),
    orphanStatus: text("orphan_status"),
    disabilityGroup: text("disability_group"),
    disabilityType: text("disability_type"),
    employment: text("employment"),
    gifted: boolean("gifted").notNull().default(false),
    sportClub: boolean("sport_club").notNull().default(false),
    scienceClub: boolean("science_club").notNull().default(false),
    languageCert: text("language_cert"),
    updatedBy: uuid("updated_by"),
    ...timestamps,
  },
  (t) => [check("student_profile_ext_housing_chk", sql`${t.housing} is null or ${inList(t.housing, HOUSING_KINDS)}`)],
);

export const TUTOR_GROUP_SOURCES = ["hemis_tutor_api", "hemis_pin", "manual"] as const;

/** Tyutor ↔ guruh biriktirishi (o'quv yili bo'yicha). */
export const tutorGroups = pgTable(
  "tutor_groups",
  {
    id: pk(),
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutors.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    educationYear: text("education_year").notNull(),
    source: text("source").notNull(),
    validFrom: date("valid_from").notNull(),
    validTo: date("valid_to"),
    ...timestamps,
  },
  (t) => [
    check("tutor_groups_source_chk", inList(t.source, TUTOR_GROUP_SOURCES)),
    check("tutor_groups_valid_chk", sql`${t.validTo} is null or ${t.validTo} >= ${t.validFrom}`),
    uniqueIndex("tutor_groups_uq").on(t.tutorId, t.groupId, t.educationYear, t.validFrom),
    index("tutor_groups_group_idx").on(t.groupId),
  ],
);

export const TUTOR_STUDENT_SOURCES = ["hemis_tutor_pin", "group", "manual"] as const;

/** Tyutor ↔ talaba biriktirish TARIXI. Bir talabada bir vaqtda bitta faol (valid_to IS NULL) biriktirish. */
export const tutorStudents = pgTable(
  "tutor_students",
  {
    id: pk(),
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutors.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    validFrom: date("valid_from").notNull(),
    validTo: date("valid_to"),
    ...timestamps,
  },
  (t) => [
    check("tutor_students_source_chk", inList(t.source, TUTOR_STUDENT_SOURCES)),
    check("tutor_students_valid_chk", sql`${t.validTo} is null or ${t.validTo} >= ${t.validFrom}`),
    uniqueIndex("tutor_students_active_uq").on(t.studentId).where(sql`${t.validTo} is null`),
    index("tutor_students_tutor_idx").on(t.tutorId),
  ],
);

