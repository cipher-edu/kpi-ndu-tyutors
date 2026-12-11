/** B1 — tashriflar va ijtimoiy faollik arizalari. ARCHITECTURE §6 #18–19. */
import { boolean, check, index, integer, jsonb, pgTable, primaryKey, smallint, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { geo, inList, pk, score, timestamps, tstz, editable } from "./_shared";
import { tutors } from "./people";
import { students } from "./students";
import { files } from "./kpi-evidence";
import { kpiPeriods } from "./kpi";

export const VISIT_KINDS = ["home", "dorm", "rent", "online", "other"] as const;
export const VISIT_SOURCES = ["erp", "hemis"] as const;
export const VISIT_PUSH_STATUSES = ["pending", "sent", "failed", "skipped"] as const;
export const VISIT_FILE_KINDS = ["photo", "act"] as const;
export type VisitFileKind = (typeof VISIT_FILE_KINDS)[number];
/** D-119: foto manbai — faqat ilova ichidagi jonli kamera (`getUserMedia`); eski (D-118 gacha) yozuvlarda null. */
export const VISIT_PHOTO_SOURCES = ["live_camera"] as const;
/** D-120: tashrif tasdiqlash holati. */
export const VISIT_REVIEW_STATUSES = ["pending", "approved", "rejected"] as const;
export type VisitReviewStatus = (typeof VISIT_REVIEW_STATUSES)[number];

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
    /** D-127: tashrif nuqtasining manzili (Yandex Geocoder, faqat integratsiya kaliti bo'lsa) — secret-box; bir marta keshlanadi. */
    geoAddressEnc: text("geo_address_enc"),
    /** D-127: geokodlash bajarilgan vaqt (manzil topilmasa ham — qayta so'ralmaydi). */
    geoAddressAt: tstz("geo_address_at"),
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
    /** D-128: kim o'chirgan (savat) — eski yozuvlarda null. */
    deletedBy: uuid("deleted_by"),
    /** D-120: tasdiqlash holati — `pending` (standart), `approved`, `rejected`. KPI faqat `approved` ni hisoblaydi. */
    reviewStatus: text("review_status").notNull().default("pending"),
    /** D-120: qaror qilgan foydalanuvchi (avto-qabulda null). */
    reviewedBy: uuid("reviewed_by"),
    reviewedAt: tstz("reviewed_at"),
    /** D-120: qaror izohi (rad etishda majburiy). */
    reviewNote: text("review_note"),
    /** D-120: avto-qabul shartlari bajarilgani uchun qabul qilingan. */
    autoApproved: boolean("auto_approved").notNull().default(false),
    /** D-120: avto-qabul qilinmaslik sabablari (kodlar: `geo_missing`, `geo_accuracy`, `far`, `no_student_geo`, `no_photo`, `geo_flags`, `capture_flags`, `auto_off`). */
    reviewFlags: jsonb("review_flags").$type<string[]>(),
    /** D-120: xonadon tashrifi — bitta joyga tashrifdagi bir nechta talaba qatorlari umumiy `household_id` bilan. */
    householdId: uuid("household_id"),
    /**
     * D-126: internetsiz (offline) yozuv — qurilmada forma saqlangan moment (qurilma soati). null — onlayn. Bunday tashrif
     * hech qachon avto-qabul qilinmaydi (`review_flags` → `offline_sync`); GPS/surat oynalari shu vaqtga nisbatan, yuborish ≤ 72 soat.
     */
    offlineRecordedAt: tstz("offline_recorded_at"),
    ...editable,
  },
  (t) => [
    check("visits_kind_chk", inList(t.kind, VISIT_KINDS)),
    check("visits_review_status_chk", inList(t.reviewStatus, VISIT_REVIEW_STATUSES)),
    index("visits_review_idx").on(t.reviewStatus, t.visitedAt),
    index("visits_household_idx").on(t.householdId),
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
    /** Foto olingan vaqt: D-119 jonli kamerada — suratga olish momenti (`capturedAt`); eski yozuvlarda EXIF `DateTimeOriginal`. */
    takenAt: tstz("taken_at"),
    /** D-119: `live_camera` (faqat foto). */
    source: text("source"),
    /** D-119: suratga olish paytidagi oxirgi GPS fix (klientdan; soxtalash mumkin — faqat "shubhali" belgisi uchun). */
    captureLat: geo("capture_lat"),
    captureLng: geo("capture_lng"),
    captureAccuracyM: integer("capture_accuracy_m"),
    /** D-119: "shubhali" belgilari (rad emas): `photo_far` (> 300 m tashrif nuqtasidan), `photo_no_gps`. */
    captureFlags: jsonb("capture_flags").$type<string[]>(),
    /** D-119: bir martalik capture nonce identifikatori (HMAC token ichidagi `n`) — boshqa tashrifda qayta ishlatilmaydi. */
    captureNonce: text("capture_nonce"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    check("visit_files_kind_chk", inList(t.kind, VISIT_FILE_KINDS)),
    check("visit_files_source_chk", sql`${t.source} is null or ${inList(t.source, VISIT_PHOTO_SOURCES)}`),
    // D-120: xonadon tashrifida bitta fayl (bir marta saqlangan) bir nechta tashrif qatoriga bog'lanadi.
    uniqueIndex("visit_files_visit_file_uq").on(t.visitId, t.fileId),
    index("visit_files_file_idx").on(t.fileId),
    index("visit_files_visit_idx").on(t.visitId),
    index("visit_files_nonce_idx").on(t.captureNonce),
  ],
);

