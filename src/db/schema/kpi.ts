/**
 * KPI yadrosi — modellar, versiyalar, bloklar, mezonlar, shkala, chegaraviy talablar, modifikatorlar, og'irliklar,
 * davrlar va qatnashuvchilar (ARCHITECTURE §6 #29–#39). K1 (2026-12-11) yaratdi — K2 (`/kpi/models`, `/kpi/periods`)
 * shu jadvallarga yozadi, K1 sahifalari (`/kpi/my|review|results|rating`) o'qiydi.
 * Dvigatel bilan shartnoma: `src/server/kpi/model.ts` (`loadModelDef`) jadvallardan `KpiModelVersionDef` yig'adi — konvertsiyasiz (ball).
 */
import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, jsonb, pgTable, primaryKey, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { editable, i18n, inList, pk, ratio, score, timestamps, tstz, versioned } from "./_shared";
import { tutors } from "./people";

export const KPI_PARTS = ["A", "B"] as const;
export const KPI_VERSION_STATUSES = ["draft", "published", "archived"] as const;
export const KPI_CRITERION_KINDS = ["auto_metric", "range", "manual_scale", "boolean", "quantity_capped", "survey", "competitive"] as const;
export const KPI_PERIOD_KINDS = ["quarter", "year"] as const;
export const KPI_PERIOD_STATUSES = ["draft", "open", "review", "closed", "archived"] as const;
export type KpiPeriodStatus = (typeof KPI_PERIOD_STATUSES)[number];

export const kpiModels = pgTable(
  "kpi_models",
  {
    id: pk(),
    code: text("code").notNull().unique(),
    part: text("part").notNull(),
    name: i18n("name").notNull(),
    legalBasis: text("legal_basis"),
    isActive: boolean("is_active").notNull().default(false),
    ...editable,
  },
  (t) => [
    check("kpi_models_part_chk", inList(t.part, KPI_PARTS)),
    uniqueIndex("kpi_models_active_part_uq").on(t.part).where(sql`${t.isActive} and ${t.deletedAt} is null`),
  ],
);

export const kpiModelVersions = pgTable(
  "kpi_model_versions",
  {
    id: pk(),
    modelId: uuid("model_id")
      .notNull()
      .references(() => kpiModels.id, { onDelete: "cascade" }),
    versionNo: integer("version_no").notNull(),
    status: text("status").notNull().default("draft"),
    totalMax: score("total_max").notNull().default(100),
    effectiveFrom: date("effective_from"),
    approvalDocNumber: text("approval_doc_number"),
    approvalDocDate: date("approval_doc_date"),
    /** D-123: ish beruvchi (ichki buyruq) — tasdiqlagan shaxs lavozimi va F.I.O., buyruq fayli (PDF, `files.id`). */
    approverPosition: text("approver_position"),
    approverName: text("approver_name"),
    approvalDocFileId: uuid("approval_doc_file_id"),
    /** `{ cap, missing, zero }` — dvigatel `KpiPolicy` (og'irliklarsiz); B: `bScoring` (`sum` — D-123, `weighted` — eski). */
    policy: jsonb("policy").$type<Record<string, unknown>>(),
    /** Tyutor yuklama me'yori `{min, max}` (standart 120/150). */
    loadNorm: jsonb("load_norm").$type<{ min: number; max: number }>(),
    modelHash: text("model_hash"),
    publishedAt: tstz("published_at"),
    publishedBy: uuid("published_by"),
    /** D-128: qoralama savatga tushganda — kim va sabab (model ham birga o'chgan bo'lsa `deletedWithModel`). */
    deletedBy: uuid("deleted_by"),
    deletedReason: text("deleted_reason"),
    deletedWithModel: boolean("deleted_with_model").notNull().default(false),
    ...editable,
  },
  (t) => [
    check("kpi_model_versions_status_chk", inList(t.status, KPI_VERSION_STATUSES)),
    uniqueIndex("kpi_model_versions_uq").on(t.modelId, t.versionNo),
  ],
);

