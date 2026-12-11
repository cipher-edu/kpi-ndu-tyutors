/**
 * KPI dalillari va tasdiqlash (ARCHITECTURE §6 #40–#45, §8). K1 (2026-12-11).
 * Holat mashinasi — `src/server/kpi/submissions.ts`. `kpi_reviews` va `kpi_submission_events` — o'zgarmas (append-only).
 */
import { sql } from "drizzle-orm";
import { bigint, boolean, check, date, index, integer, jsonb, numeric, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { editable, inList, pk, score, timestamps, tstz } from "./_shared";
import { kpiCriteria, kpiPeriods } from "./kpi";
import { tutors } from "./people";

export const KPI_SUBMISSION_STATUSES = ["draft", "submitted", "in_review", "returned", "approved", "rejected"] as const;
export type KpiSubmissionStatus = (typeof KPI_SUBMISSION_STATUSES)[number];
export const KPI_REVIEW_DECISIONS = ["approve", "reject", "return", "precheck_note"] as const;
export type KpiReviewDecision = (typeof KPI_REVIEW_DECISIONS)[number];
/** `over_norm` — 501 §12 (me'yordan ortiq talaba, komissiya tasdig'i bilan), migratsiya 0005. */
export const KPI_FLAG_KINDS = ["false_data", "serious_offense", "student_winner", "over_norm"] as const;
export type KpiFlagKind = (typeof KPI_FLAG_KINDS)[number];
export const FILE_SCAN_STATUSES = ["pending", "clean", "infected", "skipped"] as const;

export const files = pgTable(
  "files",
  {
    id: pk(),
    storageKey: text("storage_key").notNull().unique(),
    originalName: text("original_name").notNull(),
    mime: text("mime").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    sha256: text("sha256").notNull(),
    scanStatus: text("scan_status").notNull().default("pending"),
    uploadedBy: uuid("uploaded_by"),
    createdAt: tstz("created_at").notNull().defaultNow(),
    deletedAt: tstz("deleted_at"),
    /** D-128: savat — kim o'chirgan va sabab (tashrif/dalil fayli; bog'lanish qatori saqlanadi, tiklash mumkin). */
    deletedBy: uuid("deleted_by"),
    deletedReason: text("deleted_reason"),
  },
  (t) => [check("files_scan_chk", inList(t.scanStatus, FILE_SCAN_STATUSES)), index("files_sha256_idx").on(t.sha256)],
);

export const kpiSubmissions = pgTable(
  "kpi_submissions",
  {
    id: pk(),
    periodId: uuid("period_id")
      .notNull()
      .references(() => kpiPeriods.id, { onDelete: "cascade" }),
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutors.id, { onDelete: "cascade" }),
    criterionId: uuid("criterion_id")
      .notNull()
      .references(() => kpiCriteria.id, { onDelete: "restrict" }),
    type: text("type").notNull().default("evidence"),
    status: text("status").notNull().default("draft"),
    claimedValue: numeric("claimed_value", { precision: 12, scale: 2, mode: "number" }),
    quantity: integer("quantity"),
    fields: jsonb("fields").$type<Record<string, unknown>>(),
    note: text("note"),
    currentStage: integer("current_stage").notNull().default(1),
    reviewerId: uuid("reviewer_id"),
    takenAt: tstz("taken_at"),
    submittedAt: tstz("submitted_at"),
    dueAt: tstz("due_at"),
    attempt: integer("attempt").notNull().default(1),
    /** Tasdiqlangan ball (manual_scale / override) va miqdor (quantity_capped). */
    approvedScore: score("approved_score"),
    approvedQuantity: integer("approved_quantity"),
    decidedAt: tstz("decided_at"),
    /** D-128: savat — kim o'chirgan va sabab. */
    deletedBy: uuid("deleted_by"),
    deletedReason: text("deleted_reason"),
    ...editable,
  },
  (t) => [
    check("kpi_submissions_status_chk", inList(t.status, KPI_SUBMISSION_STATUSES)),
    // D-123: `appeal` — yakuniy natijadan keyingi e'tiroz (rais ko'radi), `dispute` — davr ichidagi e'tiroz.
    check("kpi_submissions_type_chk", inList(t.type, ["evidence", "dispute", "appeal"])),
    uniqueIndex("kpi_submissions_uq").on(t.periodId, t.tutorId, t.criterionId, t.type).where(sql`${t.deletedAt} is null`),
    index("kpi_submissions_queue_idx").on(t.periodId, t.status, t.dueAt),
  ],
);

/**
 * D-129: dalil YOZUVLARI (har bir tadbir/hujjat) — sarlavha, izoh, sana, tartib; fayllar `kpi_evidence_items.entry_id` orqali.
 * Yumshoq o'chirish (`deleted_at/by/reason`, savat turi `kpi_entry`; fayllar yozuv bilan birga yashirinadi va tiklanadi); `counted` — komissiya belgisi (quantity_capped: hisoblanadi/hisoblanmaydi), tasdiqda yoziladi.
 */
