/**
 * B1 — seed (idempotent): FAQAT ma'lumotnoma — feature flaglar, `app_settings` standartlari, `metric_defs`
 * (keyin KPI modellari, rollar). Demo/sintetik ma'lumot YO'Q (BRIEF "FAQAT REAL MA'LUMOT", D-62d): talaba/tyutor/guruh
 * ma'lumotlari faqat HEMIS sinxronidan keladi; testlar o'z fiksturalarini `tests/**` ichida yaratadi.
 * KPI modellari (`vm656`, `otfiv501`, `internal_b`) — Sprint 2 (`kpi-656.ts`, `kpi-501.ts`).
 * Superadmin — B2 (parol xeshi B2 modulida); B2 `seedSuperadmin(db)` eksport qilsa shu yerdan chaqiriladi.
 */
import { sql } from "drizzle-orm";
import type { DB } from "../client";
import { metricDefs } from "../schema/monitoring";
import { appSettings, featureFlags } from "../schema/settings";
import { FLAG_DEFAULTS, SETTINGS_DEFAULTS } from "./defaults";
import { METRIC_DEFS } from "./metric-defs";

export type SeedSummary = { flagsAdded: number; settingsAdded: number; metricDefs: number };

export async function seedBase(db: DB): Promise<SeedSummary> {
  const flags = await db
    .insert(featureFlags)
    .values(Object.entries(FLAG_DEFAULTS).map(([key, v]) => ({ key, enabled: v.enabled, description: v.description })))
    .onConflictDoNothing()
    .returning({ key: featureFlags.key });
  const settings = await db
    .insert(appSettings)
    .values(Object.entries(SETTINGS_DEFAULTS).map(([key, value]) => ({ key, value })))
    .onConflictDoNothing()
    .returning({ key: appSettings.key });
  // metric_defs — nom/birlik/tab yangilanadi (kod manbai), kalit barqaror
  const defs = await db
    .insert(metricDefs)
    .values(METRIC_DEFS.map((d) => ({ ...d })))
    .onConflictDoUpdate({
      target: metricDefs.key,
      set: { name: sql`excluded.name`, unit: sql`excluded.unit`, tab: sql`excluded.tab`, higherIsBetter: sql`excluded.higher_is_better`, updatedAt: sql`now()` },
    })
    .returning({ key: metricDefs.key });
  return { flagsAdded: flags.length, settingsAdded: settings.length, metricDefs: defs.length };
}

export async function runSeed(db: DB): Promise<SeedSummary> {
  return seedBase(db);
}