/**
 * D-126: tasdiqlangan tashrif akti (chop etiladigan HTML + QR → ochiq tekshirish `/verify/act/<code>`). Bitta akt — bitta
 * "subyekt": xonadon tashrifi (`household_id`) yoki yakka tashrif (`visit_id`) — `subject_key` UNIQUE. Raqam
 * `YYYY/<fakultet>/<NNNN>` — (yil, fakultet kodi, ketma-ket) UNIQUE. `verify_nonce` — QR kodidagi tasodifiy qism (imzo kalit bilan,
 * DB'da saqlanmaydi). Holat ("haqiqiy"/"bekor") saqlanmaydi — har safar tashrif(lar) holatidan hisoblanadi.
 */
export const visitActs = pgTable(
  "visit_acts",
  {
    id: pk(),
    subjectKey: uuid("subject_key").notNull(),
    visitId: uuid("visit_id")
      .notNull()
      .references(() => visits.id, { onDelete: "cascade" }),
    facultyId: uuid("faculty_id"),
    year: smallint("year").notNull(),
    facultyPart: text("faculty_part").notNull(),
    seq: integer("seq").notNull(),
    number: text("number").notNull(),
    verifyNonce: text("verify_nonce").notNull(),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("visit_acts_subject_uq").on(t.subjectKey),
    uniqueIndex("visit_acts_number_uq").on(t.number),
    uniqueIndex("visit_acts_seq_uq").on(t.year, t.facultyPart, t.seq),
    uniqueIndex("visit_acts_nonce_uq").on(t.verifyNonce),
    index("visit_acts_visit_idx").on(t.visitId),
  ],
);

/**
 * D-120: tashrif normasi kategoriyalari (admin boshqaradi). Talaba kategoriyaga tushadi, agar HEMIS turar joy turi
 * (`h_accommodation`) yoki hudud (`h_student_living_status`: yashil/sariq/qizil — ERP qo'lda belgisi ustun) ro'yxatda bo'lsa.
 * `fallback` — boshqa hech bir kategoriyaga tushmagan talabalar ("Noma'lum"). `sort_order` — ustuvorlik (kichik = yuqori).
 */
export type VisitNormMatch = { accommodation?: string[]; livingStatus?: string[]; fallback?: boolean };

export const visitNormCategories = pgTable(
  "visit_norm_categories",
  {
    id: pk(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    match: jsonb("match").$type<VisitNormMatch>().notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    active: boolean("active").notNull().default(true),
    ...editable,
  },
  (t) => [uniqueIndex("visit_norm_categories_code_uq").on(t.code).where(sql`${t.deletedAt} is null`)],
);

/** D-120: kategoriya × chorak (`kpi_periods`, kind=quarter) → talabaga chorakda majburiy tashriflar soni (0..10). */
export const visitNorms = pgTable(
  "visit_norms",
  {
    categoryId: uuid("category_id")
      .notNull()
      .references(() => visitNormCategories.id, { onDelete: "cascade" }),
    periodId: uuid("period_id")
      .notNull()
      .references(() => kpiPeriods.id, { onDelete: "cascade" }),
    requiredCount: smallint("required_count").notNull().default(0),
    /** true → faqat joyida (onlayn bo'lmagan) tashriflar hisoblanadi. */
    offlineRequired: boolean("offline_required").notNull().default(true),
    updatedBy: uuid("updated_by"),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.categoryId, t.periodId] }), check("visit_norms_count_chk", sql`${t.requiredCount} between 0 and 10`), index("visit_norms_period_idx").on(t.periodId)],
);

/** D-120: talabaning hududi (ERP, admin qo'lda) — HEMIS `living_status_code` bo'sh bo'lgani uchun; qiymat `h_student_living_status` kodi. */
export const studentZones = pgTable("student_zones", {
  studentId: uuid("student_id")
    .primaryKey()
    .references(() => students.id, { onDelete: "cascade" }),
  livingStatusCode: text("living_status_code").notNull(),
  setBy: uuid("set_by"),
  ...timestamps,
});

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
