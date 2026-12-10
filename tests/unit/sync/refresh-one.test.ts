/**
 * H1 — bitta talaba / tyutorni HEMIS'dan yangilash (`refresh-one`). Soxta `fetchImpl` (FAQAT testda), lekin baribir
 * `hemisFetch` + limitator. Ma'lumotlar SINTETIK. Baza — xotiradagi PGlite (`.data/pglite` ochilmaydi).
 */
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("./_syncdb")).createSyncTestDb());

import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import { auditLog, users } from "@/db/schema/auth";
import { studentContracts } from "@/db/schema/academic";
import { employees, tutors } from "@/db/schema/people";
import { students, tutorGroups, tutorStudents } from "@/db/schema/students";
import { createHemisLimiter } from "@/server/hemis/limiter";
import { createHemisDataSource, runSync } from "@/server/sync";
import { cooldownLeft, lastRefreshAt, refreshStudentFromHemis, refreshTutorFromHemis } from "@/server/sync/refresh-one";
import { getLessonAbsences } from "@/server/students/lesson-absences";
import { backendPage, jsonResponse } from "./_syncdb";

type Route = (u: URL) => unknown;
let n = 0;
function fakeSource(routes: Record<string, Route>, calls: string[] = []) {
  const fetchImpl = (async (input: URL | RequestInfo) => {
    const u = new URL(String(input));
    const name = u.pathname.split("/").pop()!;
    if (name === "version-info") return jsonResponse({ success: true, error: null, data: { version: "fake" } });
    calls.push(name + u.search);
    const r = routes[u.pathname.split("/").pop()!];
    if (!r) return jsonResponse({ success: false, error: "nf", data: null }, 404);
    return jsonResponse(r(u));
  }) as typeof fetch;
  return createHemisDataSource({
    baseUrl: "https://hemis.example.test/rest",
    token: "fake-token",
    deps: { fetchImpl, limiter: createHemisLimiter({ key: `r1-${++n}`, maxRps: 50, maxConcurrency: 1 }), sleep: async () => undefined },
  });
}

const DEPTS = [
  { id: 1, name: "Universitet", structureType: { code: "11", name: "Universitet" }, parent: null },
  { id: 10, name: "Fizika fakulteti", structureType: { code: "11", name: "Fakultet" }, parent: 1 },
];
const GROUPS = [
  { id: 601, name: "F-11", department: { id: 10 } },
  { id: 602, name: "F-12", department: { id: 10 } },
];
const ST = (id: number, group: number, extra: Record<string, unknown> = {}) => ({
  id,
  student_id_number: `S${id}`,
  full_name: `Talaba ${id} Sintetik`,
  group: { id: group },
  department: { id: 10 },
  studentStatus: { code: "11", name: "O'qimoqda" },
  avg_gpa: 0,
  ...extra,
});
const NOW = new Date("2026-12-11T07:00:00Z");
let actor: { userId: string; grants: { role: "superadmin"; scopeKind: "global"; facultyId: null }[]; tutorId: null };
let st1: string;
let tutorId: string;

beforeAll(async () => {
  vi.stubEnv("PII_HASH_KEY", "test-only-fake-pii-hash-key-0123456789abcdef");
  const src = fakeSource({
    "department-list": () => backendPage(DEPTS),
    "group-list": () => backendPage(GROUPS),
    "student-list": () => backendPage([ST(9101, 601), ST(9102, 602)]),
  });
  for (const r of ["departments", "groups", "students"] as const) await runSync(r, { trigger: "manual", mode: "full", source: src, now: () => NOW });
  const [u] = await db.insert(users).values({ login: "h1-admin", name: "H1 Admin", status: "active" }).returning({ id: users.id });
  actor = { userId: u.id, grants: [{ role: "superadmin", scopeKind: "global", facultyId: null }], tutorId: null };
  st1 = (await db.select({ id: students.id }).from(students).where(eq(students.hemisId, 9101)))[0].id;
  const [e] = await db.insert(employees).values({ hemisId: 501, fullName: "Tyutor Sintetik Birinchi", hemisActive: true }).returning({ id: employees.id });
  const [t] = await db.insert(tutors).values({ employeeId: e.id }).returning({ id: tutors.id });
  tutorId = t.id;
});

