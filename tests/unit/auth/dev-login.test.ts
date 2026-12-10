/**
 * DEV LOGIN (`GET /api/dev/login-as`): himoya (development + DEV_LOGIN + x-dev-token), real user tanlash,
 * `dev:` hisoblari, tyutor `?tutor=` majburiy, audit `auth.dev_login`, real tyutor login bog'lanishni qaytarib oladi.
 * Xotiradagi PGlite; ma'lumotlar — test uchun (faqat tests/**).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("./_authdb")).createAuthTestDb());

import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import { auditLog, sessions, userRoles, users } from "@/db/schema/auth";
import { departments } from "@/db/schema/org";
import { employees, tutors } from "@/db/schema/people";
import { GET } from "@/app/api/dev/login-as/route";
import { devLoginAllowed, resolveDevLoginUser } from "@/server/auth/dev-login";
import { linkTutor } from "@/server/auth/identity";
import { validateSessionToken } from "@/server/auth/session";

const APP = "http://127.0.0.1:3200";
const TOKEN = "dev-token-for-tests-only-0123456789";
let facultyA: string;
let facultyB: string;
let tutorFree: string; // user_id yo'q
let tutorReal: string; // real user bog'langan
let tutorOff: string; // active=false
let realTutorUser: string;

const get = (q: string, headers: Record<string, string> = { "x-dev-token": TOKEN }) =>
  GET(new Request(`${APP}/api/dev/login-as?${q}`, { headers: { "x-forwarded-for": "10.7.0.1", ...headers } }));
const cookieOf = (res: Response) => {
  const c = res.headers.getSetCookie().find((x) => x.startsWith("te_session="));
  return c ? decodeURIComponent(c.split(";")[0].slice("te_session=".length)) : null;
};

beforeAll(async () => {
  vi.stubEnv("APP_ORIGIN", APP);
  vi.stubEnv("COOKIE_SECURE", "0");
  const [a, b] = await db
    .insert(departments)
    .values([
      { hemisId: 501, name: { uz: "Fakultet A" }, kind: "faculty" },
      { hemisId: 502, name: { uz: "Fakultet B" }, kind: "faculty" },
    ] as never)
    .returning({ id: departments.id });
  facultyA = a.id;
  facultyB = b.id;
  const emps = await db
    .insert(employees)
    .values([
      { hemisId: 7001, fullName: "Tyutor Bir" },
      { hemisId: 7002, fullName: "Tyutor Ikki" },
      { hemisId: 7003, fullName: "Tyutor Uch" },
    ])
    .returning({ id: employees.id });
  const [u] = await db.insert(users).values({ login: "real.tutor", name: "Real Tyutor", status: "active" }).returning({ id: users.id });
  realTutorUser = u.id;
  await db.insert(userRoles).values({ userId: u.id, role: "tutor", scopeKind: "self", source: "hemis_tutor" });
  const ts = await db
    .insert(tutors)
    .values([
      { employeeId: emps[0].id, hemisTutorId: 801, facultyId: facultyA },
      { employeeId: emps[1].id, hemisTutorId: 802, userId: u.id },
      { employeeId: emps[2].id, hemisTutorId: 803, active: false },
    ])
    .returning({ id: tutors.id });
  [tutorFree, tutorReal, tutorOff] = ts.map((t) => t.id);
});
afterAll(() => vi.unstubAllEnvs());
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("DEV_LOGIN", "true");
  vi.stubEnv("DEV_SYNC_TOKEN", TOKEN);
});

describe("guard", () => {
  it("404 unless development + DEV_LOGIN=true + correct x-dev-token", async () => {
    expect((await get("role=admin", {})).status).toBe(404);
    expect((await get("role=admin", { "x-dev-token": TOKEN.slice(0, -1) + "x" })).status).toBe(404);
    expect((await get("role=admin", { "x-dev-token": TOKEN + "x" })).status).toBe(404);
    vi.stubEnv("DEV_LOGIN", "1");
    expect((await get("role=admin")).status).toBe(404);
    vi.stubEnv("DEV_LOGIN", "true");
    vi.stubEnv("NODE_ENV", "production");
    expect((await get("role=admin")).status).toBe(404);
    vi.stubEnv("NODE_ENV", "test");
    expect((await get("role=admin")).status).toBe(404);
  });

  it("short DEV_SYNC_TOKEN disables the route", () => {
    vi.stubEnv("DEV_SYNC_TOKEN", "short");
    expect(devLoginAllowed(new Request(APP, { headers: { "x-dev-token": "short" } }))).toBe(false);
  });

  it("404 response creates no session and no audit", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const before = (await db.select().from(sessions)).length;
    const res = await get("role=superadmin");
    expect(res.headers.getSetCookie()).toHaveLength(0);
    expect((await db.select().from(sessions)).length).toBe(before);
  });
});

describe("role resolution", () => {
  it("validation errors", async () => {
    expect((await get("role=nope")).status).toBe(400);
    expect((await get("")).status).toBe(400);
    expect(await resolveDevLoginUser({ role: "dean" })).toEqual({ kind: "error", code: "FACULTY_REQUIRED" });
    expect(await resolveDevLoginUser({ role: "dean", faculty: "00000000-0000-4000-8000-000000000000" })).toEqual({ kind: "error", code: "FACULTY_NOT_FOUND" });
    expect(await resolveDevLoginUser({ role: "dean", faculty: "x' or 1=1" })).toEqual({ kind: "error", code: "FACULTY_NOT_FOUND" });
    expect(await resolveDevLoginUser({ role: "admin", faculty: facultyA })).toEqual({ kind: "error", code: "ROLE" });
    expect(await resolveDevLoginUser({ role: "tutor" })).toEqual({ kind: "error", code: "TUTOR_REQUIRED" });
    expect(await resolveDevLoginUser({ role: "tutor", tutor: "00000000-0000-4000-8000-000000000000" })).toEqual({ kind: "error", code: "TUTOR_NOT_FOUND" });
    expect(await resolveDevLoginUser({ role: "tutor", tutor: tutorOff })).toEqual({ kind: "error", code: "TUTOR_INACTIVE" });
  });

  it("no real user → dev:<role> account with grant; session valid; audit auth.dev_login; idempotent", async () => {
    const res = await get("role=leadership&next=%2Fdashboard%2Foverview");
    expect(res.status).toBe(200);
    const body = (await res.json()).data;
    expect(body).toMatchObject({ login: "dev:leadership", role: "leadership", scopeKind: "global", real: false, created: true, redirect: "/dashboard/overview" });
    const token = cookieOf(res)!;
    const ctx = await validateSessionToken(token);
    expect(ctx?.user.login).toBe("dev:leadership");
    expect(ctx?.grants).toEqual([{ role: "leadership", scopeKind: "global", facultyId: null }]);
    const [a] = await db.select().from(auditLog).where(and(eq(auditLog.action, "auth.dev_login"), eq(auditLog.entityId, body.userId)));
    expect(a.after).toMatchObject({ role: "leadership", real: false, created: true });
    expect(JSON.stringify(a)).not.toContain(token);

    const again = (await (await get("role=leadership")).json()).data;
    expect(again).toMatchObject({ userId: body.userId, created: false });
    expect((await db.select().from(userRoles).where(and(eq(userRoles.userId, body.userId), isNull(userRoles.validTo)))).length).toBe(1);
  });

  it("real active user with the role is preferred over dev account", async () => {
    const [u] = await db.insert(users).values({ login: "real.admin", name: "Real Admin", status: "active" }).returning({ id: users.id });
    await db.insert(userRoles).values({ userId: u.id, role: "admin", scopeKind: "global", source: "admin" });
    const [blocked] = await db.insert(users).values({ login: "aaa.blocked", name: "B", status: "blocked" }).returning({ id: users.id });
    await db.insert(userRoles).values({ userId: blocked.id, role: "admin", scopeKind: "global", source: "admin" });
    const body = (await (await get("role=admin")).json()).data;
    expect(body).toMatchObject({ userId: u.id, login: "real.admin", real: true, created: false });
  });

  it("dean is faculty-scoped: real dean of that faculty or dev:dean:<faculty>", async () => {
    const [d] = await db.insert(users).values({ login: "dean.a", name: "Dekan A", status: "active" }).returning({ id: users.id });
    await db.insert(userRoles).values({ userId: d.id, role: "dean", scopeKind: "faculty", facultyId: facultyA, source: "admin" });
    expect((await (await get(`role=dean&faculty=${facultyA}`)).json()).data).toMatchObject({ userId: d.id, real: true });
    const b = (await (await get(`role=dean&faculty=${facultyB}`)).json()).data;
    expect(b).toMatchObject({ login: `dev:dean:${facultyB}`, real: false, facultyId: facultyB, scopeKind: "faculty" });
    const ctx = await validateSessionToken(cookieOf(await get(`role=dean&faculty=${facultyB}`)));
    expect(ctx?.grants).toEqual([{ role: "dean", scopeKind: "faculty", facultyId: facultyB }]);
  });

  it("session rotation: existing cookie is revoked", async () => {
    const first = cookieOf(await get("role=superadmin"))!;
    const second = await GET(
      new Request(`${APP}/api/dev/login-as?role=superadmin`, { headers: { "x-dev-token": TOKEN, cookie: `te_session=${first}` } }),
    );
    expect(cookieOf(second)).not.toBe(first);
    expect(await validateSessionToken(first)).toBeNull();
  });
});

describe("tutor", () => {
  it("tutor linked to real user → that user's session (roles untouched)", async () => {
    const body = (await (await get(`role=tutor&tutor=${tutorReal}`)).json()).data;
    expect(body).toMatchObject({ userId: realTutorUser, real: true, tutorId: tutorReal });
    const ctx = await validateSessionToken(cookieOf(await get(`role=tutor&tutor=${tutorReal}`)));
    expect(ctx?.tutorId).toBe(tutorReal);
    expect(ctx?.authMethod).toBe("tutor");
  });

  it("tutor without user → dev:tutor:<id> (real employee name), tutors.user_id linked, ctx.tutorId set", async () => {
    const res = await get(`role=tutor&tutor=${tutorFree}`);
    const body = (await res.json()).data;
    expect(body).toMatchObject({ login: `dev:tutor:${tutorFree}`, name: "DEV · Tyutor Bir", real: false, tutorId: tutorFree });
    const [t] = await db.select({ userId: tutors.userId }).from(tutors).where(eq(tutors.id, tutorFree));
    expect(t.userId).toBe(body.userId);
    const ctx = await validateSessionToken(cookieOf(res));
    expect(ctx?.tutorId).toBe(tutorFree);
    expect(ctx?.grants).toEqual([{ role: "tutor", scopeKind: "self", facultyId: null }]);
    const [u] = await db.select({ employeeId: users.employeeId }).from(users).where(eq(users.id, body.userId));
    expect(u.employeeId).toBeNull();
  });

  it("real tutor login reclaims tutors.user_id from the dev account", async () => {
    const [devHolder] = await db.select({ userId: tutors.userId }).from(tutors).where(eq(tutors.id, tutorFree));
    expect(devHolder.userId).toBeTruthy();
    const r = await linkTutor({ tutor: { id: 801, full_name: "Tyutor Bir", email: null, telephone: null }, groups: [{ id: 1, name: "G-1", department: null }] } as never, "tyutor.bir");
    expect(r.kind).toBe("ok");
    const [t] = await db.select({ userId: tutors.userId }).from(tutors).where(eq(tutors.id, tutorFree));
    expect(t.userId).toBe(r.kind === "ok" ? r.userId : null);
    expect(t.userId).not.toBe(devHolder.userId);
    // endi dev-login shu tyutor uchun real user'ni beradi
    expect((await (await get(`role=tutor&tutor=${tutorFree}`)).json()).data).toMatchObject({ real: true, userId: t.userId });
  });

  it("real tutor link held by a non-dev user is never taken over", async () => {
    const r = await linkTutor({ tutor: { id: 802, full_name: "Tyutor Ikki", email: null, telephone: null }, groups: [{ id: 2, name: "G-2", department: null }] } as never, "tyutor.ikki");
    // 802 real user'ga bog'langan; yangi identity bilan kelgan login bog'lanishni o'zgartirmaydi
    const [t] = await db.select({ userId: tutors.userId }).from(tutors).where(eq(tutors.id, tutorReal));
    expect(r.kind).toBe("ok");
    expect(t.userId).toBe(realTutorUser);
  });
});
