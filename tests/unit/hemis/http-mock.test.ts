/**
 * hemisFetch + HEMIS mock server (:0) — 429, CAPTCHA_REQUIRED, 5xx, 4xx, so'rov jurnali.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("../auth/_authdb")).createAuthTestDb());

import { desc } from "drizzle-orm";
import { db } from "@/db/client";
import { hemisRequestLog } from "@/db/schema/auth";
import { hemisFetch } from "@/server/hemis/http";
import { createHemisLimiter } from "@/server/hemis/limiter";
import { MOCK, startHemisMock, type HemisMock } from "../../mocks/hemis/server";

let mock: HemisMock;
let n = 0;
/** Har test — alohida limitator kaliti (pauzalar bir-biriga ta'sir qilmasin). */
const lim = (o: Parameters<typeof createHemisLimiter>[0] = {}) =>
  createHemisLimiter({ key: `http-${++n}`, maxRps: 50, maxConcurrency: 4, minPauseMs: 200, ...o });
const noSleep = async () => undefined;

beforeAll(async () => {
  vi.stubEnv("HEMIS_ALLOW_HTTP", "1");
  mock = await startHemisMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
  vi.unstubAllEnvs();
});
afterEach(() => mock.reset());

const api = (p: string) => `${mock.url}/rest${p}`;
const auth = { Authorization: `Bearer ${MOCK.apiToken}` };

