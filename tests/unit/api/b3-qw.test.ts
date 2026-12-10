/**
 * B3 — QA topilmalari I-QW02/03/05/06 (PGlite + B1 migratsiyasi, sintetik ma'lumot, PII yo'q, HEMIS chaqirilmaydi):
 *  - QW02: akademik qarz/o'zlashtirish — oxirgi YOPILGAN o'quv yili (ochiq yil siyrak qatorlari soxta 0 bermaydi);
 *  - QW03: yagona GPA manbasi (student-gpa-list > avg_gpa) — dashboard, /students, /me, monitoring bir xil;
 *  - QW05: pasport/kartochka — yopilgan yil qarzi, ochiq yilning bo'sh qatori tarixda yo'q, davomat 0 faqat semestr sinxronlangan bo'lsa;
 *  - QW06: chetlatilgan/mobil — `tutor_students` (faqat faol) emas, hodisa guruhi orqali tyutorga bog'lanadi.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("./_db")).createTestDb());

import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { parseListQuery } from "@/server/http";
import { getMonitoringTab, getRealOverview, monitoringColumns, monitoringListOptions, pickAcademicYears } from "@/server/monitoring";
import { getMySummary } from "@/server/org";
import { getStudentPassport } from "@/server/students";
import { getStudentDetail, getStudentRegistry } from "@/server/students/registry";
import { actors, ID, seed } from "./_seed";

const S5 = "c5000000-0000-4000-8000-000000000005";
const S6 = "c6000000-0000-4000-8000-000000000006";

beforeAll(async () => {
  vi.stubGlobal("fetch", vi.fn(async () => {
    throw new Error("HEMIS chaqirilmasligi kerak");
  }));
  await seed();
  await db.execute(sql`delete from monitoring_snapshots`);
  await db.execute(sql`delete from metric_defs`);
  await db.insert(s.classifiers).values([
    { classifier: "h_student_status", code: "11", name: { uz: "O‘qimoqda" } },
    { classifier: "h_student_status", code: "12", name: { uz: "Chetlashgan" } },
    { classifier: "h_student_status", code: "13", name: { uz: "Akademik ta’til" } },
    { classifier: "h_student_status", code: "15", name: { uz: "Kursdan qolgan" } },
    { classifier: "h_student_status", code: "16", name: { uz: "Akademik mobil" } },
  ]);
  // Chetlatilgan / mobil talabalar — HEMIS'da faol emas, tutor_students da YO'Q (faqat guruh orqali bog'lanadi)
  await db.insert(s.students).values([
    { id: S5, hemisId: 1005, fullName: "Talaba Besh", groupId: ID.G1, facultyId: ID.F1, hemisActive: false, studentStatusCode: "12" },
    { id: S6, hemisId: 1006, fullName: "Talaba Olti", groupId: ID.G1, facultyId: ID.F1, hemisActive: false, studentStatusCode: "16" },
  ]);
  const now = new Date();
  await db.insert(s.studentStatusEvents).values([
    { hemisId: 501, studentHemisId: 1005, studentId: S5, educationYear: "2026", groupHemisId: 11, departmentHemisId: 1, statusCode: "12", occurredAt: now, syncedAt: now },
    { hemisId: 502, studentHemisId: 1006, studentId: S6, educationYear: "2026", groupHemisId: 11, departmentHemisId: 1, statusCode: "16", occurredAt: now, syncedAt: now },
  ]);
  // E8: 2025 — yopilgan yil (to'liq); 2026 — ochiq yil (siyrak, GPA yo'q, fan 0)
  const acad = (studentId: string, hemis: number, year: string, gpa: number | null, subjects: number, debt: number) => ({
    studentHemisId: hemis, studentId, educationYear: year, gpa, subjects, debtSubjects: debt, syncedAt: now,
  });
  await db.insert(s.studentAcademic).values([
    acad(ID.S1, 1001, "2025", 3.9, 10, 0),
    acad(ID.S2, 1002, "2025", 2.5, 10, 2),
    acad(ID.S1, 1001, "2026", null, 0, 0),
    acad(ID.S2, 1002, "2026", null, 0, 0),
    acad(ID.S3, 1003, "2026", null, 0, 0),
  ]);
  // E11: joriy semestr '11' sinxronlangan; S1 qoldirgan, S2 ro'yxatda yo'q (= 0), S3 semestri ('13') sinxronlanmagan
  await db.execute(sql`update students set semester_code = '11' where id in (${ID.S1}, ${ID.S2})`);
  await db.execute(sql`update students set semester_code = '13' where id = ${ID.S3}`);
  await db.insert(s.studentAbsence).values({ studentHemisId: 1001, studentId: ID.S1, educationYear: "2026", semester: "11", absentExcused: 2, absentUnexcused: 4, totalAbsences: 6, syncedAt: now });
});

const run = async (tab: string) => {
  const cols = await monitoringColumns(tab as never);
  return getMonitoringTab(actors.admin as never, tab, parseListQuery(new URLSearchParams(), monitoringListOptions(cols)), cols);
};
const row = (r: Awaited<ReturnType<typeof run>>, id: string) => r.items.find((x) => x.tutorId === id)!.metrics;

describe("I-QW02 — oxirgi yopilgan o'quv yili", () => {
  it("pickAcademicYears: siyrak ochiq yil o'tkazib yuboriladi", () => {
    expect(pickAcademicYears([{ year: "2026", graded: 0 }, { year: "2025", graded: 16109 }])).toEqual({ closedYear: "2025", openYear: "2026" });
    expect(pickAcademicYears([{ year: "2026", graded: 12000 }, { year: "2025", graded: 16000 }])).toEqual({ closedYear: "2026", openYear: null });
    expect(pickAcademicYears([{ year: "2026", graded: 0 }])).toEqual({ closedYear: null, openYear: "2026" });
    expect(pickAcademicYears([])).toEqual({ closedYear: null, openYear: null });
  });

  it("monitoring academic: qarz/o'zlashtirish 2025 bo'yicha; yopilgan yil qatori yo'q tyutor → semester_not_closed", async () => {
    const r = await run("academic");
    expect((r as { educationYear?: string | null }).educationYear).toBe("2025");
    const t1 = row(r, ID.T1);
    expect(t1["academic.debt"].value).toBe(1);
    expect(t1["academic.passed"].value).toBe(1);
    expect(t1["academic.passed_pct"]).toMatchObject({ value: 50, numerator: 1, denominator: 2 });
    const t2 = row(r, ID.T2);
    expect(t2["academic.debt"]).toMatchObject({ value: null, reason: "semester_not_closed" });
    expect(t2["academic.passed"]).toMatchObject({ value: null, reason: "semester_not_closed" });
  });
});

describe("I-QW03 — yagona GPA manbasi", () => {
  it("dashboard = /students = monitoring = /me (student-gpa-list ustun)", async () => {
    const o = await getRealOverview(actors.admin as never, {});
    const reg = await getStudentRegistry(actors.admin as never, {});
    // S1 3.9 (E8), S2 2.5 (E8), S3 3.0 (avg_gpa), S4 — baholanmagan
    expect(o.avgGpa).toBe(3.13);
    expect(reg.summary.avgGpa).toBe(o.avgGpa);
    expect(reg.summary.gpaNone).toBe(o.ungraded);
    expect(reg.summary.lowGpa).toBe(o.lowGpa);
    const mon = row(await run("academic"), ID.T1)["academic.gpa_avg"].value;
    const me = await getMySummary(actors.tutor as never);
    expect(mon).toBe(3.2);
    expect(me.gpa.value?.avg).toBe(mon);
    const mine = await getStudentRegistry(actors.tutor as never, { tutorId: ID.T1 });
    expect(mine.summary.avgGpa).toBe(mon);
    expect(me.gpa.value?.low).toBe(mine.summary.lowGpa);
  });
});

describe("I-QW05 — talaba pasporti/kartochkasi", () => {
  it("qarz — yopilgan yil; ochiq yilning bo'sh qatori tarixda yo'q; yopilgan yili yo'q → semester_not_closed", async () => {
    const d2 = await getStudentDetail(actors.admin as never, ID.S2);
    expect(d2).toMatchObject({ gpa: 2.5, debtSubjects: 2, debtYear: "2025", debtReason: null });
    expect(d2!.academicHistory.map((a) => a.educationYear)).toEqual(["2025"]);
    const p2 = await getStudentPassport(actors.admin as never, ID.S2);
    expect(p2.academic).toMatchObject({ value: { educationYear: "2025", debtSubjects: 2 }, reason: null });
    expect(p2.gpa).toBe(2.5);

    const d3 = await getStudentDetail(actors.admin as never, ID.S3);
    expect(d3).toMatchObject({ debtSubjects: null, debtReason: "semester_not_closed" });
    expect(d3!.academicHistory).toEqual([]);
    expect((await getStudentPassport(actors.admin as never, ID.S3)).academic).toMatchObject({ value: null, reason: "semester_not_closed" });
  });

  it("davomat: semestr sinxronlangan → haqiqiy 0; sinxronlanmagan → null + sabab", async () => {
    expect(await getStudentDetail(actors.admin as never, ID.S2)).toMatchObject({ absentExcused: 0, absentUnexcused: 0, absenceReason: null });
    expect((await getStudentPassport(actors.admin as never, ID.S2)).attendance).toMatchObject({ value: { totalAbsences: 0 }, reason: null });
    expect(await getStudentDetail(actors.admin as never, ID.S3)).toMatchObject({ absentExcused: null, absentUnexcused: null, absenceReason: "not_synced" });
    expect((await getStudentPassport(actors.admin as never, ID.S3)).attendance).toMatchObject({ value: null, reason: "not_synced" });
    expect(await getStudentDetail(actors.admin as never, ID.S1)).toMatchObject({ absentExcused: 2, absentUnexcused: 4 });
  });
});

describe("I-QW06 — holat hodisalari guruh orqali", () => {
  it("chetlatilgan va mobil talaba (tutor_students da yo'q) tyutorga guruh orqali tushadi", async () => {
    const r = await run("status");
    const t1 = row(r, ID.T1);
    expect(t1["status.expelled"].value).toBe(1);
    expect(t1["status.mobility"].value).toBe(1);
    expect(t1["status.academic_leave"].value).toBe(0);
    expect(t1["status.dropped"].value).toBe(0);
    expect(t1["status.disciplinary"]).toMatchObject({ value: null, reason: "hemis_field_absent" });
    expect(row(r, ID.T2)["status.expelled"].value).toBe(0);
  });
});
