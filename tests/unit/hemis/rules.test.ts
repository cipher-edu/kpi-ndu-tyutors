/**
 * B2 — BRIEF 6/7 va limitator xavfsizligi modul ichida majburlanadi (I-40, I-44, I-42). Kalitlar soxta.
 *   - fetchVersionInfo: 15 daqiqada ≤ 1 HEMIS chaqiruvi (natija/xato keshi + jarayonlararo `hemis_request_log` himoyasi);
 *   - tutorRefresh: faqat oxirgi 2 kunda faol tyutor (aks holda HEMIS'ga bormaydi, `null`);
 *   - HEMIS_TIMEOUT_MS ≤ 30 s (ijara 60 s dan oldin tugaydi);
 *   - settings `oauthRedirectUri` qayta eksporti.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("../auth/_authdb")).createAuthTestDb());

import { db } from "@/db/client";
import { hemisRequestLog, sessions, users } from "@/db/schema/auth";
import { fetchVersionInfo, resetVersionInfoCache, VERSION_INFO_TTL_MS } from "@/server/hemis/data";
import { HEMIS_TIMEOUT_MAX_MS, hemisTimeoutMs } from "@/server/hemis/http";
import { createHemisLimiter } from "@/server/hemis/limiter";
import { tutorLogin, tutorRecentlyActive, tutorRefresh } from "@/server/hemis/tutor";
import { oauthRedirectUri } from "@/server/settings";
import { MOCK, startHemisMock, type HemisMock } from "../../mocks/hemis/server";

let mock: HemisMock;
const lim = () => createHemisLimiter({ key: `rules-${Math.random()}`, maxRps: 8, maxConcurrency: 1, minPauseMs: 200 });
const versionCalls = () => mock.state.stats.byPath["/rest/v1/data/version-info"] ?? 0;
const refreshCalls = () => mock.state.stats.byPath["/rest/ver1/tutor/auth/refresh-token"] ?? 0;
const DAY = 24 * 3600_000;

beforeAll(async () => {
  mock = await startHemisMock({ port: 0 });
  vi.stubEnv("HEMIS_ALLOW_HTTP", "1");
  vi.stubEnv("APP_ORIGIN", "http://127.0.0.1:3200");
  vi.stubEnv("HEMIS_API_BASE_URL", `${mock.url}/rest`);
  vi.stubEnv("HEMIS_API_TOKEN", MOCK.apiToken);
  vi.stubEnv("SECRET_BOX_KEY", "test-only-secret-box-key-0123456789abcdef");
});
afterAll(async () => {
  await mock.close();
  vi.unstubAllEnvs();
});
beforeEach(async () => {
  mock.reset();
  resetVersionInfoCache();
  await db.delete(hemisRequestLog);
});

describe("I-40: fetchVersionInfo ≤ 1 per 15 min (BRIEF 6)", () => {
  it("second call within 15 min is served from cache; after TTL — HEMIS again", async () => {
    let t = Date.now();
    const now = () => t;
    await fetchVersionInfo({ limiter: lim(), now });
    await fetchVersionInfo({ limiter: lim(), now });
    t += 14 * 60_000;
    await fetchVersionInfo({ limiter: lim(), now });
    expect(versionCalls()).toBe(1);
    // TTL o'tdi (jurnal yozuvi ham eskirgan deb hisoblaymiz)
    await db.delete(hemisRequestLog);
    t += VERSION_INFO_TTL_MS;
    await fetchVersionInfo({ limiter: lim(), now });
    expect(versionCalls()).toBe(2);
  });

  it("errors are cached too (failing health check does not hammer HEMIS)", async () => {
    mock.setScenario("server_error", { count: 5 });
    await expect(fetchVersionInfo({ limiter: lim() })).rejects.toMatchObject({ code: "SERVER_ERROR" });
    await expect(fetchVersionInfo({ limiter: lim() })).rejects.toMatchObject({ code: "SERVER_ERROR" });
    expect(versionCalls()).toBe(1);
  });

  it("cross-process: another process called within 15 min (request log) → CIRCUIT_OPEN, HEMIS not called", async () => {
    await db.insert(hemisRequestLog).values({ bucket: "backend", method: "GET", endpoint: "/rest/v1/data/version-info", status: 200, durationMs: 5 });
    const err = (await fetchVersionInfo({ limiter: lim() }).catch((e: unknown) => e)) as { code: string; retryAfterMs: number };
    expect(err).toMatchObject({ code: "CIRCUIT_OPEN" });
    expect(err.retryAfterMs).toBeGreaterThan(14 * 60_000);
    expect(versionCalls()).toBe(0);
  });
});

describe("I-40: tutorRefresh only for active tutors (BRIEF 7)", () => {
  async function tutorUser(login: string, lastLoginAt: Date | null, lastSeenAt?: Date) {
    const [u] = await db.insert(users).values({ login, name: "Sintetik", status: "active", lastLoginAt }).returning({ id: users.id });
    if (lastSeenAt) {
      await db.insert(sessions).values({ id: `s-${login}`, userId: u.id, authMethod: "tutor", expiresAt: new Date(Date.now() + DAY), lastSeenAt });
    }
    return u.id;
  }

  it("inactive > 2 days → null, HEMIS not called", async () => {
    const id = await tutorUser("old-tutor", new Date(Date.now() - 3 * DAY));
    expect(await tutorRecentlyActive(id)).toBe(false);
    expect(await tutorRefresh("rt-fake", { userId: id, limiter: lim() })).toBeNull();
    expect(refreshCalls()).toBe(0);
  });

  it("never logged in → null", async () => {
    const id = await tutorUser("never-tutor", null);
    expect(await tutorRefresh("rt-fake", { userId: id, limiter: lim() })).toBeNull();
    expect(refreshCalls()).toBe(0);
  });

  it("active (recent session) → refreshed via HEMIS", async () => {
    const id = await tutorUser("fresh-tutor", new Date(Date.now() - 5 * DAY), new Date(Date.now() - 3600_000));
    expect(await tutorRecentlyActive(id)).toBe(true);
    const lg = await tutorLogin("tutor01", MOCK.tutorPassword, { limiter: lim() });
    const r = await tutorRefresh(lg.refresh_token!, { userId: id, limiter: lim(), perTutor: false });
    expect(r?.token).toBeTruthy();
    expect(refreshCalls()).toBe(1);
  });
});

describe("I-44: HEMIS timeout clamp", () => {
  it("HEMIS_TIMEOUT_MS > 30 s is clamped (lease 60 s cannot expire mid-request)", () => {
    vi.stubEnv("HEMIS_TIMEOUT_MS", "120000");
    expect(hemisTimeoutMs()).toBe(HEMIS_TIMEOUT_MAX_MS);
    expect(hemisTimeoutMs(90_000)).toBe(30_000);
    vi.stubEnv("HEMIS_TIMEOUT_MS", "garbage");
    expect(hemisTimeoutMs()).toBe(15_000);
    vi.stubEnv("HEMIS_TIMEOUT_MS", "5000");
    expect(hemisTimeoutMs()).toBe(5000);
    expect(HEMIS_TIMEOUT_MAX_MS * 2).toBeLessThanOrEqual(60_000);
  });
});

describe("I-42: settings re-exports oauthRedirectUri", () => {
  it("same value as hemis/config", () => {
    expect(oauthRedirectUri("employee")).toBe("http://127.0.0.1:3200/api/auth/hemis/employee/callback");
  });
});