describe("refreshStudentFromHemis", () => {
  it("faqat tasdiqlangan 3 filtr: student-list?search, contract-list?_student, attendance-list?_student; GPA/guruh yangilanadi", async () => {
    const calls: string[] = [];
    const src = fakeSource(
      {
        "student-list": (u) => {
          expect(u.searchParams.get("search")).toBe("S9101");
          return backendPage([ST(9101, 602, { avg_gpa: "3.84", semester: { code: "13" } }), ST(91010, 601)]);
        },
        "contract-list": () => backendPage([{ id: 70001, _student: 9101, _education_year: "2026", _data: { contractSum: 12000000, paidAmount: 4000000, endRestDebetAmount: 8000000 } }]),
        "attendance-list": () =>
          backendPage([
            { id: 1, lesson_date: 1765000000, absent_on: 0, absent_off: 2, subject: { name: "Fizika" } },
            { id: 2, lesson_date: 1765100000, absent_on: 0, absent_off: 0 },
          ]),
      },
      calls,
    );
    const r = await refreshStudentFromHemis(actor, st1, { source: src, now: () => NOW });
    expect(r.ok).toBe(true);
    expect(r.tone).toBe("success");
    expect(calls.map((c) => c.split("?")[0])).toEqual(["student-list", "contract-list", "attendance-list"]);
    expect(calls[1]).toContain("_student=9101");
    expect(calls[2]).toContain("_student=9101");
    expect(calls.some((c) => /student-gpa-list|student-absence-count-list/.test(c))).toBe(false);

    const [s] = await db.select().from(students).where(eq(students.hemisId, 9101));
    expect(s.gpa).toBe(3.84);
    expect(s.semesterCode).toBe("13");
    expect(s.pinflHash).toBeNull(); // PINFL kelmadi — ustidan yozilmaydi, xom qiymat saqlanmaydi
    const [c] = await db.select().from(studentContracts).where(eq(studentContracts.hemisId, 70001));
    expect(c.studentId).toBe(st1);
    expect(Number(c.debt)).toBe(8000000);
    // davomat keshi yangilangan (keyingi o'qish so'rovsiz)
    const again = await getLessonAbsences(9101, fakeSource({}));
    expect(again.error).toBeNull();
    expect(again.rows).toHaveLength(1);

    const [a] = await db.select().from(auditLog).where(and(eq(auditLog.action, "hemis.refresh"), eq(auditLog.entityId, st1)));
    expect(a.entity).toBe("student");
    expect(a.after).toMatchObject({ ok: true, found: true, contracts: 1, lessons: 1, requests: 3 });
    expect(JSON.stringify(a.after)).not.toContain("Talaba");
    expect(await lastRefreshAt("student", st1, true)).not.toBeNull();
  });

  it("60 s cheklovi: qayta bosish HEMIS'ga so'rov yubormaydi", async () => {
    const calls: string[] = [];
    const r = await refreshStudentFromHemis(actor, st1, { source: fakeSource({}, calls) });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/soniyadan so'ng/);
    expect(calls).toHaveLength(0);
    expect(await cooldownLeft("student", st1)).toBeGreaterThan(0);
    expect(await cooldownLeft("student", st1, new Date(Date.now() + 61_000))).toBe(0);
  });

  it("HEMIS sozlanmagan / limit — aniq xabar, ma'lumot o'zgarmaydi, audit yoziladi", async () => {
    const st2 = (await db.select({ id: students.id }).from(students).where(eq(students.hemisId, 9102)))[0].id;
    const src = createHemisDataSource({ loadConfig: async () => ({ baseUrl: "", token: "" }) });
    const r = await refreshStudentFromHemis(actor, st2, { source: src });
    expect(r.ok).toBe(false);
    expect(r.tone).toBe("danger");
    expect(r.message).toMatch(/^Sozlanmagan/);
    expect(await cooldownLeft("student", st2)).toBeGreaterThan(0);
  });
});

