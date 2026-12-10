/**
 * B2 Sprint 1 — /api/auth/* oqimlari HEMIS mock (:0) bilan: OAuth (state+PKCE, state xatolari, {data:{}} o'rami,
 * foreign, identity linking), tyutor login (lockout, CAPTCHA, xato login qayta yuborilmaydi), logout, me, favqulodda login.
 * Barcha kalitlar — soxta (faqat test).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("./_authdb")).createAuthTestDb());

import { and, eq, isNull, like } from "drizzle-orm";
import { db } from "@/db/client";
import { auditLog, hemisTutorTokens, rateLimitHits, securityIncidents, userIdentities, userRoles, users } from "@/db/schema/auth";
import { employees, tutors } from "@/db/schema/people";
import { featureFlags } from "@/db/schema/settings";
import {
  configureAuthHemisDeps,
  emergencyLogin,
  logout,
  me,
  oauthCallback,
  oauthStart,
  tutorPasswordLogin,
} from "@/server/auth/flows";
import { hashPassword } from "@/server/auth/password";
import { sealOAuthState } from "@/server/auth/oauth-state";
import { createHemisLimiter } from "@/server/hemis/limiter";
import { clearSettingsCache } from "@/server/settings";
import { MOCK, startHemisMock, type HemisMock } from "../../mocks/hemis/server";

const APP = "http://127.0.0.1:3200";
let mock: HemisMock;
let ipN = 0;
const freshIp = () => `10.1.${Math.floor(++ipN / 250)}.${ipN % 250}`;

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
  vi.stubEnv("HEMIS_UNIVERSITY_ID", String(MOCK.universityId));
  vi.stubEnv("SECRET_BOX_KEY", "test-only-secret-box-key-0123456789abcdef");
  vi.stubEnv("SURVEY_HMAC_KEY", "test-only-survey-hmac-key-0123456789abcdef");
  configureAuthHemisDeps({ limiter: createHemisLimiter({ key: "flows-test", maxRps: 50, maxConcurrency: 4, minPauseMs: 200 }) });

  // Sintetik xodimlar (B1 sync o'rniga): tutor01..03 (guruhli), tutor04 (guruhsiz), admin01 (tyutor emas)
  for (const n of [1, 2, 3, 4]) {
    const [e] = await db.insert(employees).values({ hemisId: 2000 + n, fullName: `Tyutor Sintetik ${n}` }).returning({ id: employees.id });
    await db.insert(tutors).values({ employeeId: e.id, hemisTutorId: 300 + n });
  }
  await db.insert(employees).values({ hemisId: 2100, fullName: "Admin Sintetik" });
});
afterAll(async () => {
  configureAuthHemisDeps(null);
  await mock.close();
  vi.unstubAllEnvs();
});
beforeEach(() => mock.reset());

const req = (url: string, init: RequestInit & { cookie?: string; ip?: string } = {}) => {
  const h = new Headers(init.headers);
  h.set("x-forwarded-for", init.ip ?? freshIp());
  h.set("origin", APP);
  if (init.cookie) h.set("cookie", init.cookie);
  return new Request(url.startsWith("http") ? url : `${APP}${url}`, { ...init, headers: h });
};
const setCookie = (res: Response, name: string): string | null => {
  for (const c of res.headers.getSetCookie()) {
    const [kv] = c.split(";");
    const i = kv.indexOf("=");
    if (kv.slice(0, i) === name) return decodeURIComponent(kv.slice(i + 1));
  }
  return null;
};
const location = (res: Response) => new URL(res.headers.get("location")!);

/** start → mock /oauth/authorize (302) → callback URL + te_oauth cookie. */
async function startFlow(portal: "employee" | "student", o: { user?: string; deny?: boolean; next?: string; ip?: string } = {}) {
  const ip = o.ip ?? freshIp();
  const start = await oauthStart(req(`/api/auth/hemis/${portal}/start${o.next ? `?next=${encodeURIComponent(o.next)}` : ""}`, { ip }), portal);
  expect(start.status).toBe(302);
  const cookie = setCookie(start, "te_oauth")!;
  const authorize = location(start);
  if (o.user) authorize.searchParams.set("mock_user", o.user);
  if (o.deny) authorize.searchParams.set("mock_deny", "1");
  const r = await fetch(authorize, { redirect: "manual" });
  expect(r.status).toBe(302);
  return { callbackUrl: r.headers.get("location")!, cookie, authorize, ip };
}

