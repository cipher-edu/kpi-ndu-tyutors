/**
 * HEMIS client (Sprint 1): envelope normalizatsiyasi, config (ikki kalit ajratilgan, DB > env), data.ts (limit clamp,
 * sahifalash, passport_* olib tashlash), tutor token muddati. Kalitlar soxta.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("../auth/_authdb")).createAuthTestDb());

import { db } from "@/db/client";
import { integrationSecrets } from "@/db/schema/auth";
import { getDataConfig, getOAuthConfig, oauthRedirectUri } from "@/server/hemis/config";
import { clampLimit, fetchDataPage, iterateDataPages, stripPassport } from "@/server/hemis/data";
import { unwrapBackendList, unwrapData, unwrapTutor } from "@/server/hemis/envelope";
import { createHemisLimiter } from "@/server/hemis/limiter";
import { tutorTokenExpiry } from "@/server/hemis/tutor";
import { seal } from "@/server/security/secret-box";
import { MOCK, startHemisMock, type HemisMock } from "../../mocks/hemis/server";

let mock: HemisMock;
const lim = () => createHemisLimiter({ key: `client-${Math.random()}`, maxRps: 8, maxConcurrency: 1, minPauseMs: 200 });

beforeAll(async () => {
  mock = await startHemisMock({ port: 0 });
  vi.stubEnv("HEMIS_ALLOW_HTTP", "1");
  vi.stubEnv("APP_ORIGIN", "http://127.0.0.1:3200/");
  vi.stubEnv("HEMIS_API_BASE_URL", `${mock.url}/rest/`);
  vi.stubEnv("HEMIS_API_TOKEN", MOCK.apiToken);
  vi.stubEnv("HEMIS_EMPLOYEE_PORTAL_URL", `${mock.url}/employee`);
  vi.stubEnv("HEMIS_OAUTH_EMPLOYEE_CLIENT_ID", "env-client");
  vi.stubEnv("HEMIS_OAUTH_EMPLOYEE_CLIENT_SECRET", "env-secret-fake");
  vi.stubEnv("SECRET_BOX_KEY", "test-only-secret-box-key-0123456789abcdef");
});
afterAll(async () => {
  await mock.close();
  vi.unstubAllEnvs();
});

describe("envelope", () => {
  it("unwrapData: {data:{…}} and plain", () => {
    expect(unwrapData({ data: { access_token: "abc" } }, "access_token")).toEqual({ access_token: "abc" });
    expect(unwrapData({ access_token: "abc", data: { x: 1 } }, "access_token")).toEqual({ access_token: "abc", data: { x: 1 } });
    expect(unwrapData({ id: 1 }, "id")).toEqual({ id: 1 });
  });
  it("unwrapTutor: data|result, ok:false, CAPTCHA", () => {
    expect(unwrapTutor({ ok: true, data: { token: "t" } })).toEqual({ token: "t" });
    expect(unwrapTutor({ ok: true, result: { a: 1 } })).toEqual({ a: 1 });
    expect(() => unwrapTutor({ ok: false, status_code: 429, description: "CAPTCHA_REQUIRED" })).toThrow(expect.objectContaining({ code: "CAPTCHA_REQUIRED" }));
    expect(() => unwrapTutor({ ok: false, status_code: 401, description: "x" })).toThrow(expect.objectContaining({ code: "UNAUTHORIZED" }));
    expect(() => unwrapTutor("nope")).toThrow(expect.objectContaining({ code: "BAD_RESPONSE" }));
  });
  it("unwrapBackendList: success:false and missing items are errors", () => {
    expect(() => unwrapBackendList({ success: false, error: "x", data: null })).toThrow(expect.objectContaining({ code: "CLIENT_ERROR" }));
    expect(() => unwrapBackendList({ success: true, data: {} })).toThrow(expect.objectContaining({ code: "BAD_RESPONSE" }));
    expect(unwrapBackendList({ success: true, data: { items: [{ id: 1 }] } }).pagination).toMatchObject({ pageCount: 1, page: 1 });
  });
});

describe("config — two keys strictly separated (D-03)", () => {
  it("redirect_uri from APP_ORIGIN only, no trailing slash", () => {
    expect(oauthRedirectUri("employee")).toBe("http://127.0.0.1:3200/api/auth/hemis/employee/callback");
  });
  it("OAuth config never contains API token; data config never contains OAuth secret", async () => {
    const o = await getOAuthConfig("employee");
    const d = await getDataConfig();
    expect(JSON.stringify(o)).not.toContain(MOCK.apiToken);
    expect(JSON.stringify(d)).not.toContain("env-secret-fake");
    expect(d.baseUrl).toBe(`${mock.url}/rest`);
  });
  it("DB integration_secrets > env", async () => {
    await db.insert(integrationSecrets).values({
      key: "hemis.oauth.employee.secret",
      sealed: seal("db-secret-fake", "integration:hemis.oauth.employee.secret"),
      meta: { client_id: "db-client" },
    });
    const o = await getOAuthConfig("employee");
    expect(o).toMatchObject({ clientId: "db-client", clientSecret: "db-secret-fake" });
  });
  it("student portal not configured → CONFIG", async () => {
    await expect(getOAuthConfig("student")).rejects.toMatchObject({ code: "CONFIG" });
  });
});

describe("data.ts (Backend API)", () => {
  it("limit clamp ≤ 200", () => {
    expect(clampLimit(1000)).toBe(200);
    expect(clampLimit(0)).toBe(200);
    expect(clampLimit(-5)).toBe(1);
    expect(clampLimit(50)).toBe(50);
  });
  it("fetchDataPage sends limit ≤ 200 and Bearer API token", async () => {
    const p = await fetchDataPage("student-list", { limit: 5000, page: 1 }, { limiter: lim() });
    expect(p.items).toHaveLength(60);
    expect(p.pagination.pageSize).toBe(200);
  });
  it("iterateDataPages walks all pages via limiter", async () => {
    const pages = [];
    for await (const p of iterateDataPages("student-list", { limit: 25 }, { limiter: lim() })) pages.push(p);
    expect(pages.map((p) => p.items.length)).toEqual([25, 25, 10]);
  });
  it("stripPassport removes passport_* recursively", () => {
    expect(stripPassport({ id: 1, passport_pin: "x", passport_number: "y", nested: [{ passport_pin: "z", a: 1 }] })).toEqual({ id: 1, nested: [{ a: 1 }] });
  });
});

describe("tutor token expiry", () => {
  it("reads JWT exp, falls back to 2 days", () => {
    const now = Date.UTC(2026, 11, 10);
    const exp = Math.floor(now / 1000) + 3600;
    const jwt = `x.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.y`;
    expect(tutorTokenExpiry(jwt, now).getTime()).toBe(exp * 1000);
    expect(tutorTokenExpiry("opaque", now).getTime()).toBe(now + 2 * 24 * 3600_000);
  });
});
