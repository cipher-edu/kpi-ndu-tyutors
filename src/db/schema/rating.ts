/**
 * KPI natijalari (ARCHITECTURE §6 #47–#49). K1 (2026-12-11). Reyting — `kpi_results` dan server tartibida
 * (`total DESC, score_a DESC, raw_a DESC, full_name ASC`, §0.8) hisoblanadi; `kpi_rating_snapshots` (#50) — davr yopilganda qotirilgan
 * reyting (o'zgarmas; qayta ochib yopilsa yangi snapshot `seq+1`). Migratsiya 0005.
 */
import { boolean, check, index, integer, jsonb, pgTable, primaryKey, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { inList, pk, score, timestamps, tstz } from "./_shared";
import { kpiPeriods } from "./kpi";
import { tutors } from "./people";

export const kpiResults = pgTable(
  "kpi_results",
  {
    periodId: uuid("period_id")
      .notNull()
      .references(() => kpiPeriods.id, { onDelete: "cascade" }),
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutors.id, { onDelete: "cascade" }),
    scoreA: score("score_a").notNull(),
    rawA: score("raw_a").notNull(),
    overflow: score("overflow").notNull().default(0),
    scoreB: score("score_b"),
    total: score("total").notNull(),
    categoryCode: text("category_code"),
    categoryForced: boolean("category_forced").notNull().default(false),
    bonusCapPct: score("bonus_cap_pct"),
    thresholdsFailed: jsonb("thresholds_failed").$type<string[]>(),
    blockScores: jsonb("block_scores").$type<Record<string, number>>(),
    /** To'liq `KpiResult` (centi). */
    result: jsonb("result").$type<Record<string, unknown>>().notNull(),
    /** D-123: hisobdagi `KpiInput` (e'tiroz bo'yicha yopilgan davrni deterministik qayta hisoblash uchun). */
    input: jsonb("input").$type<Record<string, unknown>>(),
    inputHash: text("input_hash").notNull(),
    modelHash: text("model_hash").notNull(),
    engineVersion: text("engine_version").notNull(),
    status: text("status").notNull().default("provisional"),
    finalizedAt: tstz("finalized_at"),
    finalizedBy: uuid("finalized_by"),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.periodId, t.tutorId] }), check("kpi_results_status_chk", inList(t.status, ["provisional", "final"]))],
);

export const kpiScores = pgTable(
  "kpi_scores",
  {
    id: pk(),
    periodId: uuid("period_id")
      .notNull()
      .references(() => kpiPeriods.id, { onDelete: "cascade" }),
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutors.id, { onDelete: "cascade" }),
    criterionCode: text("criterion_code").notNull(),
    blockCode: text("block_code").notNull(),
    part: text("part").notNull().default("A"),
    rawValue: score("raw_value"),
    numerator: score("numerator"),
    denominator: score("denominator"),
    score: score("score"),
    status: text("status").notNull(),
    explain: text("explain"),
    source: text("source").notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("kpi_scores_uq").on(t.periodId, t.tutorId, t.part, t.criterionCode), index("kpi_scores_period_idx").on(t.periodId)],
);

export const kpiResultDiffs = pgTable(
  "kpi_result_diffs",
  {
    id: pk(),
    periodId: uuid("period_id")
      .notNull()
      .references(() => kpiPeriods.id, { onDelete: "cascade" }),
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutors.id, { onDelete: "cascade" }),
    oldEngineVersion: text("old_engine_version"),
    newEngineVersion: text("new_engine_version").notNull(),
    oldTotal: score("old_total"),
    newTotal: score("new_total").notNull(),
    at: tstz("at").notNull().defaultNow(),
  },
  (t) => [index("kpi_result_diffs_idx").on(t.periodId, t.tutorId)],
);

/** Snapshot qatori (nomlar ham qotiriladi — keyin xodim nomi o'zgarsa ham tarix o'zgarmaydi). */
export type RatingSnapshotRow = {
  tutorId: string;
  fullName: string;
  facultyId: string | null;
  facultyName: string | null;
  rank: number | null;
  rankLabel: string;
  A: number;
  rawA: number;
  B: number | null;
  total: number;
  categoryCode: string | null;
  categoryLabel: string;
  categoryForced: boolean;
};

export const kpiRatingSnapshots = pgTable(
  "kpi_rating_snapshots",
  {
    id: pk(),
    periodId: uuid("period_id")
      .notNull()
      .references(() => kpiPeriods.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull().default(1),
    reason: text("reason").notNull().default("close"),
    takenAt: tstz("taken_at").notNull().defaultNow(),
    takenBy: uuid("taken_by"),
    engineVersion: text("engine_version").notNull(),
    modelHash: text("model_hash"),
    n: integer("n").notNull(),
    notEvaluated: integer("not_evaluated").notNull().default(0),
    stats: jsonb("stats").$type<{ mean: number; median: number } | null>(),
    rows: jsonb("rows").$type<RatingSnapshotRow[]>().notNull(),
  },
  (t) => [uniqueIndex("kpi_rating_snapshots_uq").on(t.periodId, t.seq), check("kpi_rating_snapshots_reason_chk", inList(t.reason, ["close", "manual", "appeal"]))],
);