async function runCallback(portal: "employee" | "student", f: { callbackUrl: string; cookie: string; ip: string }) {
  return oauthCallback(req(f.callbackUrl, { cookie: `te_oauth=${encodeURIComponent(f.cookie)}`, ip: f.ip }), portal);
}

describe("OAuth start", () => {
  it("redirect_uri = APP_ORIGIN + /api/auth/hemis/employee/callback (no trailing slash), PKCE S256, state cookie", async () => {
    const res = await oauthStart(req("/api/auth/hemis/employee/start?next=/tutors"), "employee");
    const u = location(res);
    expect(u.pathname).toBe("/employee/oauth/authorize");
    expect(u.searchParams.get("redirect_uri")).toBe("http://127.0.0.1:3200/api/auth/hemis/employee/callback");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(u.searchParams.get("state")!.length).toBeGreaterThanOrEqual(43);
    expect(u.toString()).not.toContain(MOCK.clients.employee.secret);
    const raw = res.headers.getSetCookie().find((c) => c.startsWith("te_oauth="))!;
    expect(raw).toMatch(/HttpOnly/i);
    expect(raw).toMatch(/Path=\/api\/auth\/hemis/);
    expect(raw).toMatch(/Max-Age=600/);
    expect(raw).toMatch(/SameSite=lax/i);
    // cookie ichida state/verifier ochiq emas
    expect(raw).not.toContain(u.searchParams.get("state")!);
  });

  it("unknown portal → 404; student portal without surveys.student_oauth flag → 404", async () => {
    expect((await oauthStart(req("/api/auth/hemis/admin/start"), "admin")).status).toBe(404);
    clearSettingsCache();
    expect((await oauthStart(req("/api/auth/hemis/student/start"), "student")).status).toBe(404);
  });

  it("external next is dropped (open redirect)", async () => {
    const f = await startFlow("employee", { user: "admin01", next: "https://evil.example/x" });
    const res = await runCallback("employee", f);
    expect(location(res).origin).toBe(APP);
  });
});