export const kpiEvidenceEntries = pgTable(
  "kpi_evidence_entries",
  {
    id: pk(),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => kpiSubmissions.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    note: text("note"),
    eventDate: date("event_date"),
    sort: integer("sort").notNull().default(0),
    counted: boolean("counted"),
    createdBy: uuid("created_by"),
    ...timestamps,
    deletedAt: tstz("deleted_at"),
    deletedBy: uuid("deleted_by"),
    deletedReason: text("deleted_reason"),
  },
  (t) => [check("kpi_evidence_entries_title_chk", sql`char_length(${t.title}) between 1 and 150`), index("kpi_evidence_entries_sub_idx").on(t.submissionId, t.sort)],
);

export const kpiEvidenceItems = pgTable(
  "kpi_evidence_items",
  {
    id: pk(),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => kpiSubmissions.id, { onDelete: "cascade" }),
    /** D-129: fayl qaysi yozuvga tegishli (e'tiroz/havola — null). */
    entryId: uuid("entry_id").references(() => kpiEvidenceEntries.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    fileId: uuid("file_id").references(() => files.id, { onDelete: "set null" }),
    url: text("url"),
    numberValue: numeric("number_value", { precision: 12, scale: 2, mode: "number" }),
    textValue: text("text_value"),
    eventDate: date("event_date"),
    ...timestamps,
  },
  (t) => [check("kpi_evidence_items_kind_chk", inList(t.kind, ["file", "url", "number", "text"])), index("kpi_evidence_items_sub_idx").on(t.submissionId), index("kpi_evidence_items_entry_idx").on(t.entryId)],
);

export const kpiReviews = pgTable(
  "kpi_reviews",
  {
    id: pk(),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => kpiSubmissions.id, { onDelete: "cascade" }),
    stageNo: integer("stage_no").notNull().default(1),
    actorId: uuid("actor_id").notNull(),
    actorRole: text("actor_role").notNull(),
    decision: text("decision").notNull(),
    score: score("score"),
    approvedQuantity: integer("approved_quantity"),
    comment: text("comment"),
    decidedAt: tstz("decided_at").notNull().defaultNow(),
  },
  (t) => [
    check("kpi_reviews_decision_chk", inList(t.decision, KPI_REVIEW_DECISIONS)),
    check("kpi_reviews_comment_chk", sql`${t.decision} not in ('reject','return') or length(coalesce(${t.comment}, '')) > 0`),
    index("kpi_reviews_sub_idx").on(t.submissionId),
  ],
);

export const kpiSubmissionEvents = pgTable(
  "kpi_submission_events",
  {
    id: pk(),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => kpiSubmissions.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id"),
    fromStatus: text("from_status"),
    toStatus: text("to_status").notNull(),
    comment: text("comment"),
    at: tstz("at").notNull().defaultNow(),
  },
  (t) => [index("kpi_submission_events_sub_idx").on(t.submissionId)],
);

export const kpiFlags = pgTable(
  "kpi_flags",
  {
    id: pk(),
    periodId: uuid("period_id")
      .notNull()
      .references(() => kpiPeriods.id, { onDelete: "cascade" }),
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutors.id, { onDelete: "cascade" }),
    flag: text("flag").notNull(),
    value: integer("value").notNull().default(1),
    evidenceSubmissionId: uuid("evidence_submission_id").references(() => kpiSubmissions.id, { onDelete: "set null" }),
    status: text("status").notNull().default("proposed"),
    proposedBy: uuid("proposed_by"),
    confirmedBy: uuid("confirmed_by"),
    note: text("note"),
    /** Ishchi komissiya qarori (№, sana) — tasdiqlashda majburiy (0005). */
    decisionRef: text("decision_ref"),
    /** Dalil havolasi (false_data — majburiy; student_winner — diplom). */
    evidenceUrl: text("evidence_url"),
    /** Qo'shimcha: student_winner {studentId, level, event, place, wonOn}; over_norm {studentCount, normMax}. */
    details: jsonb("details").$type<Record<string, unknown>>(),
    confirmedAt: tstz("confirmed_at"),
    revokedBy: uuid("revoked_by"),
    revokeReason: text("revoke_reason"),
    ...editable,
  },
  (t) => [
    check("kpi_flags_flag_chk", inList(t.flag, KPI_FLAG_KINDS)),
    check("kpi_flags_status_chk", inList(t.status, ["proposed", "confirmed", "revoked"])),
    index("kpi_flags_period_idx").on(t.periodId, t.tutorId),
  ],
);
