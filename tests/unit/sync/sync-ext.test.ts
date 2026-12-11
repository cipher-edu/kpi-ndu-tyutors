/**
 * B1 — SOURCE-MAP E6–E13 resurslari (student_status, status_events, student_gpa, attendance, contracts) va
 * D-76 Tutor API profil guruhlari. Soxta `fetchImpl`, lekin baribir B2 `hemisFetch` + limitator + `hemis_request_log`.
 * Ma'lumotlar SINTETIK (faqat tests/**). Baza — xotiradagi PGlite (`.data/pglite` ochilmaydi).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("./_syncdb")).createSyncTestDb());

import { and, count, eq, isNull, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { db } from "@/db/client";
import { hemisRequestLog } from "@/db/schema/auth";
import { attendanceGroupDaily, studentAbsence, studentAcademic, studentContracts, studentStatusEvents } from "@/db/schema/academic";
import { syncRuns } from "@/db/schema/hemis";
import { classifiers } from "@/db/schema/org";
import { employees, tutors } from "@/db/schema/people";
import { students, tutorGroups, tutorStudents } from "@/db/schema/students";
import { createHemisLimiter } from "@/server/hemis/limiter";
import { applyTutorProfileGroups, createHemisDataSource, runSync } from "@/server/sync";
import { flattenContractData, mapContract } from "@/server/sync/resources/contracts";
import { yearOfEnter } from "@/server/sync/resources/students";
import { dayRange } from "@/server/sync/resources/attendance";
import { educationYearCode } from "@/server/sync/resources/_common";
import { backendPage, jsonResponse } from "./_syncdb";

const cnt = async (t: PgTable, where?: SQL) => (await db.select({ c: count() }).from(t).where(where))[0].c;
let n = 0;
type Route = (u: URL) => unknown;
function fakeSource(routes: Record<string, Route>, calls: string[] = []) {
  const fetchImpl = (async (input: URL | RequestInfo) => {
    const u = new URL(String(input));
    calls.push(u.pathname + u.search);
    const name = u.pathname.split("/").pop()!;
    if (name === "version-info") return jsonResponse({ success: true, error: null, data: { version: "fake" } });
    const r = routes[name];
    if (!r) return jsonResponse({ success: false, error: "nf", data: null }, 404);
    return jsonResponse(r(u));
  }) as typeof fetch;
  return createHemisDataSource({
    baseUrl: "https://hemis.example.test/rest",
    token: "fake-token",
    deps: { fetchImpl, limiter: createHemisLimiter({ key: `ext-${++n}`, maxRps: 50, maxConcurrency: 1 }), sleep: async () => undefined },
  });
}
const manual = { trigger: "manual" as const };
// 2026-12-11 12:00 Toshkent → o'quv yili 2026-2027 (kod 2026)
const NOW = new Date("2026-12-11T07:00:00Z");
const now = () => NOW;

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
  full_name: `Talaba ${id} Sintetik`,
  group: { id: group },
  department: { id: 10 },
  studentStatus: { code: "11", name: "O'qimoqda" },
  accommodation: { code: "12" },
  povertyLevel: { code: "13" },
  terrain: { code: "11" },
  avg_gpa: 0,
  passport_pin: `6000000000${String(id).padStart(4, "0")}`,
  ...extra,
});
const STUDENTS = [ST(9101, 601, { avg_gpa: 4.2, year_of_enter: "2023" }), ST(9102, 601), ST(9103, 602, { avg_gpa: "3.10", year_of_enter: 2025 })];

const base: Record<string, Route> = {
  "department-list": () => backendPage(DEPTS),
  "group-list": () => backendPage(GROUPS),
  "student-list": (u) =>
    u.searchParams.get("_student_status") === "-1"
      ? backendPage([
          ST(9102, 601, { studentStatus: { code: "16", name: "Chetlatilgan" } }),
          // bizda yo'q, chetlatilgan — kiritiladi, hemis_active=false, PINFL yozilmaydi
          ST(9199, 602, { studentStatus: { code: "16", name: "Chetlatilgan" } }),
        ])
      : backendPage(STUDENTS),
};

beforeAll(async () => {
  vi.stubEnv("PII_HASH_KEY", "test-only-fake-pii-hash-key-0123456789abcdef");
  const src = fakeSource(base);
  for (const r of ["departments", "groups", "students"] as const) await runSync(r, { ...manual, mode: "full", source: src, now });
  await db.insert(classifiers).values([
    { classifier: "h_student_status", code: "11", name: { uz: "O'qimoqda" } },
    { classifier: "h_student_status", code: "14", name: { uz: "Akademik ta'til" } },
    { classifier: "h_student_status", code: "16", name: { uz: "Chetlatilgan" } },
  ]);
});
beforeEach(async () => {
  await db.update(syncRuns).set({ status: "failed" }).where(eq(syncRuns.status, "running"));
});

describe("students (P0 fixes)", () => {
  it("avg_gpa 0 → null (baholanmagan); poverty/terrain saved; living/geo/roommate not overwritten", async () => {
    const rows = await db.select().from(students);
    const by = new Map(rows.map((r) => [r.hemisId, r]));
    expect(by.get(9101)!.gpa).toBe(4.2);
    expect(by.get(9102)!.gpa).toBeNull();
    expect(by.get(9103)!.gpa).toBe(3.1);
    expect(by.get(9101)!.povertyLevelCode).toBe("13");
    expect(by.get(9101)!.terrainCode).toBe("11");
    // year_of_enter: HEMIS qiymati (string/raqam); yo'q bo'lsa null — kursdan taxmin qilinmaydi
    expect(by.get(9101)!.yearOfEnter).toBe(2023);
    expect(by.get(9103)!.yearOfEnter).toBe(2025);
    expect(by.get(9102)!.yearOfEnter).toBeNull();
    // Tutor API (T2) yozgan qiymat student-list sinxronida yo'qolmaydi
    await db.update(students).set({ livingStatusCode: "12", roommateCount: 2 }).where(eq(students.hemisId, 9101));
    await runSync("students", { ...manual, mode: "full", source: fakeSource(base), now });
    const [s] = await db.select().from(students).where(eq(students.hemisId, 9101));
    expect(s.livingStatusCode).toBe("12");
    expect(s.roommateCount).toBe(2);
  });
});

describe("yearOfEnter()", () => {
  it("faqat haqiqiy 4 xonali yil (1950–2100), aks holda null", () => {
    expect(yearOfEnter("2024")).toBe(2024);
    expect(yearOfEnter(2022)).toBe(2022);
    expect(yearOfEnter("2021-09-01")).toBe(2021);
    expect(yearOfEnter("")).toBeNull();
    expect(yearOfEnter(null)).toBeNull();
    expect(yearOfEnter(undefined)).toBeNull();
    expect(yearOfEnter("0")).toBeNull();
    expect(yearOfEnter(1800)).toBeNull();
    expect(yearOfEnter("abc")).toBeNull();
  });
});

describe("student_status (E6)", () => {
  it("_student_status=-1 & updated_at_from (o'quv yili boshi): real status, hemis_active=(11), no PINFL for status rows", async () => {
    const calls: string[] = [];
    const r = await runSync("student_status", { ...manual, mode: "full", source: fakeSource(base, calls), now });
    expect(r.status).toBe("success");
    const q = calls.find((c) => c.includes("student-list"))!;
    expect(q).toContain("_student_status=-1");
    // 2026-09-01 00:00 Toshkent
    expect(q).toContain(`updated_at_from=${Date.UTC(2026, 7, 31, 19) / 1000}`);
    const [expelled] = await db.select().from(students).where(eq(students.hemisId, 9102));
    expect(expelled.studentStatusCode).toBe("16");
    expect(expelled.hemisActive).toBe(false);
    expect(expelled.pinflHash).not.toBeNull(); // avvalgi xesh saqlanadi (status rejimi tegmaydi)
    const [fresh] = await db.select().from(students).where(eq(students.hemisId, 9199));
    expect(fresh.hemisActive).toBe(false);
    expect(fresh.pinflHash).toBeNull();
    // ikkinchi run — kursor bo'yicha (inkremental), idempotent
    const r2 = await runSync("student_status", { ...manual, source: fakeSource(base), now });
    expect(r2.mode).toBe("incremental");
    expect(await cnt(students)).toBe(4);
  });
});

describe("status_events (E7)", () => {
  it("only non-11 codes, current education year; idempotent; incremental created_at_from; student linked", async () => {
    const calls: string[] = [];
    const routes = {
      "student-meta-log-list": (u: URL) => {
        const code = u.searchParams.get("_student_status");
        return backendPage(
          code === "16"
            ? [{ id: 77001, _student: 9102, _education_year: "2026", _semester: "13", _level: "12", _group: "601", _payment_form: "12", _student_status: "16", _status_change_reason: "11", created_at: 1796000000 }]
            : [],
        );
      },
    };
    const r = await runSync("status_events", { ...manual, mode: "full", source: fakeSource(routes, calls), now });
    expect(r.status).toBe("success");
    const metaCalls = calls.filter((c) => c.includes("student-meta-log-list"));
    expect(metaCalls).toHaveLength(2); // 14 va 16 (11 so'ralmaydi)
    expect(metaCalls.every((c) => c.includes("_education_year=2026") && !c.includes("_student_status=11"))).toBe(true);
    const ev = await db.select().from(studentStatusEvents);
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ statusCode: "16", reasonCode: "11", groupHemisId: 601, educationYear: "2026" });
    expect(ev[0].studentId).not.toBeNull();

    const calls2: string[] = [];
    await runSync("status_events", { ...manual, source: fakeSource(routes, calls2), now });
    expect(calls2.filter((c) => c.includes("student-meta-log-list")).every((c) => c.includes("created_at_from="))).toBe(true);
    expect(await cnt(studentStatusEvents)).toBe(1);
  });

  it("endpoint missing (404) → partial with note, run does not throw", async () => {
    const r = await runSync("status_events", { ...manual, mode: "full", source: fakeSource({}), now });
    expect(r).toMatchObject({ status: "partial", note: "endpoint_unavailable" });
  });
});

describe("student_gpa (E8)", () => {
  it("current year empty → previous year; gpa 0 → null; debt_subjects; idempotent", async () => {
    const calls: string[] = [];
    const routes = {
      "student-gpa-list": (u: URL) =>
        backendPage(
          u.searchParams.get("_education_year") === "2025"
            ? [
                { id: 1, _student: 9101, educationYear: { code: "2025" }, level: { code: "12" }, gpa: 4.21, credit_sum: 60, subjects: 10, debt_subjects: 0 },
                { id: 2, _student: 9103, educationYear: { code: "2025" }, level: { code: "12" }, gpa: "2.70", credit_sum: 48, subjects: 10, debt_subjects: 2 },
                { id: 3, _student: 9102, educationYear: { code: "2025" }, level: { code: "11" }, gpa: 0, subjects: 0, debt_subjects: 0 },
              ]
            : [],
        ),
    };
    const r = await runSync("student_gpa", { ...manual, source: fakeSource(routes, calls), now });
    expect(r).toMatchObject({ status: "success", note: "years:2025" });
    expect(calls.some((c) => c.includes("_education_year=2026"))).toBe(true);
    const rows = await db.select().from(studentAcademic);
    const by = new Map(rows.map((x) => [x.studentHemisId, x]));
    expect(by.get(9101)!.gpa).toBe(4.21);
    expect(by.get(9103)!.debtSubjects).toBe(2);
    expect(by.get(9102)!.gpa).toBeNull();
    expect(rows.every((x) => x.studentId)).toBe(true);
    await runSync("student_gpa", { ...manual, source: fakeSource(routes), now });
    expect(await cnt(studentAcademic)).toBe(3);
  });
});

describe("attendance (E10 + E11)", () => {
  it("absence from `result` envelope (no PNFL/name stored) + group×day stats for backfill days; idempotent", async () => {
    const calls: string[] = [];
    const routes = {
      "student-absence-count-list": () => ({
        success: true,
        error: null,
        result: {
          items: [
            { student_id: 9101, full_name: "MAXFIY ISM", pnfl: "60000000009101", education_year: "2026-2027", semester: "13", group_id: 601, absent_sababli: 4, absent_sababsiz: 10, total_absences: 14 },
            { student_id: 9103, full_name: "MAXFIY ISM", pnfl: "60000000009103", education_year: "2026-2027", semester: "13", group_id: 602, absent_sababli: 0, absent_sababsiz: 40, total_absences: 40 },
          ],
          pagination: { totalCount: 2, pageSize: 200, pageCount: 1, page: 1 },
        },
      }),
      "attendance-stat": (u: URL) => {
        const d = u.searchParams.get("date_from")!;
        return backendPage([
          { date: d, group: { id: 601, name: "F-11" }, department: { id: 10 }, students: 25, lessons: 3, absent_on: 2, absent_off: 5, on_percent: 2.67, off_percent: 6.67, total_percent: 9.33 },
          { date: d, group: { id: 602, name: "F-12" }, department: { id: 10 }, students: 20, lessons: 2, absent_on: 0, absent_off: 4, on_percent: 0, off_percent: 10, total_percent: 10 },
        ]);
      },
    };
    const r = await runSync("attendance", { ...manual, mode: "full", source: fakeSource(routes, calls), now });
    expect(r.status).toBe("success");
    // D-73d: o'quv yili boshidan (2026-09-01) bugungacha (2026-12-11) — 102 kun (backfill)
    const DAYS = Math.round((Date.UTC(2026, 11, 11) - Date.UTC(2026, 8, 1)) / 86_400_000) + 1;
    expect(DAYS).toBe(102);
    expect(r.note).toContain(`days:${DAYS},group_days:${DAYS * 2}`);
    expect(calls.find((c) => c.includes("student-absence-count-list"))).not.toContain("education_year=");
    const stat = calls.filter((c) => c.includes("attendance-stat"));
    expect(stat).toHaveLength(DAYS);
    expect(stat.every((c) => c.includes("group_by=group"))).toBe(true);
    const abs = await db.select().from(studentAbsence);
    expect(abs).toHaveLength(2);
    expect(JSON.stringify(abs)).not.toMatch(/MAXFIY|60000000009/);
    expect(abs.find((a) => a.studentHemisId === 9103)).toMatchObject({ absentUnexcused: 40, totalAbsences: 40, semester: "13" });
    expect(await cnt(attendanceGroupDaily)).toBe(DAYS * 2);
    const [d] = await db.select().from(attendanceGroupDaily).where(and(eq(attendanceGroupDaily.groupHemisId, 601), eq(attendanceGroupDaily.day, "2026-12-11")));
    expect(d).toMatchObject({ students: 25, absentOff: 5, totalPercent: 9.33 });

    // inkremental: kursor kunidan −1 kun → 2 kun, qayta yozish (dublikat yo'q)
    const calls2: string[] = [];
    await runSync("attendance", { ...manual, source: fakeSource(routes, calls2), now });
    expect(calls2.filter((c) => c.includes("attendance-stat"))).toHaveLength(2);
    expect(await cnt(attendanceGroupDaily)).toBe(DAYS * 2);
    expect(await cnt(studentAbsence)).toBe(2);
  });

  it("dayRange is inclusive and capped", () => {
    expect(dayRange("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(dayRange("2026-01-01", "2026-12-31", 14)).toHaveLength(14);
  });
});

describe("contracts (E13)", () => {
  it("_data parsing: array of {attribute,value} and object shapes; debt derived; type code only", () => {
    expect(mapContract([{ attribute: "contract_summa", value: "12 500 000" }, { attribute: "paid_summa", value: 5000000 }, { attribute: "_contract_type", value: "001" }])).toMatchObject({
      amount: 12500000,
      paid: 5000000,
      debt: 7500000,
      type: "001",
    });
    expect(mapContract({ summa: 10, payment: 10, contract_type: { code: "002", name: "Tabaqa" } })).toMatchObject({ amount: 10, paid: 10, debt: 0, type: "002" });
    expect(flattenContractData([{ full_name: "X" }]).keys).toEqual(["full_name"]);
  });

  it("mapped → rows upserted (idempotent); unmapped → stops after page 1, only key names in note, nothing stored", async () => {
    const page = (u: URL) => Number(u.searchParams.get("page") ?? 1);
    const good = {
      "contract-list": (u: URL) =>
        backendPage(
          page(u) === 1
            ? [{ id: 501, _student: 9101, _education_year: 2026, _data: [{ attribute: "contract_summa", value: 12000000 }, { attribute: "paid_summa", value: 3000000 }, { attribute: "_contract_type", value: "001" }] }]
            : [{ id: 502, _student: 9103, _education_year: 2026, _data: { summa: 9000000, paid: 9000000, contract_type: "002" } }],
          page(u),
          2,
        ),
    };
    const r = await runSync("contracts", { ...manual, source: fakeSource(good), now });
    expect(r.status).toBe("success");
    const rows = await db.select().from(studentContracts);
    expect(rows.map((x) => [x.studentHemisId, x.amount, x.paid, x.debt, x.contractTypeCode]).sort()).toEqual([
      [9101, 12000000, 3000000, 9000000, "001"],
      [9103, 9000000, 9000000, 0, "002"],
    ]);
    await runSync("contracts", { ...manual, source: fakeSource(good), now });
    expect(await cnt(studentContracts)).toBe(2);

    const calls: string[] = [];
    const bad = {
      "contract-list": (u: URL) => backendPage([{ id: 503, _student: 9102, _education_year: 2026, _data: [{ attribute: "student_name", value: "MAXFIY" }, { attribute: "xyz", value: 1 }] }], page(u), 5),
    };
    const r2 = await runSync("contracts", { ...manual, source: fakeSource(bad, calls), now });
    expect(r2.status).toBe("partial");
    expect(r2.note).toBe("contract_fields_unmapped:student_name|xyz");
    expect(calls.filter((c) => c.includes("contract-list"))).toHaveLength(1);
    expect(await cnt(studentContracts, eq(studentContracts.hemisId, 503))).toBe(0);
  });
});

describe("tutor links — Tutor API profile groups (D-76)", () => {
  it("profile groups → tutor_groups(hemis_tutor_api) → students(source=group); removal closes links", async () => {
    const [e] = await db.insert(employees).values({ hemisId: 88001, fullName: "Tyutor Sintetik" }).returning({ id: employees.id });
    const userId = "11111111-1111-4111-8111-111111111111";
    const [t] = await db.insert(tutors).values({ employeeId: e.id, userId, active: true }).returning({ id: tutors.id });
    const r = await applyTutorProfileGroups(db, { userId, groupHemisIds: [601, 999999], now: NOW });
    expect(r).toEqual({ status: "ok", groups: 1, unknownGroups: 1 });
    const g = await db.select().from(tutorGroups).where(and(eq(tutorGroups.tutorId, t.id), isNull(tutorGroups.validTo)));
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ source: "hemis_tutor_api", educationYear: "2026-2027" });
    // 601 guruhining faol talabalari (9101; 9102 chetlatilgan → hemis_active=false)
    const linked = await db.select({ h: students.hemisId, src: tutorStudents.source }).from(tutorStudents).innerJoin(students, eq(students.id, tutorStudents.studentId)).where(and(eq(tutorStudents.tutorId, t.id), isNull(tutorStudents.validTo)));
    expect(linked).toEqual([{ h: 9101, src: "group" }]);

    await applyTutorProfileGroups(db, { userId, groupHemisIds: [], now: NOW });
    expect(await cnt(tutorGroups, and(eq(tutorGroups.tutorId, t.id), isNull(tutorGroups.validTo)))).toBe(0);
    expect(await cnt(tutorStudents, and(eq(tutorStudents.tutorId, t.id), isNull(tutorStudents.validTo)))).toBe(0);
    expect(await applyTutorProfileGroups(db, { userId: "22222222-2222-4222-8222-222222222222", groupHemisIds: [601] })).toMatchObject({ status: "tutor_not_found" });
  });
});

describe("rate limit + journal", () => {
  it("every HEMIS call of the new resources goes through hemisFetch (journaled), education year code", async () => {
    expect(educationYearCode(new Date("2026-08-31T12:00:00Z"))).toBe("2025");
    expect(educationYearCode(new Date("2026-09-01T12:00:00Z"))).toBe("2026");
    const before = await cnt(hemisRequestLog);
    const calls: string[] = [];
    await runSync("student_gpa", { ...manual, source: fakeSource({ "student-gpa-list": () => backendPage([]) }, calls), now });
    expect((await cnt(hemisRequestLog)) - before).toBe(calls.length);
  });
});