describe("OAuth callback — state errors", () => {
  it("missing cookie → /login?error=state, HEMIS not called for token", async () => {
    const f = await startFlow("employee");
    const before = mock.state.stats.byPath["/employee/oauth/access-token"] ?? 0;
    const res = await oauthCallback(req(f.callbackUrl), "employee");
    expect(location(res).pathname).toBe("/login");
    expect(location(res).searchParams.get("error")).toBe("state");
    expect(mock.state.stats.byPath["/employee/oauth/access-token"] ?? 0).toBe(before);
  });

  it("state mismatch → state; cookie always cleared", async () => {
    const f = await startFlow("employee");
    const bad = f.callbackUrl.replace(/state=[^&]+/, "state=" + "x".repeat(43));
    const res = await runCallback("employee", { ...f, callbackUrl: bad });
    expect(location(res).searchParams.get("error")).toBe("state");
    expect(res.headers.getSetCookie().some((c) => c.startsWith("te_oauth=;") && /Max-Age=0/.test(c))).toBe(true);
  });

  it("portal mismatch (employee cookie on student callback) → state", async () => {
    const f = await startFlow("employee");
    const res = await runCallback("student", { ...f, callbackUrl: f.callbackUrl.replace("/employee/", "/student/") });
    expect(location(res).searchParams.get("error")).toBe("state");
  });

  it("tampered / expired cookie → state", async () => {
    const f = await startFlow("employee");
    const tampered = await runCallback("employee", { ...f, cookie: f.cookie.slice(0, -4) + "AAAA" });
    expect(location(tampered).searchParams.get("error")).toBe("state");
    const state = new URL(f.callbackUrl).searchParams.get("state")!;
    const old = sealOAuthState({ state, verifier: "v".repeat(64), portal: "employee", next: "/dashboard", iat: Date.now() - 11 * 60_000 });
    const expired = await runCallback("employee", { ...f, cookie: old });
    expect(location(expired).searchParams.get("error")).toBe("state");
  });

  it("replayed callback (code reused) → state (cookie is single-use)", async () => {
    const f = await startFlow("employee", { user: "admin01" });
    const first = await runCallback("employee", f);
    expect(location(first).pathname).not.toBe("/login");
    const replay = await oauthCallback(req(f.callbackUrl, { ip: f.ip }), "employee");
    expect(location(replay).searchParams.get("error")).toBe("state");
  });

  it("user denied → denied", async () => {
    const f = await startFlow("employee", { deny: true });
    expect(location(await runCallback("employee", f)).searchParams.get("error")).toBe("denied");
  });

  it("wrong verifier (PKCE) → oauth", async () => {
    const f = await startFlow("employee", { user: "admin01" });
    const state = new URL(f.callbackUrl).searchParams.get("state")!;
    const forged = sealOAuthState({ state, verifier: "w".repeat(64), portal: "employee", next: "/dashboard", iat: Date.now() });
    expect(location(await runCallback("employee", { ...f, cookie: forged })).searchParams.get("error")).toBe("oauth");
  });

  it("foreign university → foreign", async () => {
    const f = await startFlow("employee", { user: "stranger" });
    expect(location(await runCallback("employee", f)).searchParams.get("error")).toBe("foreign");
  });
});

