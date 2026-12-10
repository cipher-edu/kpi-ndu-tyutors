import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("./_authdb")).createAuthTestDb());

import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { sessions, userRoles, users } from "@/db/schema/auth";
import { SESSION_ABSOLUTE_MS, SESSION_IDLE_MS, SESSION_LOCAL_ABSOLUTE_MS, sessionCookieName } from "@/server/auth/constants";
import {
  clearedSessionCookie,
  createSession,
  hashSessionToken,
  purgeExpiredSessions,
  revokeAllUserSessions,
  sessionCookie,
  validateSessionToken,
} from "@/server/auth/session";

const F1 = "11111111-1111-4111-8111-111111111111";
const H = 3_600_000;
let userId: string;

beforeAll(async () => {
  const [u] = await db.insert(users).values({ login: "dean01", name: "Dekan Sintetik", status: "active" }).returning();
  userId = u.id;
  await db.insert(userRoles).values({ userId, role: "dean", scopeKind: "faculty", facultyId: F1 });
});
afterEach(() => vi.unstubAllEnvs());

describe("session", () => {
  it("stores only sha256 of token and loads grants", async () => {
    const now = new Date(Date.now() + 1000); // valid_from (defaultNow) dan keyin
    const { token, sessionId, expiresAt } = await createSession(userId, "oauth_employee", { ip: "1.2.3.4" }, { now });
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(sessionId).toBe(hashSessionToken(token));
    expect(expiresAt.getTime() - now.getTime()).toBe(SESSION_ABSOLUTE_MS);
    const [row] = await db.select().from(sessions).where(eq(sessions.id, sessionId));
    expect(JSON.stringify(row)).not.toContain(token);

    const ctx = await validateSessionToken(token, new Date(now.getTime() + H));
    expect(ctx?.user.login).toBe("dean01");
    expect(ctx?.grants).toEqual([{ role: "dean", scopeKind: "faculty", facultyId: F1 }]);
  });

  it("idle timeout 8h and absolute 7d", async () => {
    const now = new Date("2026-12-10T08:00:00Z");
    const a = await createSession(userId, "oauth_employee", {}, { now });
    expect(await validateSessionToken(a.token, new Date(now.getTime() + SESSION_IDLE_MS + 1))).toBeNull();
    const b = await createSession(userId, "local", {}, { now });
    expect(b.expiresAt.getTime() - now.getTime()).toBe(SESSION_LOCAL_ABSOLUTE_MS);
    expect(await validateSessionToken(b.token, new Date(now.getTime() + SESSION_LOCAL_ABSOLUTE_MS))).toBeNull();
  });

  it("rotation on login revokes previous token", async () => {
    const a = await createSession(userId, "oauth_employee");
    const b = await createSession(userId, "oauth_employee", {}, { replaceToken: a.token });
    expect(await validateSessionToken(a.token)).toBeNull();
    expect(await validateSessionToken(b.token)).not.toBeNull();
  });

  it("revokeAllUserSessions bumps sessions_version (role/status change)", async () => {
    const a = await createSession(userId, "oauth_employee");
    await revokeAllUserSessions(userId);
    expect(await validateSessionToken(a.token)).toBeNull();
    const b = await createSession(userId, "oauth_employee");
    expect(await validateSessionToken(b.token)).not.toBeNull();
  });

  it("blocked user's session is invalid; pending has no grants", async () => {
    const [p] = await db.insert(users).values({ login: "pending01", name: "P", status: "pending" }).returning();
    await db.insert(userRoles).values({ userId: p.id, role: "admin", scopeKind: "global" });
    const s = await createSession(p.id, "oauth_employee");
    const ctx = await validateSessionToken(s.token);
    expect(ctx?.user.status).toBe("pending");
    expect(ctx?.grants).toEqual([]);
    await db.update(users).set({ status: "blocked" }).where(eq(users.id, p.id));
    expect(await validateSessionToken(s.token)).toBeNull();
  });

  it("expired role grant ignored", async () => {
    const [u] = await db.insert(users).values({ login: "exp01", name: "E", status: "active" }).returning();
    await db.insert(userRoles).values({ userId: u.id, role: "commission", scopeKind: "global", validTo: new Date(Date.now() - 1000) });
    const s = await createSession(u.id, "oauth_employee");
    expect((await validateSessionToken(s.token))?.grants).toEqual([]);
  });

  it("rejects malformed tokens", async () => {
    expect(await validateSessionToken("x")).toBeNull();
    expect(await validateSessionToken(undefined)).toBeNull();
  });

  it("purgeExpiredSessions", async () => {
    const now = new Date("2030-01-01T00:00:00Z");
    expect(await purgeExpiredSessions(now)).toBeGreaterThan(0);
  });

  it("cookie: httpOnly, SameSite=Lax, Secure unless COOKIE_SECURE=0; __Host- prefix when secure", () => {
    const exp = new Date(Date.now() + H);
    const c = sessionCookie("t".repeat(43), exp);
    expect(c).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", secure: true, name: "__Host-te_session" });
    vi.stubEnv("COOKIE_SECURE", "0");
    const d = sessionCookie("t".repeat(43), exp);
    expect(d.secure).toBe(false);
    expect(d.name).toBe("te_session");
    expect(sessionCookieName()).toBe("te_session");
    expect(clearedSessionCookie().maxAge).toBe(0);
  });
});
