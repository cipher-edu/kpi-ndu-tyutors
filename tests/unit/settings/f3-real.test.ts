/**
 * F3 · `/settings/*` real o'qish qatlami (BRIEF "FAQAT REAL MA'LUMOT", I-D02/I-D03):
 *  - `sync-model` sof yordamchilari (bo'sh/xato holatlar soxta raqamsiz);
 *  - `server/settings/read` — feature flaglar va integratsiyalar (sir qiymati hech qachon qaytmaydi);
 *  - `components/settings/api.server` — sinxron holati real `sync_runs`/`sync_errors` dan, mock yo'q.
 * Xotiradagi PGlite (D-64d) — `.data/pglite` ochilmaydi. Hamma qiymatlar sintetik.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("../api/_db")).createTestDb());

import { db } from "@/db/client";
import * as s from "@/db/schema";
import { clearSettingsCache, listFeatureFlags, listIntegrations } from "@/server/settings";
import { loadFaculties, loadFeatureFlags, loadIntegrations, loadSyncOverview } from "@/components/settings/api.server";
import { loadKpiResult } from "@/components/kpi/api.server";
import { estimateText, formatDuration, noteText, runDisabledReason, summarize } from "@/components/settings/sync-model";
import type { SyncOverviewDto } from "@/components/settings/types";
import type { SessionContext } from "@/server/auth";
import { actors, seed } from "../api/_seed";

const session = (a: unknown) => a as SessionContext;

describe("sync-model (sof)", () => {
  it("formatDuration — null/manfiy → tire, soniya/daqiqa/soat", () => {
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(-5)).toBe("—");
    expect(formatDuration(4_400)).toBe("4 s");
    expect(formatDuration(190_000)).toBe("3 daq 10 s");
    expect(formatDuration(3_725_000)).toBe("1 soat 2 daq");
  });

  it("noteText — ma'lum kod tarjimasi, noma'lum kod o'zi, bo'sh → null", () => {
    expect(noteText("UNAUTHORIZED")).toMatch(/token/i);
    expect(noteText("SOMETHING_NEW")).toBe("SOMETHING_NEW");
    expect(noteText(null)).toBeNull();
    // D-131: texnik izoh qismlari — o'zbekcha nom, son bo'shliq bilan; yil guruhlanmaydi
    expect(noteText("days:102,group_days:36283")).toBe("kunlar: 102 · guruh-kunlar: 36\u00a0283");
    expect(noteText("year:2025,keys:12")).toBe("o'quv yili: 2025 · kalitlar: 12");
    expect(noteText("x:1")).toBe("x:1");
  });

  it("estimateText — faqat yakunlangan, sahifali run bo'lsa", () => {
    const base = { id: "r", resource: "students", mode: "full", trigger: "cron", startedAt: null, finishedAt: null, itemsUpserted: 0, itemsDeactivated: 0, errorsCount: 0, note: null, triggeredBy: null };
    expect(estimateText(null)).toBeNull();
    expect(estimateText({ ...base, status: "running", pagesDone: 3, itemsSeen: 600, durationMs: null })).toBeNull();
    expect(estimateText({ ...base, status: "success", pagesDone: 0, itemsSeen: 0, durationMs: 1000 })).toBeNull();
    expect(estimateText({ ...base, status: "success", pagesDone: 86, itemsSeen: 17070, durationMs: 190_000 })).toBe("oxirgi run: 86 sahifa · 17070 yozuv · 3 daq 10 s");
  });

  it("summarize + runDisabledReason", () => {
    const r = (key: string, state: SyncOverviewDto["resources"][number]["state"]) => ({ key, state, lastRun: null }) as unknown as SyncOverviewDto["resources"][number];
    const sum = summarize({ resources: [r("a", "ok"), r("b", "stale"), r("c", "not_synced")], runs: [] });
    expect(sum.byState).toMatchObject({ ok: 1, stale: 1, not_synced: 1, failed: 0 });
    expect(sum.neverRan).toBe(true);
    const failed = summarize({ resources: [], runs: [{ status: "failed", note: "UNAUTHORIZED" } as SyncOverviewDto["runs"][number]] });
    expect(failed.tokenInvalid).toBe(true);
    expect(runDisabledReason({ hemisEnabled: false, running: false, hemis: null })).toMatch(/o'chirilgan/);
    expect(runDisabledReason({ hemisEnabled: true, running: true, hemis: null })).toMatch(/Boshqa sinxron/);
    expect(runDisabledReason({ hemisEnabled: true, running: false, hemis: null })).toBeNull();
  });
});

describe("real o'qish qatlami (PGlite)", () => {
  beforeAll(async () => {
    vi.stubEnv("HEMIS_API_TOKEN", "");
    vi.stubEnv("HEMIS_OAUTH_EMPLOYEE_CLIENT_SECRET", "");
    vi.stubEnv("HEMIS_OAUTH_EMPLOYEE_CLIENT_ID", "");
    await seed();
    await db.insert(s.featureFlags).values({ key: "integration.hemis", enabled: true }).onConflictDoUpdate({ target: s.featureFlags.key, set: { enabled: true } });
    clearSettingsCache();
  });
  afterAll(() => vi.unstubAllEnvs());

  it("listFeatureFlags — barcha kalitlar; seed qilinmagan → enabled:false, updatedAt:null", async () => {
    const flags = await listFeatureFlags();
    expect(flags.find((f) => f.key === "integration.hemis")?.enabled).toBe(true);
    const missing = flags.find((f) => f.key === "contest.enabled");
    expect(missing).toMatchObject({ enabled: false });
    const loaded = await loadFeatureFlags();
    expect(loaded.ok).toBe(true);
  });

  it("listIntegrations — env/DB manbasi, sir qiymati yo'q; 401 bilan tugagan sync → invalid", async () => {
    let items = await listIntegrations();
    expect(items.find((i) => i.key === "hemis_api")).toMatchObject({ configured: false, source: null, status: "unknown" });

    vi.stubEnv("HEMIS_API_TOKEN", "FAKE-token-ending-zz99");
    await db.insert(s.syncRuns).values({ resource: "departments", mode: "full", trigger: "manual", status: "failed", error: "UNAUTHORIZED", startedAt: new Date(Date.now() - 60_000), finishedAt: new Date() });
    items = await listIntegrations();
    const api = items.find((i) => i.key === "hemis_api")!;
    expect(api).toMatchObject({ configured: true, source: "env", status: "invalid", hint: null });
    expect(api.lastCheck?.ok).toBe(false);

    await db.insert(s.integrationSecrets).values({ key: "telegram.bot", sealed: "SEALED-NEVER-RETURNED", hint: "ab12", status: "ok" });
    const tg = (await listIntegrations()).find((i) => i.key === "telegram")!;
    expect(tg).toMatchObject({ configured: true, source: "db", hint: "ab12", status: "ok" });
    const loaded = await loadIntegrations();
    expect(JSON.stringify(loaded)).not.toContain("SEALED-NEVER-RETURNED");
    expect(JSON.stringify(loaded)).not.toContain("FAKE-token-ending-zz99");
  });

  it("loadSyncOverview — real runlar/xatolar, flag holati; summary ruxsatida 403", async () => {
    const [run] = await db
      .insert(s.syncRuns)
      .values({ resource: "students", mode: "full", trigger: "cron", status: "partial", pagesDone: 86, itemsSeen: 17070, itemsUpserted: 17000, errorsCount: 1, startedAt: new Date(Date.now() - 200_000), finishedAt: new Date(Date.now() - 10_000) })
      .returning({ id: s.syncRuns.id });
    await db.insert(s.syncErrors).values({ runId: run!.id, page: 3, hemisId: 999, code: "SCHEMA", message: "field: gender.code" });

    const o = await loadSyncOverview(session(actors.admin));
    expect(o.ok).toBe(true);
    if (!o.ok) return;
    expect(o.data.hemisEnabled).toBe(true);
    const st = o.data.resources.find((r) => r.key === "students")!;
    expect(st.lastRun).toMatchObject({ status: "partial", itemsSeen: 17070, pagesDone: 86, errorsCount: 1 });
    expect(st.lastSuccessAt).not.toBeNull();
    expect(o.data.resources.find((r) => r.key === "contracts")?.state).toBe("not_synced");
    expect(o.data.errors[0]).toMatchObject({ resource: "students", hemisId: 999, code: "SCHEMA" });

    const denied = await loadSyncOverview(session(actors.dean));
    expect(denied.ok).toBe(false);
  });

  it("loadFaculties — HEMIS'dan sinxronlangan bo'limlar (uuid), mock emas", async () => {
    const f = await loadFaculties(session(actors.admin));
    expect(f.ok && f.data.map((x) => x.label).sort()).toEqual(["Fizika fakulteti", "Tarix fakulteti"]);
  });

  it("loadKpiResult — soxta ball yo'q, sababi bilan bo'sh", async () => {
    const r = await loadKpiResult("any", "any");
    expect(r).toMatchObject({ ok: true, data: null, reason: "kpi_not_configured" });
  });
});

describe("F3 papkalarida mock/demo qolmagan", () => {
  const roots = ["src/components/settings", "src/components/kpi", "src/app/(app)/settings"];
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const p = join(dir, n);
      return statSync(p).isDirectory() ? files(p) : [p];
    });
  it("mock.ts fayllari va MOCK_ importlari yo'q; /dev F3 vitrinalari o'chirilgan", () => {
    for (const r of roots) {
      for (const f of files(r)) {
        expect(f).not.toMatch(/mock\.ts$/);
        expect(readFileSync(f, "utf8")).not.toMatch(/\bMOCK_|KPI_MOCK_CASES|from "\.\/mock"/);
      }
    }
    for (const d of ["src/app/dev/_f3", "src/app/dev/kpi-panel", "src/app/dev/settings"]) {
      expect(() => statSync(d)).toThrow();
    }
  });
});