describe("OAuth callback — identity linking (items[0] taqiq)", () => {
  it("new employee → pending user WITHOUT roles, identity linked, /pending; {data:{}} wrapped responses", async () => {
    mock.setScenario("wrap");
    const f = await startFlow("employee", { user: "admin01" });
    const res = await runCallback("employee", f);
    expect(location(res).pathname).toBe("/pending");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    const sess = setCookie(res, "te_session");
    expect(sess).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(res.headers.get("location")).not.toContain(sess!);
    const [idn] = await db.select().from(userIdentities).where(and(eq(userIdentities.provider, "oauth_employee"), eq(userIdentities.externalId, "2100")));
    const [u] = await db.select().from(users).where(eq(users.id, idn.userId));
    expect(u.status).toBe("pending");
    expect(await db.select().from(userRoles).where(eq(userRoles.userId, u.id))).toHaveLength(0);
  });

  it("second login reuses identity (no duplicate user); admin activates → /dashboard", async () => {
    const [idn] = await db.select().from(userIdentities).where(eq(userIdentities.externalId, "2100"));
    await db.update(users).set({ status: "active" }).where(eq(users.id, idn.userId));
    await db.insert(userRoles).values({ userId: idn.userId, role: "admin", scopeKind: "global" });
    const f = await startFlow("employee", { user: "admin01" });
    const res = await runCallback("employee", f);
    expect(location(res).pathname).toBe("/dashboard");
    expect(await db.select().from(users).where(eq(users.name, "Admin Sintetik"))).toHaveLength(1);
  });

  it("blocked user → blocked, no session", async () => {
    const [idn] = await db.select().from(userIdentities).where(eq(userIdentities.externalId, "2100"));
    await db.update(users).set({ status: "blocked" }).where(eq(users.id, idn.userId));
    const f = await startFlow("employee", { user: "admin01" });
    const res = await runCallback("employee", f);
    expect(location(res).searchParams.get("error")).toBe("blocked");
    expect(setCookie(res, "te_session")).toBeNull();
    await db.update(users).set({ status: "active" }).where(eq(users.id, idn.userId));
  });

  it("no employees match → not_participant (never falls back to some other employee)", async () => {
    // mock employee-list'da bor (university to'g'ri), lekin bizning employees keshida yo'q
    await db.delete(employees).where(eq(employees.hemisId, 9_999_999));
    const usersBefore = (await db.select({ id: users.id }).from(users)).length;
    const f = await startFlow("employee", { user: "tutor01" });
    await db.update(employees).set({ hemisId: 92001 }).where(eq(employees.hemisId, 2001));
    const res = await runCallback("employee", f);
    await db.update(employees).set({ hemisId: 2001 }).where(eq(employees.hemisId, 92001));
    expect(location(res).searchParams.get("error")).toBe("not_participant");
    expect((await db.select({ id: users.id }).from(users)).length).toBe(usersBefore);
  });

  it("admin pre-created user (users.employee_id) gets identity linked with admin's status", async () => {
    const [e] = await db.select().from(employees).where(eq(employees.hemisId, 2003));
    const [pre] = await db.insert(users).values({ employeeId: e.id, login: "pre-created-3", name: "X", status: "active" }).returning();
    const f = await startFlow("employee", { user: "tutor03" });
    const res = await runCallback("employee", f);
    expect(location(res).pathname).toBe("/dashboard");
    const [idn] = await db.select().from(userIdentities).where(and(eq(userIdentities.provider, "oauth_employee"), eq(userIdentities.externalId, "2003")));
    expect(idn.userId).toBe(pre.id);
  });

  it("student portal: no session, signed te_survey cookie, flag required", async () => {
    await db.insert(featureFlags).values({ key: "surveys.student_oauth", enabled: true }).onConflictDoUpdate({ target: featureFlags.key, set: { enabled: true } });
    clearSettingsCache();
    const f = await startFlow("student", { next: "/s/abc" });
    const res = await runCallback("student", f);
    expect(location(res).pathname).toBe("/s/abc");
    expect(setCookie(res, "te_session")).toBeNull();
    const sv = setCookie(res, "te_survey")!;
    expect(sv).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(Buffer.from(sv.split(".")[0], "base64url").toString()).not.toContain("10000");
    await db.update(featureFlags).set({ enabled: false }).where(eq(featureFlags.key, "surveys.student_oauth"));
    clearSettingsCache();
  });
});