describe("refreshTutorFromHemis", () => {
  it("employee-list?type=tutor&search=<F.I.O.> — 1 so'rov; tutorGroups → tutor_groups + tutor_students", async () => {
    const calls: string[] = [];
    const src = fakeSource(
      {
        "employee-list": (u) => {
          expect(u.searchParams.get("type")).toBe("tutor");
          expect(u.searchParams.get("search")).toBe("Tyutor Sintetik Birinchi");
          return backendPage([{ id: 501, full_name: "Tyutor Sintetik Birinchi", tutorGroups: [{ id: 601 }, { id: 999 }] }]);
        },
      },
      calls,
    );
    const r = await refreshTutorFromHemis(actor, tutorId, { source: src, now: () => NOW });
    expect(r.ok).toBe(true);
    expect(r.tone).toBe("warning"); // 999 — bazada yo'q guruh
    expect(calls).toHaveLength(1);
    const tg = await db.select().from(tutorGroups).where(and(eq(tutorGroups.tutorId, tutorId), isNull(tutorGroups.validTo)));
    expect(tg.map((x) => x.source)).toEqual(["hemis_tutor_api"]);
    const ts = await db.select().from(tutorStudents).where(and(eq(tutorStudents.tutorId, tutorId), isNull(tutorStudents.validTo)));
    // 9101 yuqorida 602 ga o'tkazilgan → 601 da faol talaba yo'q; 9102 — 602 da
    expect(ts).toHaveLength(0);
    const [a] = await db.select().from(auditLog).where(and(eq(auditLog.action, "hemis.refresh"), eq(auditLog.entityId, tutorId)));
    expect(a.after).toMatchObject({ ok: true, via: "search", requests: 1, hemisGroups: 2, knownGroups: 1 });
  });

  it("search topmasa — type=tutor sahifalab, topilgach to'xtaydi", async () => {
    await db.delete(auditLog).where(eq(auditLog.entityId, tutorId)); // cheklovni chetlab o'tish (test)
    const calls: string[] = [];
    const src = fakeSource(
      {
        "employee-list": (u) => {
          if (u.searchParams.get("search")) return backendPage([]);
          const p = Number(u.searchParams.get("page"));
          return backendPage(p === 2 ? [{ id: 501, full_name: "x", tutorGroups: [{ id: 602 }] }] : [{ id: 502, full_name: "Boshqa", tutorGroups: [] }], p, 5);
        },
      },
      calls,
    );
    const r = await refreshTutorFromHemis(actor, tutorId, { source: src, now: () => NOW });
    expect(r.ok).toBe(true);
    expect(calls).toHaveLength(3); // search + 1-sahifa + 2-sahifa
    const ts = await db.select().from(tutorStudents).where(and(eq(tutorStudents.tutorId, tutorId), isNull(tutorStudents.validTo)));
    expect(ts).toHaveLength(2); // 602 guruhidagi 9101 va 9102
  });

  it("HEMIS guruhlari bazada umuman yo'q — biriktirishlar yopilmaydi", async () => {
    await db.delete(auditLog).where(eq(auditLog.entityId, tutorId));
    const src = fakeSource({ "employee-list": () => backendPage([{ id: 501, full_name: "x", tutorGroups: [{ id: 888 }] }]) });
    const r = await refreshTutorFromHemis(actor, tutorId, { source: src, now: () => NOW });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/^Sinxronlanmagan/);
    const tg = await db.select().from(tutorGroups).where(and(eq(tutorGroups.tutorId, tutorId), isNull(tutorGroups.validTo)));
    expect(tg).toHaveLength(1);
  });
});
