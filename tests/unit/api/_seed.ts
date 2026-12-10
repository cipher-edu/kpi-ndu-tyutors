/** Sintetik seed: 2 fakultet, 2 tyutor, 4 talaba, monitoring snapshotlari, foydalanuvchilar. */
import type { RbacContext } from "@/server/rbac";
import { db } from "@/db/client";
import * as s from "@/db/schema";

export const ID = {
  F1: "f1000000-0000-4000-8000-000000000001",
  F2: "f2000000-0000-4000-8000-000000000002",
  G1: "a1000000-0000-4000-8000-000000000001",
  G2: "a2000000-0000-4000-8000-000000000002",
  E1: "e1000000-0000-4000-8000-000000000001",
  E2: "e2000000-0000-4000-8000-000000000002",
  T1: "b1000000-0000-4000-8000-000000000001",
  T2: "b2000000-0000-4000-8000-000000000002",
  S1: "c1000000-0000-4000-8000-000000000001",
  S2: "c2000000-0000-4000-8000-000000000002",
  S3: "c3000000-0000-4000-8000-000000000003",
  S4: "c4000000-0000-4000-8000-000000000004",
  U_ADMIN: "d0000000-0000-4000-8000-000000000001",
  U_DEAN: "d0000000-0000-4000-8000-000000000002",
  U_T1: "d0000000-0000-4000-8000-000000000003",
  U_SUPER: "d0000000-0000-4000-8000-000000000004",
  U_LEAD: "d0000000-0000-4000-8000-000000000005",
};

export const actors = {
  admin: { userId: ID.U_ADMIN, tutorId: null, grants: [{ role: "admin", scopeKind: "global", facultyId: null }], user: { name: "Admin" } },
  superadmin: { userId: ID.U_SUPER, tutorId: null, grants: [{ role: "superadmin", scopeKind: "global", facultyId: null }] },
  dean: { userId: ID.U_DEAN, tutorId: null, grants: [{ role: "dean", scopeKind: "faculty", facultyId: ID.F1 }] },
  leadership: { userId: ID.U_LEAD, tutorId: null, grants: [{ role: "leadership", scopeKind: "global", facultyId: null }] },
  tutor: { userId: ID.U_T1, tutorId: ID.T1, grants: [{ role: "tutor", scopeKind: "self", facultyId: null }] },
} satisfies Record<string, RbacContext & { user?: { name: string } }>;

export async function seed() {
  await db.insert(s.departments).values([
    { id: ID.F1, hemisId: 1, kind: "faculty", name: { uz: "Fizika fakulteti" } },
    { id: ID.F2, hemisId: 2, kind: "faculty", name: { uz: "Tarix fakulteti" } },
  ]);
  await db.insert(s.groups).values([
    { id: ID.G1, hemisId: 11, facultyId: ID.F1, name: "FZ-101" },
    { id: ID.G2, hemisId: 12, facultyId: ID.F2, name: "TR-201" },
  ]);
  await db.insert(s.employees).values([
    { id: ID.E1, hemisId: 101, fullName: "Aliyev Tyutor" },
    { id: ID.E2, hemisId: 102, fullName: "Valiyeva Tyutor" },
  ]);
  await db.insert(s.users).values([
    { id: ID.U_ADMIN, login: "admin", name: "Admin", status: "active" },
    { id: ID.U_DEAN, login: "dean", name: "Dekan", status: "active" },
    { id: ID.U_T1, login: "tutor01", name: "Aliyev Tyutor", status: "active", employeeId: ID.E1 },
    { id: ID.U_SUPER, login: "root", name: "Root", status: "active" },
    { id: ID.U_LEAD, login: "lead", name: "Rahbar", status: "active" },
  ]);
  await db.insert(s.userRoles).values([
    { userId: ID.U_ADMIN, role: "admin", scopeKind: "global" },
    { userId: ID.U_DEAN, role: "dean", scopeKind: "faculty", facultyId: ID.F1 },
    { userId: ID.U_T1, role: "tutor", scopeKind: "self", source: "hemis_tutor" },
    { userId: ID.U_SUPER, role: "superadmin", scopeKind: "global", source: "seed" },
  ]);
  await db.insert(s.tutors).values([
    { id: ID.T1, employeeId: ID.E1, userId: ID.U_T1, facultyId: ID.F1, normMin: 2, normMax: 3 },
    { id: ID.T2, employeeId: ID.E2, facultyId: ID.F2 },
  ]);
  await db.insert(s.students).values([
    { id: ID.S1, hemisId: 1001, fullName: "Talaba Bir", genderCode: "11", groupId: ID.G1, facultyId: ID.F1, gpa: 3.8, livingStatusCode: "rent", phoneEnc: null },
    { id: ID.S2, hemisId: 1002, fullName: "Talaba Ikki", genderCode: "12", groupId: ID.G1, facultyId: ID.F1, gpa: 2.1, livingStatusCode: "dorm" },
    { id: ID.S3, hemisId: 1003, fullName: "Talaba Uch", genderCode: "12", groupId: ID.G2, facultyId: ID.F2, gpa: 3.0 },
    { id: ID.S4, hemisId: 1004, fullName: "Talaba To'rt", genderCode: "11", groupId: ID.G1, facultyId: ID.F1, gpa: null },
  ]);
  await db.insert(s.tutorStudents).values([
    { tutorId: ID.T1, studentId: ID.S1, source: "group", validFrom: "2026-09-01" },
    { tutorId: ID.T1, studentId: ID.S2, source: "group", validFrom: "2026-09-01" },
    { tutorId: ID.T2, studentId: ID.S3, source: "group", validFrom: "2026-09-01" },
  ]);
  await db.insert(s.tutorGroups).values([{ tutorId: ID.T1, groupId: ID.G1, educationYear: "2026-2027", source: "hemis_tutor_api", validFrom: "2026-09-01" }]);
  await db.insert(s.studentRiskScores).values([{ studentId: ID.S2, score: 70, level: "high", critical: true, reasons: ["gpa_low", "attendance_low"] }]);
  await db.insert(s.metricDefs).values([
    { key: "visits.coverage_pct", name: { uz: "Qamrov" }, unit: "pct", tab: "visits" },
    { key: "visits.monthly", name: { uz: "Oylik tashrif" }, unit: "count", tab: "visits" },
    { key: "students.total", name: { uz: "Jami" }, unit: "count", tab: "students" },
  ]);
  await db.insert(s.monitoringSnapshots).values([
    { snapshotDate: "2026-12-08", scopeType: "tutor", scopeId: ID.T1, metric: "visits.coverage_pct", value: 10 },
    { snapshotDate: "2026-12-09", scopeType: "tutor", scopeId: ID.T1, metric: "visits.coverage_pct", value: 50, numerator: 1, denominator: 2 },
    { snapshotDate: "2026-12-09", scopeType: "tutor", scopeId: ID.T2, metric: "visits.coverage_pct", value: 0, numerator: 0, denominator: 1 },
    { snapshotDate: "2026-12-09", scopeType: "tutor", scopeId: ID.T2, metric: "visits.monthly", value: 4 },
    { snapshotDate: "2026-12-09", scopeType: "university", scopeId: null, metric: "visits.coverage_pct", value: 33.3 },
  ]);
}
