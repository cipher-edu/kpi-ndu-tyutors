/** B1 — seed: faqat ma'lumotnoma (flaglar, app_settings, metric_defs), idempotentlik; demo/sintetik ma'lumot YO'Q (D-62d). */
import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { count, eq } from "drizzle-orm";
import { migratePgliteClient } from "../../../src/db/migrate";
import * as schema from "../../../src/db/schema";
import type { DB } from "../../../src/db/client";
import { runSeed } from "../../../src/db/seed/index";
import { FLAG_DEFAULTS } from "../../../src/db/seed/defaults";
import { METRIC_DEFS } from "../../../src/db/seed/metric-defs";
import { FEATURE_FLAG_KEYS } from "../../../src/db/schema/settings";

async function freshDb(): Promise<DB> {
  const client = new PGlite();
  await migratePgliteClient(client);
  return drizzle(client, { schema }) as unknown as DB;
}

describe("seed", () => {
  it("base: all §14 flags, settings, metric_defs; admin changes are not overwritten", async () => {
    const db = await freshDb();
    const s1 = await runSeed(db);
    expect(Object.keys(FLAG_DEFAULTS).sort()).toEqual([...FEATURE_FLAG_KEYS].sort());
    expect(s1).toMatchObject({ flagsAdded: FEATURE_FLAG_KEYS.length, metricDefs: METRIC_DEFS.length });
    expect(new Set(METRIC_DEFS.map((m) => m.key)).size).toBe(METRIC_DEFS.length);
    const tabs = new Set(METRIC_DEFS.map((m) => m.tab));
    for (const t of ["students", "logins", "tasks", "academic", "attendance", "status", "social", "contract", "visits"]) expect(tabs.has(t)).toBe(true);

    await db.update(schema.featureFlags).set({ enabled: false }).where(eq(schema.featureFlags.key, "export.excel"));
    const s2 = await runSeed(db);
    expect(s2.flagsAdded).toBe(0);
    expect(s2.settingsAdded).toBe(0);
    const [f] = await db.select().from(schema.featureFlags).where(eq(schema.featureFlags.key, "export.excel"));
    expect(f.enabled).toBe(false);
    const [zones] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, "monitoring.zones"));
    expect(zones.value).toMatchObject({ coverage: { green: 80, yellow: 50 }, load: { min: 120, max: 150 } });
    const [sched] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, "sync.schedule"));
    // D-74: standart jadval — bitta tungi to'liq zanjir (00:00, `all`)
    expect(sched.value).toEqual({ entries: [{ resource: "all", cron: "0 0 * * *", mode: "full" }] });
  });

  it("no demo data: seed writes no departments/groups/employees/tutors/students", async () => {
    const db = await freshDb();
    await runSeed(db);
    for (const t of [schema.departments, schema.groups, schema.employees, schema.tutors, schema.students, schema.tutorStudents]) {
      expect((await db.select({ c: count() }).from(t))[0].c).toBe(0);
    }
  });
});
