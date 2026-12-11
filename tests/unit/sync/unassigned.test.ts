/**
 * D-117 — tyutorsiz talabalar servisi: sabablar, kesimlar yig'indisi = jami, RBAC scope (dekan — o'z fakulteti), nomlar.
 * Ma'lumotlar SINTETIK. Baza — xotiradagi PGlite (`.data/pglite` ochilmaydi).
 */
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("./_syncdb")).createSyncTestDb());

import { db } from "@/db/client";
import { classifiers, departments, groups } from "@/db/schema/org";
import { employees, tutors } from "@/db/schema/people";
import { students, tutorGroups, tutorStudents } from "@/db/schema/students";
import type { RbacContext } from "@/server/rbac";
import { countUnassigned, getUnassignedFacets, getUnassignedOverview, listUnassignedGroups, listUnassignedStudents } from "@/server/students/unassigned";

const SA: RbacContext = { userId: "00000000-0000-0000-0000-000000000001", grants: [{ role: "superadmin", scopeKind: "global", facultyId: null }], tutorId: null } as RbacContext;
let facA = "";
let facB = "";
let dean: RbacContext;

beforeAll(async () => {
  const [a, b] = await db
    .insert(departments)
    .values([
      { hemisId: 10, kind: "faculty", name: { uz: "A fakulteti" } },
      { hemisId: 20, kind: "faculty", name: { uz: "B fakulteti" } },
    ])
    .returning();
  facA = a.id;
  facB = b.id;
  dean = { userId: "00000000-0000-0000-0000-000000000002", grants: [{ role: "dean", scopeKind: "faculty", facultyId: facA }], tutorId: null } as RbacContext;
  await db.insert(classifiers).values([
    { classifier: "h_education_type", code: "11", name: { uz: "Bakalavr" } },
    { classifier: "h_education_type", code: "12", name: { uz: "Magistr" } },
    { classifier: "h_education_form", code: "11", name: { uz: "Kunduzgi" } },
    { classifier: "h_language", code: "11", name: { uz: "O'zbek" } },
    { classifier: "h_course", code: "11", name: { uz: "1-kurs" } },
  ]);
  const [g1, g2, g3, g4] = await db
    .insert(groups)
    .values([
      { hemisId: 601, name: "A-1", facultyId: facA, educationLangCode: "11" }, // tyutorsiz
      { hemisId: 602, name: "A-2", facultyId: facA }, // bitta tyutor, talaba yoyilmagan
      { hemisId: 603, name: "B-1", facultyId: facB }, // ikki tyutor — konflikt
      { hemisId: 604, name: "B-2", facultyId: facB }, // tyutor bor, talaba biriktirilgan
    ])
    .returning();
  const [e1, e2] = await db.insert(employees).values([{ hemisId: 1, fullName: "Tyutor Bir" }, { hemisId: 2, fullName: "Tyutor Ikki" }]).returning();
  const [t1, t2] = await db.insert(tutors).values([{ employeeId: e1.id, facultyId: facA }, { employeeId: e2.id, facultyId: facB }]).returning();
  await db.insert(tutorGroups).values([
    { tutorId: t1.id, groupId: g2.id, educationYear: "2026-2027", source: "manual", validFrom: "2026-09-01" },
    { tutorId: t1.id, groupId: g3.id, educationYear: "2026-2027", source: "manual", validFrom: "2026-09-01" },
    { tutorId: t2.id, groupId: g3.id, educationYear: "2026-2027", source: "manual", validFrom: "2026-09-01" },
    { tutorId: t2.id, groupId: g4.id, educationYear: "2026-2027", source: "manual", validFrom: "2026-09-01" },
  ]);
  const st = (hemisId: number, groupId: string | null, facultyId: string, extra: Partial<typeof students.$inferInsert> = {}) => ({
    hemisId,
    fullName: `Talaba ${hemisId}`,
    groupId,
    facultyId,
    educationTypeCode: "11",
    educationFormCode: "11",
    levelCode: "11",
    ...extra,
  });
  const rows = await db
    .insert(students)
    .values([
      st(1, g1.id, facA, { yearOfEnter: 2026 }),
      st(2, g1.id, facA, { educationTypeCode: "12" }),
      st(3, g2.id, facA),
      st(4, g3.id, facB),
      st(5, g4.id, facB),
      st(6, null, facB),
      st(7, g1.id, facA, { hemisActive: false }), // faol emas — hisobga kirmaydi
    ])
    .returning();
  await db.insert(tutorStudents).values({ tutorId: t2.id, studentId: rows[4].id, source: "group", validFrom: "2026-09-01" });
});

describe("tyutorsiz talabalar (D-117)", () => {
  it("overview: sabablar bo'yicha taqsimot va guruhlar", async () => {
    const o = await getUnassignedOverview(SA);
    expect(o.activeStudents).toBe(6);
    expect(o.unassigned).toBe(5);
    expect(Object.fromEntries(o.reasons.map((r) => [r.reason, r.n]))).toEqual({ group_no_tutor: 2, not_spread: 1, group_conflict: 1, no_group: 1 });
    expect(o.groupsTotal).toBe(4);
    expect(o.groupsNoTutor).toBe(1);
    expect(o.yearKnown).toBe(1);
    expect(await countUnassigned(SA)).toBe(5);
  });

  it("kesimlar: har o'lcham yig'indisi jamiga teng; NULL → 'none'; nomlar klassifikatordan", async () => {
    const { total, facets } = await getUnassignedFacets(SA, {});
    expect(total).toBe(5);
    for (const items of Object.values(facets)) expect(items.reduce((s, i) => s + i.n, 0)).toBe(5);
    expect(facets.etype.find((x) => x.value === "12")?.label).toBe("Magistr");
    expect(facets.year.find((x) => x.value === "none")?.n).toBe(4);
    expect(facets.lang.find((x) => x.value === "11")?.label).toBe("O'zbek");
  });

  it("filtrlar va ro'yxat: nomlar (kod emas), sahifalash", async () => {
    const r = await listUnassignedStudents(SA, { etype: "12" });
    expect(r.total).toBe(1);
    expect(r.rows[0].educationType).toBe("Magistr");
    expect(r.rows[0].educationForm).toBe("Kunduzgi");
    expect(r.rows[0].yearOfEnter).toBeNull();
    const y = await listUnassignedStudents(SA, { year: "2026" });
    expect(y.rows.map((x) => x.yearOfEnter)).toEqual([2026]);
    const ng = await listUnassignedStudents(SA, { reason: "no_group" });
    expect(ng.total).toBe(1);
    expect(ng.rows[0].group).toBeNull();
  });

  it("RBAC: dekan faqat o'z fakultetini ko'radi (boshqa fakultet filtri → 0)", async () => {
    const o = await getUnassignedOverview(dean);
    expect(o.unassigned).toBe(3);
    expect((await listUnassignedStudents(dean, { faculty: facB })).total).toBe(0);
    const g = await listUnassignedGroups(dean, {});
    expect(g.map((x) => x.name).sort()).toEqual(["A-1", "A-2"]);
    expect(g.find((x) => x.name === "A-1")?.unassigned).toBe(2);
  });
});
