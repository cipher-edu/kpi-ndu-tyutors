/**
 * D-130 · Kontrakt qarzdorligi: agregat (jami / fakultet / kurs×ta'lim turi / matritsa), JAMI = qatorlar yig'indisi,
 * RBAC scope (superadmin, dekan — o'z fakulteti, tyutor — dashboard'da yo'q, hisobotda yopiq), yil filtri, bo'sh holat,
 * reyestr `contract=debt` filtri bilan moslik, "Kontrakt qarzdorligi" hisoboti. PGlite + haqiqiy migratsiya, sintetik seed.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("../api/_db")).createTestDb());

import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { clearContractDebtCache, eduYearLabel, getContractDebt, sumRows, toAgg } from "@/server/finance/contract-debt";
import { parseReportParams, previewReport, reportAllowed } from "@/server/reports";
import { getStudentRegistry } from "@/server/students/registry";
import { actors, ID, seed } from "../api/_seed";

const A = (x: unknown) => x as never;
const P = parseReportParams({}, new Date("2026-12-11T10:00:00Z"));

beforeAll(async () => {
  await seed();
  await db
    .insert(s.classifiers)
    .values([
      { classifier: "h_course", code: "11", name: { uz: "1-kurs" } },
      { classifier: "h_course", code: "12", name: { uz: "2-kurs" } },
      { classifier: "h_education_type", code: "11", name: { uz: "Bakalavr" } },
      { classifier: "h_education_type", code: "12", name: { uz: "Magistr" } },
    ])
    .onConflictDoNothing();
  // S1, S2, S4 — F1; S3 — F2. S4 — magistr 1-kurs.
  await db.execute(sql`update students set level_code = '11', education_type_code = '11' where id in (${ID.S1}, ${ID.S3})`);
  await db.execute(sql`update students set level_code = '12', education_type_code = '11' where id = ${ID.S2}`);
  await db.execute(sql`update students set level_code = '11', education_type_code = '12' where id = ${ID.S4}`);
});

describe("sof yordamchilar", () => {
  it("toAgg: foizlar, ulush, to'lov % pastga yaxlitlanadi", () => {
    const a = toAgg({ students: 3, debtors: 2, amount: 3000, paid: 2999.9, debt: 0.1 }, 10);
    expect(a.paidPct).toBe(99.9);
    expect(a.debtorPct).toBe(66.7);
    expect(toAgg({ students: 0, debtors: 0, amount: 0, paid: 0, debt: 0 }, 0)).toMatchObject({ paidPct: null, share: null, debtorPct: null });
  });
  it("sumRows: JAMI = qatorlar yig'indisi", () => {
    const r = sumRows([toAgg({ students: 1, debtors: 1, amount: 100, paid: 40, debt: 60 }, 80), toAgg({ students: 2, debtors: 1, amount: 200, paid: 180, debt: 20 }, 80)], 80);
    expect(r).toMatchObject({ students: 3, debtors: 2, amount: 300, paid: 220, debt: 80, share: 100, paidPct: 73.3 });
  });
  it("o'quv yili nomi", () => expect(eduYearLabel("2026")).toBe("2026-2027"));
});

describe("agregat", () => {
  it("ma'lumot yo'q → null (\"Kontrakt ma'lumoti sinxronlanmagan\")", async () => {
    clearContractDebtCache();
    expect(await getContractDebt(A(actors.superadmin), "dashboard.read")).toBeNull();
  });

  it("superadmin: jami, fakultet/kurs kesimi, JAMI mosligi, matritsa", async () => {
    const now = new Date();
    await db.insert(s.studentContracts).values([
      // S1: ikki shartnoma (yig'iladi) — 10 000 000, to'langan 4 000 000 → qarz 6 000 000
      { hemisId: 1, studentHemisId: 1001, studentId: ID.S1, educationYear: "2026", amount: 6_000_000, paid: 4_000_000, syncedAt: now },
      { hemisId: 2, studentHemisId: 1001, studentId: ID.S1, educationYear: "2026", amount: 4_000_000, paid: 0, syncedAt: now },
      // S2: to'liq to'langan
      { hemisId: 3, studentHemisId: 1002, studentId: ID.S2, educationYear: "2026", amount: 8_000_000, paid: 8_000_000, syncedAt: now },
      // S3 (F2): qarz 9 000 000
      { hemisId: 4, studentHemisId: 1003, studentId: ID.S3, educationYear: "2026", amount: 9_000_000, paid: 0, syncedAt: now },
      // S4 (F1, magistr): qarz 1 000 000
      { hemisId: 5, studentHemisId: 1004, studentId: ID.S4, educationYear: "2026", amount: 12_000_000, paid: 11_000_000, syncedAt: now },
      // o'tgan yil — joriy hisobga kirmaydi
      { hemisId: 6, studentHemisId: 1003, studentId: ID.S3, educationYear: "2025", amount: 7_000_000, paid: 7_000_000, syncedAt: now },
    ]);
    clearContractDebtCache();
    const d = (await getContractDebt(A(actors.superadmin), "dashboard.read"))!;
    expect(d.year).toBe("2026");
    expect(d.yearLabel).toBe("2026-2027");
    expect(d.years.map((y) => y.value)).toEqual(["2026", "2025"]);
    expect(d.total).toMatchObject({ students: 4, debtors: 3, amount: 39_000_000, paid: 23_000_000, debt: 16_000_000, share: 100, debtorPct: 75 });
    expect(d.total.paidPct).toBe(58.9);
    // fakultetlar — qarz kamayish tartibida, nomlar bilan
    expect(d.faculties.map((f) => [f.name, f.debt, f.debtors, f.share])).toEqual([
      ["Tarix fakulteti", 9_000_000, 1, 56.3],
      ["Fizika fakulteti", 7_000_000, 2, 43.8],
    ]);
    // kurslar: ta'lim turi bir nechta → nomda ko'rsatiladi
    expect(d.courses.map((c) => [c.name, c.students, c.debt])).toEqual([
      ["Bakalavr · 1-kurs", 2, 15_000_000],
      ["Bakalavr · 2-kurs", 1, 0],
      ["Magistr · 1-kurs", 1, 1_000_000],
    ]);
    // JAMI qatorlari = umumiy jami
    for (const rows of [d.faculties, d.courses]) expect(sumRows(rows, d.total.debt)).toEqual(d.total);
    // matritsa: fakultet × kurs
    expect(d.matrix.find((c) => c.facultyId === ID.F1 && c.courseKey === "11:11")).toMatchObject({ debt: 6_000_000, debtors: 1, students: 1 });
    expect(d.matrix.reduce((a, c) => a + c.debt, 0)).toBe(d.total.debt);
  });

  it("yil filtri va faol bo'lmagan talaba chiqariladi", async () => {
    clearContractDebtCache();
    const old = (await getContractDebt(A(actors.superadmin), "dashboard.read", { year: "2025" }))!;
    expect(old.total).toMatchObject({ students: 1, debt: 0, paidPct: 100 });
    await db.execute(sql`update students set hemis_active = false where id = ${ID.S3}`);
    clearContractDebtCache();
    expect((await getContractDebt(A(actors.superadmin), "dashboard.read"))!.total.debt).toBe(7_000_000);
    await db.execute(sql`update students set hemis_active = true where id = ${ID.S3}`);
    clearContractDebtCache();
  });

  it("dekan — faqat o'z fakulteti (fakultet filtri bilan ham begonasi ko'rinmaydi)", async () => {
    const d = (await getContractDebt(A(actors.dean), "dashboard.read"))!;
    expect(d.faculties.map((f) => f.facultyId)).toEqual([ID.F1]);
    expect(d.total).toMatchObject({ students: 3, debtors: 2, debt: 7_000_000 });
    expect(d.courses.map((c) => c.name)).toEqual(["Bakalavr · 1-kurs", "Bakalavr · 2-kurs", "Magistr · 1-kurs"]);
    const other = (await getContractDebt(A(actors.dean), "dashboard.read", { facultyId: ID.F2 }))!;
    expect(other.total.students).toBe(0);
  });

  it("tyutor — dashboard ruxsati yo'q; hisobot scope'ida faqat o'z talabalari", async () => {
    await expect(getContractDebt(A(actors.tutor), "dashboard.read")).rejects.toThrow();
    const d = (await getContractDebt(A(actors.tutor), "reports.export"))!;
    expect(d.total).toMatchObject({ students: 2, debt: 6_000_000 });
  });

  it("60 s kesh: takroriy so'rov keshdan (yangi qator darhol ko'rinmaydi), tozalangach yangilanadi", async () => {
    clearContractDebtCache();
    const a = (await getContractDebt(A(actors.superadmin), "dashboard.read"))!;
    await db.insert(s.studentContracts).values({ hemisId: 7, studentHemisId: 1002, studentId: ID.S2, educationYear: "2026", amount: 1_000_000, paid: 0, syncedAt: new Date() });
    expect((await getContractDebt(A(actors.superadmin), "dashboard.read"))!.total.debt).toBe(a.total.debt);
    clearContractDebtCache();
    expect((await getContractDebt(A(actors.superadmin), "dashboard.read"))!.total.debt).toBe(a.total.debt + 1_000_000);
    await db.execute(sql`delete from student_contracts where hemis_id = 7`);
    clearContractDebtCache();
  });
});

describe("reyestr va hisobot", () => {
  it("/students contract=debt — agregat bilan bir xil son va summa", async () => {
    const r = await getStudentRegistry(A(actors.superadmin), { contract: "debt", contractYear: "2026" });
    expect(r.summary.total).toBe(3);
    expect(r.summary.contractDebtSum).toBe(16_000_000);
    const mag = await getStudentRegistry(A(actors.superadmin), { contract: "debt", course: "11", etype: "12" });
    expect(mag.rows.map((x) => x.id)).toEqual([ID.S4]);
    const dean = await getStudentRegistry(A(actors.dean), { contract: "debt", facultyId: ID.F2 });
    expect(dean.summary.total).toBe(0);
  });

  it("\"Kontrakt qarzdorligi\" hisoboti: fakultet + kurs qatorlari va JAMI; tyutorga yopiq", async () => {
    expect(reportAllowed(A(actors.tutor), "contract_debt")).toBe(false);
    expect(reportAllowed(A(actors.dean), "contract_debt")).toBe(true);
    const pre = await previewReport(A(actors.admin), "contract_debt", P);
    expect(pre.availability).toBeNull();
    const totals = pre.rows.filter((r) => r.name === "JAMI");
    expect(totals).toHaveLength(2);
    for (const t of totals) expect(t).toMatchObject({ debt: 16_000_000, students: 4 });
    expect(pre.rows.map((r) => r.name)).toContain("Magistr · 1-kurs");
    const dean = await previewReport(A(actors.dean), "contract_debt", P);
    expect(dean.rows.filter((r) => r.section === "Fakultet").map((r) => r.name)).toEqual(["Fizika fakulteti", "JAMI"]);
    expect(parseReportParams({ cyear: "2025" }).contractYear).toBe("2025");
    expect(() => parseReportParams({ cyear: "x" })).toThrow();
  });
});
