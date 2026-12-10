/**
 * D-60d (Direktor): `BOOTSTRAP_FIRST_SUPERADMIN` + OAuth userinfo sxemasining yumshatilishi.
 * Xotiradagi PGlite (B1 migratsiyalari) + HEMIS mock (:0). Barcha kalitlar — soxta (faqat test).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("./_authdb")).createAuthTestDb());

import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import { auditLog, sessions, userIdentities, userRoles, users } from "@/db/schema/auth";
import { configureAuthHemisDeps, oauthCallback, oauthStart } from "@/server/auth/flows";
import { bootstrapFirstSuperadmin } from "@/server/auth/identity";
import { oauthUserSchema } from "@/server/hemis/schemas";
import { createHemisLimiter } from "@/server/hemis/limiter";
import { MOCK, startHemisMock, type HemisMock } from "../../mocks/hemis/server";

const APP = "http://127.0.0.1:3200";
let mock: HemisMock;

beforeAll(async () => {
  mock = await startHemisMock({ port: 0 });
  vi.stubEnv("APP_ORIGIN", APP);
  vi.stubEnv("COOKIE_SECURE", "0");
  vi.stubEnv("HEMIS_ALLOW_HTTP", "1");
  vi.stubEnv("HEMIS_EMPLOYEE_PORTAL_URL", `${mock.url}/employee`);
  vi.stubEnv("HEMIS_STUDENT_PORTAL_URL", `${mock.url}/student`);
  vi.stubEnv("HEMIS_API_BASE_URL", `${mock.url}/rest`);
  vi.stubEnv("HEMIS_OAUTH_EMPLOYEE_CLIENT_ID", MOCK.clients.employee.id);
  vi.stubEnv("HEMIS_OAUTH_EMPLOYEE_CLIENT_SECRET", MOCK.clients.employee.secret);
  vi.stubEnv("HEMIS_OAUTH_STUDENT_CLIENT_ID", MOCK.clients.student.id);
  vi.stubEnv("HEMIS_OAUTH_STUDENT_CLIENT_SECRET", MOCK.clients.student.secret);
  // mock "begona" xodimi (login topilmasa id 9999) university_id=1 qaytaradi
  vi.stubEnv("HEMIS_UNIVERSITY_ID", "1");
  vi.stubEnv("SECRET_BOX_KEY", "test-only-secret-box-key-0123456789abcdef");
  configureAuthHemisDeps({ limiter: createHemisLimiter({ key: "bootstrap-test", maxRps: 50, maxConcurrency: 4, minPauseMs: 200 }) });
});
afterAll(async () => {
  configureAuthHemisDeps(null);
  await mock.close();
  vi.unstubAllEnvs();
});
beforeEach(async () => {
  mock.reset();
  vi.stubEnv("BOOTSTRAP_FIRST_SUPERADMIN", "");
  await db.delete(sessions);
  await db.delete(auditLog);
  await db.delete(userRoles);
  await db.delete(userIdentities);
  await db.delete(users);
});

const activeSuperadmins = () =>
  db.select({ userId: userRoles.userId, scopeKind: userRoles.scopeKind, source: userRoles.source, basisDoc: userRoles.basisDoc, facultyId: userRoles.facultyId })
    .from(userRoles)
    .where(and(eq(userRoles.role, "superadmin"), isNull(userRoles.validTo)));

describe("D-60d: OAuth userinfo schema relaxation", () => {
  it("type/name/login are optional", () => {
    const u = oauthUserSchema.parse({ id: 77 });
    expect(u.id).toBe(77);
    expect(u.type).toBeUndefined();
    expect(u.name).toBeUndefined();
    expect(u.login).toBeUndefined();
  });

  it("type is trimmed and lower-cased; numeric login → string; numeric-string id → number", () => {
    const u = oauthUserSchema.parse({ id: "42", type: " Employee ", login: 3051, name: "X" });
    expect(u).toMatchObject({ id: 42, type: "employee", login: "3051" });
    expect(oauthUserSchema.parse({ id: 1, type: "STUDENT" }).type).toBe("student");
  });

  it("still rejects unknown type and non-numeric id; strips passport fields", () => {
    expect(oauthUserSchema.safeParse({ id: 1, type: "admin" }).success).toBe(false);
    expect(oauthUserSchema.safeParse({ id: "abc" }).success).toBe(false);
    const u = oauthUserSchema.parse({ id: 5, passport_pin: "12345678901234", passport_number: "AA1234567" }) as Record<string, unknown>;
    expect(u.passport_pin).toBeUndefined();
    expect(u.passport_number).toBeUndefined();
  });
});

describe("D-60d: bootstrapFirstSuperadmin", () => {
  it("flag off → null, nothing created", async () => {
    expect(await bootstrapFirstSuperadmin(oauthUserSchema.parse({ id: 9001, login: "boss" }))).toBeNull();
    expect(await db.select().from(users)).toHaveLength(0);
  });

  it("flag on + no superadmin → first OAuth employee becomes active global superadmin (source=seed)", async () => {
    vi.stubEnv("BOOTSTRAP_FIRST_SUPERADMIN", "true");
    const r = await bootstrapFirstSuperadmin(oauthUserSchema.parse({ id: 9001, login: "Boss", name: "Bosh Admin", email: "b@x.test" }));
    expect(r).toMatchObject({ kind: "ok", status: "active", created: true });
    const [u] = await db.select().from(users);
    expect(u).toMatchObject({ login: "boss", name: "Bosh Admin", status: "active", employeeId: null });
    expect(await activeSuperadmins()).toEqual([{ userId: u.id, scopeKind: "global", source: "seed", basisDoc: "bootstrap", facultyId: null }]);
    const ids = await db.select().from(userIdentities);
    expect(ids).toHaveLength(1);
    expect(ids[0]).toMatchObject({ userId: u.id, provider: "oauth_employee", externalId: "9001" });
  });

  it("does not run once an active superadmin exists; same identity never bootstraps twice", async () => {
    vi.stubEnv("BOOTSTRAP_FIRST_SUPERADMIN", "true");
    expect(await bootstrapFirstSuperadmin(oauthUserSchema.parse({ id: 9001, login: "boss" }))).not.toBeNull();
    expect(await bootstrapFirstSuperadmin(oauthUserSchema.parse({ id: 9002, login: "second" }))).toBeNull();
    expect(await bootstrapFirstSuperadmin(oauthUserSchema.parse({ id: 9001, login: "boss" }))).toBeNull();
    expect(await activeSuperadmins()).toHaveLength(1);
    expect(await db.select().from(users)).toHaveLength(1);
  });

  it("closed superadmin grant (valid_to set) does not block bootstrap", async () => {
    vi.stubEnv("BOOTSTRAP_FIRST_SUPERADMIN", "true");
    const [old] = await db.insert(users).values({ login: "old", name: "Old", status: "active" }).returning({ id: users.id });
    await db.insert(userRoles).values({ userId: old.id, role: "superadmin", scopeKind: "global", source: "seed", validTo: new Date(Date.now() - 1000) });
    expect(await bootstrapFirstSuperadmin(oauthUserSchema.parse({ id: 9003, login: "new" }))).toMatchObject({ kind: "ok" });
    expect(await activeSuperadmins()).toHaveLength(1);
  });

  it("missing login/name → login `hemis-<id>`, name = id; taken login gets a suffix", async () => {
    vi.stubEnv("BOOTSTRAP_FIRST_SUPERADMIN", "true");
    await bootstrapFirstSuperadmin(oauthUserSchema.parse({ id: 9004 }));
    const [u] = await db.select().from(users);
    expect(u).toMatchObject({ login: "hemis-9004", name: "9004" });

    await db.delete(userRoles);
    await db.insert(users).values({ login: "dup", name: "Dup" });
    await bootstrapFirstSuperadmin(oauthUserSchema.parse({ id: 9005, login: "dup" }));
    const logins = (await db.select({ l: users.login }).from(users)).map((x) => x.l).sort();
    expect(logins).toContain("dup#oauth_employee-9005");
  });

  it("concurrent first logins create exactly one superadmin", async () => {
    vi.stubEnv("BOOTSTRAP_FIRST_SUPERADMIN", "true");
    const rs = await Promise.allSettled([9101, 9102, 9103].map((id) => bootstrapFirstSuperadmin(oauthUserSchema.parse({ id, login: `u${id}` }))));
    expect(rs.filter((r) => r.status === "fulfilled" && r.value?.kind === "ok")).toHaveLength(1);
    expect(await activeSuperadmins()).toHaveLength(1);
  });
});

describe("D-60d: OAuth callback end-to-end (HEMIS mock)", () => {
  const req = (url: string, cookie?: string) => {
    const h = new Headers({ "x-forwarded-for": "10.9.0.1", origin: APP });
    if (cookie) h.set("cookie", cookie);
    return new Request(url.startsWith("http") ? url : `${APP}${url}`, { headers: h });
  };
  async function login(mockUser: string) {
    const start = await oauthStart(req("/api/auth/hemis/employee/start"), "employee");
    const raw = start.headers.getSetCookie().find((c) => c.startsWith("te_oauth="))!;
    const oauthCookie = raw.split(";")[0];
    const authorize = new URL(start.headers.get("location")!);
    authorize.searchParams.set("mock_user", mockUser);
    const r = await fetch(authorize, { redirect: "manual" });
    return oauthCallback(req(r.headers.get("location")!, oauthCookie), "employee");
  }

  it("flag off: unknown employee → not_participant", async () => {
    const res = await login("stranger");
    expect(new URL(res.headers.get("location")!).searchParams.get("error")).toBe("not_participant");
    expect(await activeSuperadmins()).toHaveLength(0);
  });

  it("flag on: unknown employee becomes superadmin, session + audit auth.bootstrap_superadmin; next one is rejected", async () => {
    vi.stubEnv("BOOTSTRAP_FIRST_SUPERADMIN", "true");
    const res = await login("stranger");
    const loc = new URL(res.headers.get("location")!);
    expect(loc.origin).toBe(APP);
    expect(loc.searchParams.get("error")).toBeNull();
    expect(res.headers.getSetCookie().some((c) => c.startsWith("te_session="))).toBe(true);
    expect(await activeSuperadmins()).toHaveLength(1);
    const audits = (await db.select({ a: auditLog.action }).from(auditLog)).map((x) => x.a);
    expect(audits).toContain("auth.bootstrap_superadmin");

    await db.delete(userIdentities); // boshqa HEMIS user (id 9999 qayta) — identity'siz, lekin superadmin bor
    const again = await login("stranger");
    expect(new URL(again.headers.get("location")!).searchParams.get("error")).toBe("not_participant");
    expect(await activeSuperadmins()).toHaveLength(1);
  });
});