describe("hemisFetch ↔ mock", () => {
  it("rejects plain http unless HEMIS_ALLOW_HTTP=1", async () => {
    vi.stubEnv("HEMIS_ALLOW_HTTP", "0");
    await expect(hemisFetch({ bucket: "backend", url: api("/v1/data/version-info") }, { limiter: lim() })).rejects.toMatchObject({ code: "CONFIG" });
    vi.stubEnv("HEMIS_ALLOW_HTTP", "1");
  });

  it("GET backend list with pagination; request logged without secrets", async () => {
    const r = await hemisFetch<{ success: boolean; data: { items: unknown[]; pagination: { pageCount: number } } }>(
      { bucket: "backend", url: api("/v1/data/student-list?limit=200&page=1"), headers: auth, retry: "idempotent" },
      { limiter: lim() },
    );
    expect(r.data.success).toBe(true);
    expect(r.data.data.items.length).toBe(60);
    const [log] = await db.select().from(hemisRequestLog).orderBy(desc(hemisRequestLog.id)).limit(1);
    expect(log).toMatchObject({ method: "GET", status: 200, rateLimited: false, bucket: "backend" });
    expect(JSON.stringify(log)).not.toContain(MOCK.apiToken);
  });

  it("429 (POST) → RATE_LIMITED, breaker paused, NOT retried", async () => {
    mock.setScenario("rate_limit", { retryAfter: 1 });
    const l = lim({ minPauseMs: 60_000 });
    await expect(
      hemisFetch({ bucket: "tutor_api", method: "POST", url: api("/ver1/tutor/auth/login"), body: { login: "tutor01", password: MOCK.tutorPassword } }, { limiter: l }),
    ).rejects.toMatchObject({ code: "RATE_LIMITED" });
    expect(mock.state.stats.total).toBe(1);
    const s = await l.status();
    expect(s.paused).toBe(true);
    expect(s.pausedUntil!.getTime() - Date.now()).toBeGreaterThan(55_000);
    // keyingi interaktiv chaqiruv HEMIS'ga umuman yuborilmaydi
    await expect(hemisFetch({ bucket: "backend", url: api("/v1/data/version-info"), headers: auth, maxWaitMs: 100 }, { limiter: l })).rejects.toMatchObject({
      code: "CIRCUIT_OPEN",
    });
    expect(mock.state.stats.total).toBe(1);
  });

  it("429 (GET idempotent) → pause, then backoff retry succeeds", async () => {
    mock.setScenario("rate_limit_once", { count: 2, retryAfter: 0 });
    const r = await hemisFetch(
      { bucket: "backend", url: api("/v1/data/version-info"), headers: auth, retry: "idempotent" },
      { limiter: lim({ minPauseMs: 100 }), sleep: noSleep },
    );
    expect(r.status).toBe(200);
    expect(mock.state.stats.total).toBe(3);
  });

  it("mock enforces HEMIS 10 rps/IP; limiter at default-like rate never hits it", async () => {
    const l = lim({ maxRps: 8, maxConcurrency: 8 });
    await Promise.all(
      Array.from({ length: 16 }, () => hemisFetch({ bucket: "backend", url: api("/v1/data/version-info"), headers: auth }, { limiter: l })),
    );
    expect(mock.state.stats.status429).toBe(0);
    expect(mock.state.stats.maxRps).toBeLessThanOrEqual(8);
  });

  it("CAPTCHA_REQUIRED after 10 failed logins (HEMIS rule); wrong password not retried", async () => {
    const l = lim();
    for (let i = 0; i < 10; i++) {
      await expect(
        hemisFetch({ bucket: "tutor_api", method: "POST", url: api("/ver1/tutor/auth/login"), body: { login: "tutor01", password: "wrong" } }, { limiter: l }),
      ).rejects.toMatchObject({ code: "UNAUTHORIZED", status: 401 });
    }
    expect(mock.state.stats.total).toBe(10);
    await expect(
      hemisFetch({ bucket: "tutor_api", method: "POST", url: api("/ver1/tutor/auth/login"), body: { login: "tutor01", password: MOCK.tutorPassword } }, { limiter: l }),
    ).rejects.toMatchObject({ code: "CAPTCHA_REQUIRED" });
    // CAPTCHA — butun HEMIS pauzasi emas
    expect((await l.status()).paused).toBe(false);
  });

  it("captcha scenario", async () => {
    mock.setScenario("captcha");
    await expect(
      hemisFetch({ bucket: "tutor_api", method: "POST", url: api("/ver1/tutor/auth/login"), body: { login: "tutor02", password: MOCK.tutorPassword } }, { limiter: lim() }),
    ).rejects.toMatchObject({ code: "CAPTCHA_REQUIRED" });
  });

  it("5xx: GET retried with backoff; POST not", async () => {
    mock.setScenario("server_error", { count: 1 });
    const r = await hemisFetch({ bucket: "backend", url: api("/v1/data/version-info"), headers: auth, retry: "idempotent" }, { limiter: lim(), sleep: noSleep });
    expect(r.status).toBe(200);
    mock.setScenario("server_error", { count: 1 });
    await expect(
      hemisFetch({ bucket: "tutor_api", method: "POST", url: api("/ver1/tutor/auth/login"), body: { login: "tutor01", password: MOCK.tutorPassword } }, { limiter: lim() }),
    ).rejects.toMatchObject({ code: "SERVER_ERROR" });
  });

  it("401 not retried", async () => {
    await expect(
      hemisFetch({ bucket: "backend", url: api("/v1/data/version-info"), retry: "idempotent" }, { limiter: lim(), sleep: noSleep }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(mock.state.stats.total).toBe(1);
  });

  it("tutor login → profile (happy path)", async () => {
    const l = lim();
    const login = await hemisFetch<{ ok: boolean; data: { token: string } }>(
      { bucket: "tutor_api", method: "POST", url: api("/ver1/tutor/auth/login"), body: { login: "tutor01", password: MOCK.tutorPassword } },
      { limiter: l },
    );
    expect(login.data.ok).toBe(true);
    const prof = await hemisFetch<{ result: { tutor: { id: number }; groups: unknown[] } }>(
      { bucket: "tutor_api", url: api("/ver1/tutor/profile/index"), headers: { Authorization: `Bearer ${login.data.data.token}` } },
      { limiter: l },
    );
    expect(prof.data.result.tutor.id).toBe(301);
    expect(prof.data.result.groups).toHaveLength(2);
  });
});

describe("mock OAuth flow", () => {
  it("authorize → code → access-token (PKCE) → api/user; localhost redirect rejected", async () => {
    const { createHash, randomBytes } = await import("node:crypto");
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const redirectUri = "http://127.0.0.1:3200/api/auth/hemis/employee/callback";
    const authz = new URL(`${mock.url}/employee/oauth/authorize`);
    authz.search = new URLSearchParams({
      response_type: "code",
      client_id: MOCK.clients.employee.id,
      redirect_uri: redirectUri,
      state: "st1",
      code_challenge: challenge,
      code_challenge_method: "S256",
    }).toString();
    const r1 = await fetch(authz, { redirect: "manual" });
    expect(r1.status).toBe(302);
    const back = new URL(r1.headers.get("location")!);
    expect(back.origin + back.pathname).toBe(redirectUri);
    expect(back.searchParams.get("state")).toBe("st1");

    const tokenRes = await hemisFetch<{ access_token: string }>(
      {
        bucket: "oauth",
        method: "POST",
        url: `${mock.url}/employee/oauth/access-token`,
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          client_id: MOCK.clients.employee.id,
          client_secret: MOCK.clients.employee.secret,
          code: back.searchParams.get("code")!,
          redirect_uri: redirectUri,
          code_verifier: verifier,
        }).toString(),
      },
      { limiter: lim() },
    );
    const user = await hemisFetch<{ type: string; login: string; university_id: number }>(
      { bucket: "oauth", url: `${mock.url}/employee/oauth/api/user`, headers: { Authorization: `Bearer ${tokenRes.data.access_token}` } },
      { limiter: lim() },
    );
    expect(user.data).toMatchObject({ type: "employee", login: "tutor01", university_id: MOCK.universityId });

    const bad = new URL(authz);
    bad.searchParams.set("redirect_uri", "http://localhost:3200/api/auth/hemis/employee/callback");
    expect((await fetch(bad, { redirect: "manual" })).status).toBe(400);
  });
});
