/**
 * D-125 · Talabaning yashash joyi (ERP — tyutor to'ldiradi) va xavf modeli yordamchi jadvallari.
 *
 *  - `student_living` — joriy qiymat (talabaga bitta qator). ERP qiymati HEMIS'dan USTUN (norma kategoriyasi, avto-qabul masofasi).
 *    Manzil matni va uy egasi telefoni — secret-box (`*_enc`, ko'rish `students.read_sensitive` + audit). Xarita nuqtasi FAQAT
 *    joyida olingan GPS (`device_gps`, aniqlik ≤ 100 m) yoki tashrif GPS'idan nusxa (`visit_gps`) — qo'lda nuqta yo'q.
 *  - `student_living_history` — har o'zgarish (kim, qachon, manba, qaysi maydonlar; PII qiymatlari tarixga yozilmaydi).
 *  - `student_absence_snapshots` — xavf modeli uchun har tun talabaning joriy semestr sababsiz soatlari (30 kunlik farq).
 */
import { check, date, index, integer, jsonb, pgTable, primaryKey, smallint, text, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { geo, inList, pk, timestamps, tstz } from "./_shared";
import { students } from "./students";

export const LIVING_GEO_SOURCES = ["device_gps", "visit_gps"] as const;
export type LivingGeoSource = (typeof LIVING_GEO_SOURCES)[number];
export const LIVING_SOURCES = ["card", "visit_form", "visit_adopt"] as const;
export type LivingSource = (typeof LIVING_SOURCES)[number];

export const studentLiving = pgTable(
  "student_living",
  {
    studentId: uuid("student_id")
      .primaryKey()
      .references(() => students.id, { onDelete: "cascade" }),
    /** `h_accommodation` kodi (TTJ/ijara/o'z uyi/qarindosh…) — tashrif normasi kategoriyalari shu kod bilan mos. */
    accommodationCode: text("accommodation_code"),
    /** `h_soato` viloyat (4 xona) va tuman (7 xona) kodlari. */
    provinceCode: text("province_code"),
    districtCode: text("district_code"),
    addressEnc: text("address_enc"),
    landlordPhoneEnc: text("landlord_phone_enc"),
    geoLat: geo("geo_lat"),
    geoLng: geo("geo_lng"),
    geoAccuracyM: smallint("geo_accuracy_m"),
    geoTakenAt: tstz("geo_taken_at"),
    geoSource: text("geo_source"),
    /** `visit_gps` bo'lsa — nusxa olingan tashrif. */
    geoVisitId: uuid("geo_visit_id"),
    source: text("source").notNull(),
    updatedBy: uuid("updated_by"),
    ...timestamps,
  },
  (t) => [
    check("student_living_geo_source_chk", sql`${t.geoSource} is null or ${inList(t.geoSource, LIVING_GEO_SOURCES)}`),
    check("student_living_source_chk", inList(t.source, LIVING_SOURCES)),
    check("student_living_geo_pair_chk", sql`(${t.geoLat} is null) = (${t.geoLng} is null)`),
  ],
);

export const studentLivingHistory = pgTable(
  "student_living_history",
  {
    id: pk(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    changedBy: uuid("changed_by"),
    source: text("source").notNull(),
    /** `{ field: { from, to } }` — PII maydonlari (manzil, telefon) faqat `{ changed: true }`. */
    changes: jsonb("changes").$type<Record<string, unknown>>().notNull(),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [index("student_living_history_student_idx").on(t.studentId, t.createdAt)],
);

export const studentAbsenceSnapshots = pgTable(
  "student_absence_snapshots",
  {
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    /** `student_absence` (education_year + semester) — semestr almashsa farq hisoblanmaydi. */
    period: text("period").notNull(),
    unexcused: integer("unexcused").notNull(),
  },
  (t) => [primaryKey({ name: "student_absence_snapshots_pk", columns: [t.studentId, t.day] }), index("student_absence_snapshots_day_idx").on(t.day)],
);