const tutorReq = (body: unknown, ip: string, cookie?: string) =>
  req("/api/auth/tutor/login", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" }, ip, cookie });

async function expectAuthError(p: Promise<unknown>, code: string) {
  await expect(p).rejects.toMatchObject({ code });
}

describe("tutor login/parol", () => {
  it("success: active user, auto tutor role (source=hemis_tutor, self), sealed token, /me, tutorId resolved", async () => {
    const res = await tutorPasswordLogin(tutorReq({ login: "tutor02", password: MOCK.tutorPassword }, freshIp()));
    expect(res.status).toBe(200);
    expect((await res.json()).data.redirect).toBe("/me");
    const cookie = setCookie(res, "te_session")!;
    const [idn] = await db.select().from(userIdentities).where(and(eq(userIdentities.provider, "tutor_api"), eq(userIdentities.externalId, "302")));
    const roles = await db.select().from(userRoles).where(and(eq(userRoles.userId, idn.userId), isNull(userRoles.validTo)));
    expect(roles).toMatchObject([{ role: "tutor", scopeKind: "self", source: "hemis_tutor" }]);
    const [tok] = await db.select().from(hemisTutorTokens).where(eq(hemisTutorTokens.userId, idn.userId));
    expect(tok.tokenSealed.startsWith("v1:")).toBe(true);
    const meRes = await me(req("/api/auth/me", { cookie: `te_session=${cookie}` }));
    const body = (await meRes.json()).data;
    expect(body.roles.map((r: { role: string }) => r.role)).toEqual(["tutor"]);
    expect(body.tutorId).toMatch(/^[0-9a-f-]{36}$/);
    expect(body.permissions).toContain("kpi.evidence.manage_own");
    expect(JSON.stringify(body)).not.toContain(cookie);
    // audit'da parol/token yo'q
    const audits = JSON.stringify(await db.select().from(auditLog));
    expect(audits).not.toContain(MOCK.tutorPassword);
  });

  it("tutor without groups → pending, no role", async () => {
    const res = await tutorPasswordLogin(tutorReq({ login: "tutor04", password: MOCK.tutorPassword }, freshIp()));
    expect((await res.json()).data).toMatchObject({ redirect: "/pending", status: "pending" });
  });

  it("wrong password → INVALID_CREDENTIALS, sent to HEMIS exactly once (never retried)", async () => {
    const before = mock.state.stats.byPath["/rest/ver1/tutor/auth/login"] ?? 0;
    await expectAuthError(tutorPasswordLogin(tutorReq({ login: "tutor01", password: "wrong" }, freshIp())), "INVALID_CREDENTIALS");
    expect(mock.state.stats.byPath["/rest/ver1/tutor/auth/login"]).toBe(before + 1);
  });

  it("lockout: 5 failures per login/15 min → RATE_LIMIT and HEMIS is NOT called", async () => {
    await db.delete(rateLimitHits);
    const login = "tutor03";
    for (let i = 0; i < 5; i++) {
      await expectAuthError(tutorPasswordLogin(tutorReq({ login, password: `bad-${i}` }, freshIp())), "INVALID_CREDENTIALS");
    }
    const before = mock.state.stats.byPath["/rest/ver1/tutor/auth/login"] ?? 0;
    // to'g'ri parol bilan ham — HEMIS'ga yuborilmaydi
    const err = await tutorPasswordLogin(tutorReq({ login: "TUTOR03", password: MOCK.tutorPassword }, freshIp())).catch((e) => e);
    expect(err).toMatchObject({ code: "RATE_LIMIT", reason: "USE_OAUTH" });
    expect(err.retryAfterS).toBeGreaterThan(0);
    expect(mock.state.stats.byPath["/rest/ver1/tutor/auth/login"] ?? 0).toBe(before);
  });

  it("lockout: 8 failures per IP/10 min (different logins) → RATE_LIMIT", async () => {
    await db.delete(rateLimitHits);
    const ip = freshIp();
    for (let i = 0; i < 8; i++) {
      await expectAuthError(tutorPasswordLogin(tutorReq({ login: `nobody${i}`, password: "x" }, ip)), "INVALID_CREDENTIALS");
      // global byudjet (6/10) IP qoidasidan oldin ishlamasin — bu test faqat IP qoidasini tekshiradi
      await db.delete(rateLimitHits).where(eq(rateLimitHits.key, "tutor_login_fail:global:all"));
    }
    await expectAuthError(tutorPasswordLogin(tutorReq({ login: "tutor01", password: MOCK.tutorPassword }, ip)), "RATE_LIMIT");
  });

  it("CAPTCHA_REQUIRED → HEMIS_CAPTCHA, tutor login paused 15 min globally + alert; HEMIS circuit NOT paused", async () => {
    await db.delete(rateLimitHits);
    mock.setScenario("captcha");
    const err = await tutorPasswordLogin(tutorReq({ login: "tutor01", password: MOCK.tutorPassword }, freshIp())).catch((e) => e);
    expect(err).toMatchObject({ code: "HEMIS_CAPTCHA", reason: "USE_OAUTH", retryAfterS: 900 });
    mock.setScenario("normal");
    // pauza: boshqa tyutor, boshqa IP — HEMIS'ga yuborilmaydi
    const before = mock.state.stats.byPath["/rest/ver1/tutor/auth/login"] ?? 0;
    await expectAuthError(tutorPasswordLogin(tutorReq({ login: "tutor02", password: MOCK.tutorPassword }, freshIp())), "HEMIS_CAPTCHA");
    expect(mock.state.stats.byPath["/rest/ver1/tutor/auth/login"] ?? 0).toBe(before);
    // ogohlantirish: audit + security_incidents (parolsiz)
    expect(await db.select().from(auditLog).where(eq(auditLog.action, "auth.tutor_login_paused"))).toHaveLength(1);
    const inc = await db.select().from(securityIncidents).where(eq(securityIncidents.kind, "hemis_captcha"));
    expect(inc).toHaveLength(1);
    expect(JSON.stringify(inc)).not.toContain(MOCK.tutorPassword);
    // pauza tugadi (simulyatsiya) → HEMIS limitatori pauza qilinmagan, login ishlaydi
    await db.delete(rateLimitHits);
    const ok = await tutorPasswordLogin(tutorReq({ login: "tutor01", password: MOCK.tutorPassword }, freshIp()));
    expect(ok.status).toBe(200);
  });

  it("I-36: 20 parallel wrong passwords for one login → at most 1 HEMIS call (single-flight, atomic)", async () => {
    await db.delete(rateLimitHits);
    mock.setScenario("slow", { delayMs: 300 });
    const before = mock.state.stats.byPath["/rest/ver1/tutor/auth/login"] ?? 0;
    const res = await Promise.all(
      Array.from({ length: 20 }, (_, i) => tutorPasswordLogin(tutorReq({ login: "tutor03", password: `bad-par-${i}` }, freshIp())).catch((e) => e)),
    );
    mock.setScenario("normal");
    expect((mock.state.stats.byPath["/rest/ver1/tutor/auth/login"] ?? 0) - before).toBeLessThanOrEqual(1);
    const codes = res.map((r) => r.code);
    expect(codes.filter((c) => c === "INVALID_CREDENTIALS")).toHaveLength(1);
    expect(codes.filter((c) => c === "RATE_LIMIT")).toHaveLength(19);
    // in-flight belgisi tozalangan, xato hisobda qolgan
    expect(await db.select().from(rateLimitHits).where(like(rateLimitHits.key, "tutor_login:inflight:%"))).toHaveLength(0);
    expect(await db.select().from(rateLimitHits).where(eq(rateLimitHits.key, "tutor_login_fail:login:tutor03"))).toHaveLength(1);
  });

  it("I-36: 20 parallel wrong passwords for different logins/IPs → ≤ 6 reach HEMIS (global budget incl. pending)", async () => {
    await db.delete(rateLimitHits);
    mock.setScenario("slow", { delayMs: 200 });
    const before = mock.state.stats.byPath["/rest/ver1/tutor/auth/login"] ?? 0;
    await Promise.all(Array.from({ length: 20 }, (_, i) => tutorPasswordLogin(tutorReq({ login: `ghost${i}`, password: "x" }, freshIp())).catch((e) => e)));
    mock.setScenario("normal");
    expect((mock.state.stats.byPath["/rest/ver1/tutor/auth/login"] ?? 0) - before).toBeLessThanOrEqual(6);
  });

  it("I-36: global budget — 6 failures (different logins, different IPs) → 7th (even correct password) does NOT reach HEMIS", async () => {
    await db.delete(rateLimitHits);
    for (let i = 0; i < 6; i++) {
      await expectAuthError(tutorPasswordLogin(tutorReq({ login: `glob${i}`, password: "x" }, freshIp())), "INVALID_CREDENTIALS");
    }
    const before = mock.state.stats.byPath["/rest/ver1/tutor/auth/login"] ?? 0;
    const err = await tutorPasswordLogin(tutorReq({ login: "tutor01", password: MOCK.tutorPassword }, freshIp())).catch((e) => e);
    expect(err).toMatchObject({ code: "RATE_LIMIT", reason: "USE_OAUTH" });
    expect(mock.state.stats.byPath["/rest/ver1/tutor/auth/login"] ?? 0).toBe(before);
    await db.delete(rateLimitHits);
  });

  it("I-36: successful login removes its pending failure (global budget not consumed)", async () => {
    await db.delete(rateLimitHits);
    const res = await tutorPasswordLogin(tutorReq({ login: "tutor02", password: MOCK.tutorPassword }, freshIp()));
    expect(res.status).toBe(200);
    expect(await db.select().from(rateLimitHits).where(like(rateLimitHits.key, "tutor_login_fail:%"))).toHaveLength(0);
    expect(await db.select().from(rateLimitHits).where(like(rateLimitHits.key, "tutor_login:inflight:%"))).toHaveLength(0);
  });

  it("HEMIS 429 → HEMIS_UNAVAILABLE, not counted as wrong password", async () => {
    await db.delete(rateLimitHits);
    mock.setScenario("rate_limit_once", { count: 1 });
    await expectAuthError(tutorPasswordLogin(tutorReq({ login: "tutor01", password: MOCK.tutorPassword }, freshIp())), "HEMIS_UNAVAILABLE");
    expect(await db.select().from(rateLimitHits).where(eq(rateLimitHits.key, "tutor_login_fail:login:tutor01"))).toHaveLength(0);
  });

  it("logout: session revoked, cookie cleared, HEMIS token deleted", async () => {
    await new Promise((r) => setTimeout(r, 300)); // 429 pauzasi (200 ms) tugasin
    const res = await tutorPasswordLogin(tutorReq({ login: "tutor02", password: MOCK.tutorPassword }, freshIp()));
    const cookie = setCookie(res, "te_session")!;
    const out = await logout(req("/api/auth/logout", { method: "POST", cookie: `te_session=${cookie}` }));
    expect(out.status).toBe(200);
    expect(out.headers.getSetCookie().some((c) => c.startsWith("te_session=;") && /Max-Age=0/.test(c))).toBe(true);
    await expectAuthError(me(req("/api/auth/me", { cookie: `te_session=${cookie}` })), "UNAUTHORIZED");
    const [idn] = await db.select().from(userIdentities).where(eq(userIdentities.externalId, "302"));
    expect(await db.select().from(hemisTutorTokens).where(eq(hemisTutorTokens.userId, idn.userId))).toHaveLength(0);
  });
});

describe("emergency login", () => {
  const body = (login: string, password: string) =>
    req("/api/auth/login", { method: "POST", body: JSON.stringify({ login, password }), headers: { "content-type": "application/json" } });

  it("disabled → 404 with requestId (§9.1, I-43)", async () => {
    vi.stubEnv("EMERGENCY_LOGIN_ENABLED", "0");
    const r = body("root", "x");
    r.headers.set("x-request-id", "req-test-12345678");
    const res = await emergencyLogin(r);
    expect(res.status).toBe(404);
    expect((await res.json()).error).toMatchObject({ code: "NOT_FOUND", requestId: "req-test-12345678" });
  });

  it("superadmin: success (local session), non-superadmin rejected, 5 failures → LOCKED", async () => {
    vi.stubEnv("EMERGENCY_LOGIN_ENABLED", "1");
    const pw = "test-only-emergency-pass-123";
    const [u] = await db.insert(users).values({ login: "root", name: "Root", status: "active", localPasswordHash: await hashPassword(pw) }).returning();
    await expectAuthError(emergencyLogin(body("root", pw)), "INVALID_CREDENTIALS"); // superadmin roli yo'q
    await db.insert(userRoles).values({ userId: u.id, role: "superadmin", scopeKind: "global", source: "seed" });
    const ok = await emergencyLogin(body("root", pw));
    expect(ok.status).toBe(200);
    const cookie = setCookie(ok, "te_session")!;
    const meBody = (await (await me(req("/api/auth/me", { cookie: `te_session=${cookie}` }))).json()).data;
    expect(meBody.authMethod).toBe("local");
    for (let i = 0; i < 5; i++) await expectAuthError(emergencyLogin(body("root", "wrong-password-xx")), "INVALID_CREDENTIALS");
    await expectAuthError(emergencyLogin(body("root", pw)), "LOCKED");
    vi.stubEnv("EMERGENCY_LOGIN_ENABLED", "0");
  });
});
