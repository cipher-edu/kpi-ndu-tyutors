/** B1 — feature flaglar va ilova sozlamalari. ARCHITECTURE §6 #60–61, §14. Servis qatlami — B2 (`src/server/settings`). */
import { boolean, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { tstz } from "./_shared";

export const FEATURE_FLAG_KEYS = [
  "export.excel",
  "export.pdf",
  "integration.hemis",
  "visits.push_to_hemis",
  "kpi.dean_precheck",
  "kpi.allow_return",
  "kpi.tutor_upload",
  "kpi.tutor_edit",
  "kpi.tutor_delete",
  "rating.visible_to_tutors",
  "ai.summary",
  "anomaly.check",
  "jobs.nightly_recalc",
  "surveys.enabled",
  "surveys.student_oauth",
  "notify.email",
  "notify.telegram",
  "contest.enabled",
] as const;
export type FeatureFlagKey = (typeof FEATURE_FLAG_KEYS)[number];

export const featureFlags = pgTable("feature_flags", {
  key: text("key").primaryKey(),
  enabled: boolean("enabled").notNull().default(false),
  /** Ixtiyoriy cheklov: `{ roles?: string[], faculty_ids?: string[] }`. */
  scope: jsonb("scope").$type<Record<string, unknown>>(),
  description: text("description"),
  updatedBy: uuid("updated_by"),
  updatedAt: tstz("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

/** Kalitlar: `sync.schedule`, `calendar`, `risk.rules`, `students.norm`, `maintenance`, `hemis.limits` … Sirlar BU YERDA EMAS (`integration_secrets`). */
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedBy: uuid("updated_by"),
  updatedAt: tstz("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});
