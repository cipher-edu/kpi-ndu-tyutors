/** B1 — monitoring: metrika ta'riflari, snapshotlar, anomaliyalar, risk ballari, AI xulosalar. ARCHITECTURE §6 #24–28. */
import { boolean, check, date, index, integer, jsonb, numeric, pgTable, smallint, text, unique, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { i18n, inList, pk, timestamps, tstz } from "./_shared";
import { students } from "./students";

/** Metrika ta'riflari (seed: B1). `tab` — monitoring tabi (§ BRIEF 9 tab) yoki `dashboard`/`kpi`. */
export const metricDefs = pgTable("metric_defs", {
  key: text("key").primaryKey(),
  name: i18n("name").notNull(),
  unit: text("unit"),
  tab: text("tab"),
  higherIsBetter: boolean("higher_is_better").notNull().default(true),
  ...timestamps,
});

export const SNAPSHOT_SCOPES = ["tutor", "group", "faculty", "university"] as const;
export type SnapshotScope = (typeof SNAPSHOT_SCOPES)[number];

/**
 * Kunlik agregatlar (sahifalar faqat shundan o'qiydi — HEMIS'ni chaqirmaydi).
 * `scope_id` — university uchun NULL; UNIQUE NULLS NOT DISTINCT (PG15+, PGlite'da ishlaydi).
 */
export const monitoringSnapshots = pgTable(
  "monitoring_snapshots",
  {
    id: pk(),
    snapshotDate: date("snapshot_date").notNull(),
    scopeType: text("scope_type").notNull(),
    scopeId: uuid("scope_id"),
    metric: text("metric")
      .notNull()
      .references(() => metricDefs.key, { onDelete: "cascade" }),
    value: numeric("value", { precision: 14, scale: 4, mode: "number" }),
    numerator: numeric("numerator", { precision: 14, scale: 4, mode: "number" }),
    denominator: numeric("denominator", { precision: 14, scale: 4, mode: "number" }),
    source: text("source"),
    runId: uuid("run_id"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    check("monitoring_snapshots_scope_chk", inList(t.scopeType, SNAPSHOT_SCOPES)),
    check(
      "monitoring_snapshots_scope_id_chk",
      sql`(${t.scopeType} = 'university') = (${t.scopeId} is null)`,
    ),
    unique("monitoring_snapshots_uq").on(t.snapshotDate, t.scopeType, t.scopeId, t.metric).nullsNotDistinct(),
    index("monitoring_snapshots_metric_idx").on(t.metric, t.scopeType, t.snapshotDate),
  ],
);

export const ANOMALY_SEVERITIES = ["low", "medium", "high"] as const;
export const ANOMALY_STATUSES = ["open", "ack", "resolved"] as const;

/** Ma'lumot sifati/anomaliyalari (§11.1). Ballni o'zgartirmaydi — faqat ogohlantirish. */
export const anomalies = pgTable(
  "anomalies",
  {
    id: pk(),
    rule: text("rule").notNull(),
    severity: text("severity").notNull(),
    entity: text("entity").notNull(),
    entityId: uuid("entity_id"),
    details: jsonb("details"),
    status: text("status").notNull().default("open"),
    detectedAt: tstz("detected_at").notNull().defaultNow(),
    resolvedBy: uuid("resolved_by"),
    resolvedAt: tstz("resolved_at"),
  },
  (t) => [
    check("anomalies_severity_chk", inList(t.severity, ANOMALY_SEVERITIES)),
    check("anomalies_status_chk", inList(t.status, ANOMALY_STATUSES)),
    index("anomalies_open_idx").on(t.rule, t.entity, t.entityId).where(sql`${t.status} <> 'resolved'`),
    index("anomalies_detected_idx").on(t.detectedAt),
  ],
);

export const RISK_LEVELS = ["high", "medium", "stable"] as const;

export const studentRiskScores = pgTable(
  "student_risk_scores",
  {
    studentId: uuid("student_id")
      .primaryKey()
      .references(() => students.id, { onDelete: "cascade" }),
    score: smallint("score").notNull(),
    level: text("level").notNull(),
    critical: boolean("critical").notNull().default(false),
    reasons: jsonb("reasons").$type<string[]>().notNull().default([]),
    /** D-125: xavf modeli omillari (kalit, qiymat, ulush 0..1, ball, izoh) — kartada tushuntirish. */
    factors: jsonb("factors").$type<Record<string, unknown>[]>().notNull().default([]),
    computedAt: tstz("computed_at").notNull().defaultNow(),
  },
  (t) => [
    check("student_risk_scores_score_chk", sql`${t.score} between 0 and 100`),
    check("student_risk_scores_level_chk", inList(t.level, RISK_LEVELS)),
    index("student_risk_scores_level_idx").on(t.level, t.score),
  ],
);

/** AI matnli xulosalar (faqat agregat; `ai.summary` flag). */
export const aiSummaries = pgTable(
  "ai_summaries",
  {
    id: pk(),
    scope: text("scope").notNull(),
    inputHash: text("input_hash").notNull(),
    text: text("text").notNull(),
    tokensUsed: integer("tokens_used"),
    generatedAt: tstz("generated_at").notNull().defaultNow(),
  },
  (t) => [index("ai_summaries_scope_idx").on(t.scope, t.generatedAt)],
);
