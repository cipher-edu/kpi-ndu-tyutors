/** B1 — tashriflar va ijtimoiy faollik arizalari. ARCHITECTURE §6 #18–19. */
import { boolean, check, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { geo, inList, pk, score, timestamps, tstz, editable } from "./_shared";
import { tutors } from "./people";
import { students } from "./students";
import { files } from "./kpi-evidence";

export const VISIT_KINDS = ["home", "dorm", "rent", "online", "other"] as const;
export const VISIT_SOURCES = ["erp", "hemis"] as const;
export const VISIT_PUSH_STATUSES = ["pending", "sent", "failed", "skipped"] as const;
export const VISIT_FILE_KINDS = ["photo", "act"] as const;
export type VisitFileKind = (typeof VISIT_FILE_KINDS)[number];

/**
 * D-94 `living_check`: tashrifdagi yashash joyi tekshiruvi. `before` — saqlash paytidagi HEMIS qiymatlari (talaba jadvali
 * o'zgarmaydi — HEMIS master), `changes` — tyutor qayd etgan farq (faqat `confirmed=false` bo'lsa).
 */
export type VisitLivingCheck = {
  confirmed: boolean;
  before?: { livingStatus: string | null; accommodation: string | null; roommates: number | null };
  changes?: { livingStatus?: string | null; accommodation?: string | null; roommates?: number | null; note?: string | null };
};

/** Tashriflar. Asosiy manba — ERP; HEMIS'dagilar `source='hemis'` bilan import qilinadi. */
export const visits = pgTable(
  "visits",
  {
    id: pk(),
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutors.id, { onDelete: "restrict" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "restrict" }),
    visitedAt: tstz("visited_at").notNull(),
    kind: text("kind").notNull(),
    geoLat: geo("geo_lat"),
    geoLng: geo("geo_lng"),
    geoAccuracyM: integer("geo_accuracy_m"),
    /** D-118: GPS fix vaqti (`position.timestamp`, qurilma soati) — server ≤ 3 daqiqa eskiligini tekshiradi. */
    geoTakenAt: tstz("geo_taken_at"),
    /** D-118: soxta GPS ehtimoli signallari (rad emas, "shubhali" belgi): `accuracy_tiny`, `coords_round`, `coords_repeat`, `geo_late`. */
    geoFlags: jsonb("geo_flags").$type<string[]>(),
    /** D-118: yaratish paytidagi `app_settings.visits.photo_required` qiymati — foto 24 soatda yuklanmasa "Fotosiz" belgisi. */
    photoRequired: boolean("photo_required").notNull().default(false),
    note: text("note"),
    result: text("result"),
    source: text("source").notNull().default("erp"),
    hemisVisitId: integer("hemis_visit_id").unique(),
    hemisPushStatus: text("hemis_push_status"),
    editable: boolean("editable").notNull().default(true),
    /** D-94: forma/klient kaliti — UNIQUE(tutor_id, client_request_id), takror → mavjud yozuv. */
    clientRequestId: uuid("client_request_id"),
    livingCheck: jsonb("living_check").$type<VisitLivingCheck>(),
    /** D-94: yumshoq o'chirish sababi (majburiy, servis tekshiradi). */
    deletedReason: text("deleted_reason"),
    ...editable,
  },
  (t) => [
    check("visits_kind_chk", inList(t.kind, VISIT_KINDS)),
    check("visits_source_chk", inList(t.source, VISIT_SOURCES)),
    check(
      "visits_push_status_chk",
      sql`${t.hemisPushStatus} is null or ${inList(t.hemisPushStatus, VISIT_PUSH_STATUSES)}`,
    ),
    index("visits_tutor_at_idx").on(t.tutorId, t.visitedAt),
    index("visits_student_at_idx").on(t.studentId, t.visitedAt),
    uniqueIndex("visits_tutor_client_req_uq").on(t.tutorId, t.clientRequestId),
  ],
);

/** D-94: tashrif fayllari (foto/akt). Fayl — umumiy `files` (K1 infratuzilmasi), ko'rish — `students.read_sensitive` + audit. */
export const visitFiles = pgTable(
  "visit_files",
  {
    id: pk(),
    visitId: uuid("visit_id")
      .notNull()
      .references(() => visits.id, { onDelete: "cascade" }),
    fileId: uuid("file_id")
      .notNull()
      .references(() => files.id, { onDelete: "restrict" }),
    kind: text("kind").notNull(),
    /** Foto EXIF `DateTimeOriginal` (tozalashdan oldin o'qiladi), bo'lmasa null. */
    takenAt: tstz("taken_at"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [check("visit_files_kind_chk", inList(t.kind, VISIT_FILE_KINDS)), uniqueIndex("visit_files_file_uq").on(t.fileId), index("visit_files_visit_idx").on(t.visitId)],
);

/** Ijtimoiy faollik arizalari (HEMIS `/v1/tutor/social-activity/*`), arizalar monitoringi uchun. */
export const socialApplications = pgTable(
  "social_applications",
  {
    id: pk(),
    hemisId: integer("hemis_id").notNull().unique(),
    studentId: uuid("student_id").references(() => students.id, { onDelete: "set null" }),
    tutorId: uuid("tutor_id").references(() => tutors.id, { onDelete: "set null" }),
    directionCode: text("direction_code"),
    status: text("status").notNull(),
    submittedAt: tstz("submitted_at"),
    evaluatedAt: tstz("evaluated_at"),
    score: score("score"),
    syncedAt: tstz("synced_at"),
    ...timestamps,
  },
  (t) => [
    index("social_applications_tutor_idx").on(t.tutorId, t.status),
    index("social_applications_student_idx").on(t.studentId),
  ],
);