export const kpiBlocks = pgTable(
  "kpi_blocks",
  {
    id: pk(),
    versionId: uuid("version_id")
      .notNull()
      .references(() => kpiModelVersions.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: i18n("name").notNull(),
    maxScore: score("max_score").notNull(),
    evaluatorRole: text("evaluator_role"),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps,
  },
  (t) => [uniqueIndex("kpi_blocks_uq").on(t.versionId, t.code)],
);

export const kpiCriteria = pgTable(
  "kpi_criteria",
  {
    id: pk(),
    blockId: uuid("block_id")
      .notNull()
      .references(() => kpiBlocks.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: i18n("name").notNull(),
    /** Mexanizm (tyutorga ko'rinadigan tavsif). */
    description: text("description"),
    validity: text("validity"),
    maxScore: score("max_score").notNull(),
    kind: text("kind").notNull(),
    /** Turga xos (zod): `CriterionConfigByKind[kind]`. */
    config: jsonb("config").$type<Record<string, unknown>>().notNull(),
    dataSource: text("data_source"),
    evaluatorRole: text("evaluator_role"),
    evidenceRequired: boolean("evidence_required").notNull().default(true),
    fieldsSchema: jsonb("fields_schema").$type<unknown>(),
    frequency: text("frequency").notNull().default("quarter"),
    weight: ratio("weight"),
    visibleToTutor: boolean("visible_to_tutor").notNull().default(true),
    explain: i18n("explain"),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps,
  },
  (t) => [
    check("kpi_criteria_kind_chk", inList(t.kind, KPI_CRITERION_KINDS)),
    check("kpi_criteria_freq_chk", inList(t.frequency, ["quarter", "year"])),
    index("kpi_criteria_block_idx").on(t.blockId),
  ],
);

export const kpiScales = pgTable(
  "kpi_scales",
  {
    id: pk(),
    versionId: uuid("version_id")
      .notNull()
      .references(() => kpiModelVersions.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: i18n("name").notNull(),
    minScore: score("min_score").notNull(),
    bonusCapPct: score("bonus_cap_pct"),
    color: text("color"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [uniqueIndex("kpi_scales_uq").on(t.versionId, t.code)],
);

export const kpiThresholds = pgTable("kpi_thresholds", {
  id: pk(),
  versionId: uuid("version_id")
    .notNull()
    .references(() => kpiModelVersions.id, { onDelete: "cascade" }),
  code: text("code").notNull(),
  /** `{type:"metric",key}` | `{type:"flag",key}` */
  source: jsonb("source").$type<Record<string, unknown>>().notNull(),
  op: text("op").notNull(),
  value: jsonb("value").$type<number | boolean>().notNull(),
  effect: text("effect").notNull().default("force_lowest_category"),
  explain: i18n("explain"),
});

export const kpiModifierDefs = pgTable("kpi_modifier_defs", {
  id: pk(),
  versionId: uuid("version_id")
    .notNull()
    .references(() => kpiModelVersions.id, { onDelete: "cascade" }),
  code: text("code").notNull(),
  kind: text("kind").notNull(),
  value: ratio("value").notNull(),
  condition: jsonb("condition").$type<Record<string, unknown>>().notNull(),
  orderNo: integer("order_no").notNull(),
  requiresEvidence: boolean("requires_evidence").notNull().default(false),
  explain: i18n("explain"),
});

export const kpiApprovalStages = pgTable("kpi_approval_stages", {
  id: pk(),
  versionId: uuid("version_id")
    .notNull()
    .references(() => kpiModelVersions.id, { onDelete: "cascade" }),
  blockId: uuid("block_id").references(() => kpiBlocks.id, { onDelete: "cascade" }),
  stageNo: integer("stage_no").notNull().default(1),
  role: text("role").notNull(),
  deadlineWorkDays: integer("deadline_work_days").notNull().default(3),
});

export const kpiWeightSets = pgTable(
  "kpi_weight_sets",
  {
    id: pk(),
    name: text("name").notNull(),
    wA: ratio("w_a").notNull(),
    wB: ratio("w_b").notNull(),
    docNumber: text("doc_number").notNull(),
    docDate: date("doc_date").notNull(),
    docFileId: uuid("doc_file_id"),
    approvedBy: uuid("approved_by"),
    ...timestamps,
  },
  (t) => [check("kpi_weight_sets_sum_chk", sql`${t.wA} + ${t.wB} = 1`)],
);

export const kpiPeriods = pgTable(
  "kpi_periods",
  {
    id: pk(),
    name: text("name").notNull(),
    kind: text("kind").notNull().default("quarter"),
    parentId: uuid("parent_id"),
    startsOn: date("starts_on").notNull(),
    endsOn: date("ends_on").notNull(),
    submitDeadline: tstz("submit_deadline"),
    aVersionId: uuid("a_version_id").references(() => kpiModelVersions.id, { onDelete: "restrict" }),
    bVersionId: uuid("b_version_id").references(() => kpiModelVersions.id, { onDelete: "restrict" }),
    weightSetId: uuid("weight_set_id").references(() => kpiWeightSets.id, { onDelete: "restrict" }),
    status: text("status").notNull().default("draft"),
    closedAt: tstz("closed_at"),
    closedBy: uuid("closed_by"),
    ...editable,
  },
  (t) => [
    check("kpi_periods_kind_chk", inList(t.kind, KPI_PERIOD_KINDS)),
    check("kpi_periods_status_chk", inList(t.status, KPI_PERIOD_STATUSES)),
    check("kpi_periods_dates_chk", sql`${t.startsOn} <= ${t.endsOn}`),
    index("kpi_periods_status_idx").on(t.status),
  ],
);

export const kpiParticipants = pgTable(
  "kpi_participants",
  {
    periodId: uuid("period_id")
      .notNull()
      .references(() => kpiPeriods.id, { onDelete: "cascade" }),
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutors.id, { onDelete: "cascade" }),
    studentCount: integer("student_count").notNull().default(0),
    loadCoef: ratio("load_coef"),
    included: boolean("included").notNull().default(true),
    reason: text("reason"),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.periodId, t.tutorId] })],
);

/**
 * D-123: KPI bajarish normalari — davr (chorak) × mezon. Nashr qilingan model versiyasi o'zgarmaydi; dvigatel hisobda
 * norma bor bo'lsa shuni, yo'q bo'lsa model config'ini ishlatadi. Max ball normada YO'Q (nizom bo'yicha qat'iy).
 * `norm` — `CriterionNorm` (`src/server/kpi/engine/types.ts`), zod bilan tekshiriladi (`src/server/kpi/norms.ts`).
 */
export const kpiPeriodNorms = pgTable(
  "kpi_period_norms",
  {
    id: pk(),
    periodId: uuid("period_id")
      .notNull()
      .references(() => kpiPeriods.id, { onDelete: "cascade" }),
    part: text("part").notNull().default("A"),
    criterionCode: text("criterion_code").notNull(),
    norm: jsonb("norm").$type<Record<string, unknown>>().notNull(),
    updatedBy: uuid("updated_by"),
    ...timestamps,
    ...versioned,
  },
  (t) => [check("kpi_period_norms_part_chk", inList(t.part, KPI_PARTS)), uniqueIndex("kpi_period_norms_uq").on(t.periodId, t.part, t.criterionCode)],
);
