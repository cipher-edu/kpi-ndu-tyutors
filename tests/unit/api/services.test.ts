/**
 * B3 Sprint 1 servislari — PGlite + B1 migratsiyasi: scope (404), RBAC (403), optimistik qulf (409), audit, PII.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("./_db")).createTestDb());

import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { auditLog, sessions, students, userRoles, visits } from "@/db/schema";
import { parseListQuery } from "@/server/http";
import { seal } from "@/server/security/secret-box";
import { addUserRole, createUser, getTutor, getUser, listTutorGroups, listTutors, listUsers, patchTutor, patchUser, removeUserRole, assignTutorGroup, TUTOR_LIST_OPTIONS, USER_LIST_OPTIONS } from "@/server/org";
import { getStudent, getStudentContact, listStudents, putStudentProfileExt, STUDENT_LIST_OPTIONS } from "@/server/students";
import { assignableStudents, createVisit, CreateVisitInput, deleteVisit, listVisits, notVisitedStudents, patchVisit, VISIT_LIST_OPTIONS, visitsByTutor, VISITS_BY_TUTOR_OPTIONS } from "@/server/visits";
import { getDashboardOverview, getMonitoringTab, getRiskRules, getTutorMonitoring, monitoringColumns, monitoringListOptions } from "@/server/monitoring";
import { actors, ID, seed } from "./_seed";

const q = (opts: Parameters<typeof parseListQuery>[1], params: Record<string, string> = {}) => parseListQuery(new URLSearchParams(params), opts);
const WINDOW = { from: new Date("2026-09-01T00:00:00+05:00"), to: new Date("2027-08-31T00:00:00+05:00") };

beforeAll(async () => {
  vi.stubEnv("SECRET_BOX_KEY", "test-only-fake-key-0123456789abcdefghij");
  await seed();
});
afterAll(() => vi.unstubAllEnvs());

const auditCount = async (action: string) => (await db.select().from(auditLog).where(eq(auditLog.action, action))).length;

describe("tutors", () => {
  it("scope: admin hammasi, dekan o'z fakulteti, tyutor faqat o'zi; yuklama holati", async () => {
    expect((await listTutors(actors.admin, q(TUTOR_LIST_OPTIONS))).total).toBe(2);
    const dean = await listTutors(actors.dean, q(TUTOR_LIST_OPTIONS));
    expect(dean.items.map((t) => t.id)).toEqual([ID.T1]);
    expect(dean.items[0]).toMatchObject({ studentCount: 2, groupCount: 1, load: "ok", facultyName: "Fizika fakulteti" });
    expect((await listTutors(actors.tutor, q(TUTOR_LIST_OPTIONS))).items.map((t) => t.id)).toEqual([ID.T1]);
    const sorted = await listTutors(actors.admin, q(TUTOR_LIST_OPTIONS, { sort: "-studentCount" }));
    expect(sorted.items[0].id).toBe(ID.T1);
    expect((await listTutors(actors.admin, q(TUTOR_LIST_OPTIONS, { "filter[load]": "under" }))).items.map((t) => t.id)).toEqual([ID.T2]);
  });
  it("scope tashqarisi va noto'g'ri id → 404", async () => {
    await expect(getTutor(actors.dean, ID.T2)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(getTutor(actors.tutor, ID.T2)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(getTutor(actors.admin, "x")).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await listTutorGroups(actors.tutor, ID.T1)).map((g) => g.name)).toEqual(["FZ-101"]);
  });
  it("PATCH: tutors.manage, eskirgan updatedAt → 409, audit", async () => {
    const cur = await getTutor(actors.admin, ID.T2);
    await expect(patchTutor(actors.dean, ID.T2, { updatedAt: cur.updatedAt, normMax: 160 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(patchTutor(actors.admin, ID.T2, { updatedAt: "2020-01-01T00:00:00Z", normMax: 160 })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(patchTutor(actors.admin, ID.T2, { updatedAt: cur.updatedAt, normMin: 200 })).rejects.toMatchObject({ code: "VALIDATION" });
    const next = await patchTutor(actors.admin, ID.T2, { updatedAt: cur.updatedAt, normMax: 160, kpiParticipant: false });
    expect(next).toMatchObject({ normMax: 160, kpiParticipant: false });
    await expect(patchTutor(actors.admin, ID.T2, { updatedAt: cur.updatedAt, normMax: 170 })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await auditCount("tutor.update")).toBe(1);
  });
  it("qo'lda guruh biriktirish: takror → 409", async () => {
    await assignTutorGroup(actors.admin, ID.T2, { groupId: ID.G2, educationYear: "2026-2027" });
    await expect(assignTutorGroup(actors.admin, ID.T2, { groupId: ID.G2, educationYear: "2026-2027" })).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("students", () => {
  it("scope va filtrlar", async () => {
    expect((await listStudents(actors.dean, q(STUDENT_LIST_OPTIONS))).items.map((s) => s.fullName)).toEqual(["Talaba Bir", "Talaba Ikki", "Talaba To'rt"]);
    expect((await listStudents(actors.tutor, q(STUDENT_LIST_OPTIONS))).total).toBe(2);
    expect((await listStudents(actors.admin, q(STUDENT_LIST_OPTIONS, { "filter[risk]": "critical" }))).items.map((s) => s.id)).toEqual([ID.S2]);
    expect((await listStudents(actors.admin, q(STUDENT_LIST_OPTIONS, { "filter[tutorId]": ID.T2 }))).items.map((s) => s.id)).toEqual([ID.S3]);
    const byGpa = await listStudents(actors.admin, q(STUDENT_LIST_OPTIONS, { sort: "-gpa" }));
    expect(byGpa.items.map((s) => s.gpa)).toEqual([3.8, 3, 2.1, null]);
    expect((await listStudents(actors.admin, q(STUDENT_LIST_OPTIONS, { q: "uch" }))).total).toBe(1);
    await expect(listStudents(actors.admin, q(STUDENT_LIST_OPTIONS, { "filter[groupId]": "bad" }))).rejects.toMatchObject({ code: "VALIDATION" });
  });
  it("karta: scope tashqarisi 404; kontaktlar kartada yo'q", async () => {
    await expect(getStudent(actors.dean, ID.S3)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(getStudent(actors.tutor, ID.S4)).rejects.toMatchObject({ code: "NOT_FOUND" });
    const s = await getStudent(actors.tutor, ID.S2);
    expect(s).toMatchObject({ tutor: { id: ID.T1 }, risk: { level: "high", critical: true } });
    expect(JSON.stringify(s)).not.toMatch(/phone|address/i);
  });
  it("kontakt: read_sensitive + audit, shifr ochiladi; rahbariyatga 403", async () => {
    await db.update(students).set({ phoneEnc: seal("+998 90 000 00 00", "students.phone_enc") }).where(eq(students.id, ID.S1));
    await expect(getStudentContact(actors.leadership, ID.S1)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const c = await getStudentContact(actors.dean, ID.S1, { requestId: "req-1" });
    expect(c).toMatchObject({ phone: "+998 90 000 00 00", parentPhone: null });
    const [a] = await db.select().from(auditLog).where(eq(auditLog.action, "student.contact.view"));
    expect(a).toMatchObject({ entityId: ID.S1, actorUserId: ID.U_DEAN, requestId: "req-1", facultyId: ID.F1 });
    expect(JSON.stringify(a)).not.toContain("998");
  });
  it("profile-ext: tyutor o'z talabasiga; qulf 409; begona → 404", async () => {
    const r = await putStudentProfileExt(actors.tutor, ID.S1, { updatedAt: null, housing: "rent_contract", gifted: true });
    expect(r).toMatchObject({ housing: "rent_contract", gifted: true });
    await expect(putStudentProfileExt(actors.tutor, ID.S1, { updatedAt: null, gifted: false })).rejects.toMatchObject({ code: "CONFLICT" });
    const r2 = await putStudentProfileExt(actors.tutor, ID.S1, { updatedAt: r.updatedAt, gifted: false });
    expect(r2.gifted).toBe(false);
    await expect(putStudentProfileExt(actors.tutor, ID.S3, { updatedAt: null })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(putStudentProfileExt(actors.dean, ID.S1, { updatedAt: null })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("visits", () => {
  const now = new Date("2026-12-10T12:00:00+05:00");
  let visitId: string;
  it("yaratish: faqat tyutor, faqat o'z talabasi, sana chegaralari", async () => {
    const input = { studentId: ID.S1, visitedAt: "2026-12-10T10:00:00+05:00", kind: "rent" as const, geo: { lat: 41.3, lng: 69.2, accuracyM: 15, takenAt: "2026-12-10T11:59:30+05:00" }, note: "Hammasi joyida" };
    await expect(createVisit(actors.admin, input, {}, now)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(createVisit(actors.tutor, { ...input, studentId: ID.S3 }, {}, now)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(createVisit(actors.tutor, { ...input, visitedAt: "2026-12-11T10:00:00+05:00" }, {}, now)).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(createVisit(actors.tutor, { ...input, visitedAt: "2026-10-01T10:00:00+05:00" }, {}, now)).rejects.toMatchObject({ code: "VALIDATION" });
    const v = await createVisit(actors.tutor, input, {}, now);
    expect(v).toMatchObject({ tutorId: ID.T1, studentId: ID.S1, kind: "rent", geo: { lat: 41.3, lng: 69.2 }, version: 1 });
    visitId = v.id;
  });
  it("forma (I-QZ04): biriktirilgan talabalar nomi va oxirgi tashrif; izoh limiti 1000 (D-94)", async () => {
    const list = await assignableStudents(actors.tutor);
    expect(list.map((x) => x.id)).toContain(ID.S1);
    expect(list.map((x) => x.id)).not.toContain(ID.S3);
    expect(list.find((x) => x.id === ID.S1)).toMatchObject({ fullName: expect.any(String), lastVisitAt: expect.any(String) });
    await expect(assignableStudents(actors.admin)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const base = { studentId: ID.S1, visitedAt: "2026-12-10T10:00:00+05:00", kind: "home" };
    expect(CreateVisitInput.safeParse({ ...base, note: "x".repeat(1000) }).success).toBe(true);
    expect(CreateVisitInput.safeParse({ ...base, note: "x".repeat(1001) }).success).toBe(false);
  });
  it("ro'yxat scope, by-tutor qamrov, tashrif etilmaganlar", async () => {
    expect((await listVisits(actors.dean, q(VISIT_LIST_OPTIONS), WINDOW)).total).toBe(1);
    expect((await listVisits(actors.tutor, q(VISIT_LIST_OPTIONS), WINDOW)).total).toBe(1);
    const other = { ...actors.dean, grants: [{ role: "dean" as const, scopeKind: "faculty" as const, facultyId: ID.F2 }] };
    expect((await listVisits(other, q(VISIT_LIST_OPTIONS), WINDOW)).total).toBe(0);
    const bt = await visitsByTutor(actors.admin, q(VISITS_BY_TUTOR_OPTIONS, { sort: "-coveragePct" }), WINDOW);
    expect(bt.items[0]).toMatchObject({ tutorId: ID.T1, students: 2, visits: 1, visitedStudents: 1, notVisited: 1, coveragePct: 50 });
    expect((await notVisitedStudents(actors.tutor, ID.T1, WINDOW)).map((s) => s.id)).toEqual([ID.S2]);
    await expect(notVisitedStudents(actors.dean, ID.T2, WINDOW)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await listStudents(actors.tutor, q(STUDENT_LIST_OPTIONS, { "filter[notVisited]": "true" }), now)).items.map((s) => s.id)).toEqual([ID.S2]);
  });
  it("tahrir: version, 24 soat, faqat muallif", async () => {
    await expect(patchVisit(actors.tutor, visitId, { version: 0, note: "x" }, {}, now)).rejects.toMatchObject({ code: "CONFLICT" });
    const v = await patchVisit(actors.tutor, visitId, { version: 1, note: "Yangilandi" }, {}, now);
    expect(v).toMatchObject({ note: "Yangilandi", version: 2 });
    const other = { ...actors.tutor, tutorId: ID.T2, userId: ID.U_LEAD };
    await expect(patchVisit(other, visitId, { version: 2, note: "x" }, {}, now)).rejects.toMatchObject({ code: "NOT_FOUND" });
    const later = new Date(Date.now() + 25 * 3600_000);
    await expect(patchVisit(actors.tutor, visitId, { version: 2, note: "x" }, {}, later)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(deleteVisit(actors.tutor, visitId, undefined, "Xato kiritilgan", {}, now)).rejects.toMatchObject({ code: "VALIDATION" });
    // D-94: sabab majburiy
    await expect(deleteVisit(actors.tutor, visitId, 2, "", {}, now)).rejects.toMatchObject({ code: "VALIDATION", fields: { reason: expect.any(String) } });
    await deleteVisit(actors.tutor, visitId, 2, "Xato talabaga kiritilgan", {}, now);
    const [row] = await db.select().from(visits).where(eq(visits.id, visitId));
    expect(row.deletedAt).not.toBeNull();
    expect(row.deletedReason).toBe("Xato talabaga kiritilgan");
    expect((await listVisits(actors.admin, q(VISIT_LIST_OPTIONS), WINDOW)).total).toBe(0);
    expect(await auditCount("visit.delete")).toBe(1);
  });
});

describe("monitoring va dashboard (faqat snapshot)", () => {
  it("tab: ustunlar metric_defs dan, oxirgi sana, scope, saralash", async () => {
    const cols = await monitoringColumns("visits");
    expect(cols.map((c) => c.key)).toEqual(["visits.coverage_pct", "visits.monthly"]);
    const r = await getMonitoringTab(actors.admin, "visits", q(monitoringListOptions(cols), { sort: "-visits.coverage_pct" }), cols);
    expect(r.asOf).toBe("2026-12-09");
    expect(r.items.map((x) => [x.tutorId, x.metrics["visits.coverage_pct"].value])).toEqual([[ID.T1, 50], [ID.T2, 0]]);
    expect(r.items[0].metrics["visits.monthly"].value).toBeNull();
    expect(r.totals["visits.coverage_pct"].value).toBe(33.3);
    const d = await getMonitoringTab(actors.dean, "visits", q(monitoringListOptions(cols)), cols);
    expect(d.items.map((x) => x.tutorId)).toEqual([ID.T1]);
    expect(d.totals).toEqual({});
    await expect(getMonitoringTab(actors.tutor, "visits", q(monitoringListOptions(cols)))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(getMonitoringTab(actors.admin, "nope", q(monitoringListOptions(cols)))).rejects.toMatchObject({ code: "NOT_FOUND" });
    // metric_defs da tab yo'q → B1 seed ustunlari; snapshot yo'q → jonli hisob; Tutor API ulanmagan → ustun sababi (D-62d)
    const empty = await getMonitoringTab(actors.admin, "tasks", q(monitoringListOptions([])));
    expect(empty).toMatchObject({ asOf: null, total: 2, source: "live" });
    expect(empty.columns.map((c) => [c.key, c.reason])).toEqual([
      ["tasks.done", "tutor_api_not_connected"],
      ["tasks.total", "tutor_api_not_connected"],
      ["tasks.undone", "tutor_api_not_connected"],
    ]);
    expect(empty.items[0].metrics["tasks.total"]).toMatchObject({ value: null, reason: "tutor_api_not_connected" });
  });
  it("tyutor vaqt qatori", async () => {
    const r = await getTutorMonitoring(actors.tutor, ID.T1, 366);
    expect(r.series[0].points.map((p) => p.value)).toEqual([10, 50]);
    await expect(getTutorMonitoring(actors.tutor, ID.T2, 30)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("overview: global va fakultet", async () => {
    const a = await getDashboardOverview(actors.admin, new Date("2026-12-10T12:00:00+05:00"));
    expect(a.students).toMatchObject({ total: 4, lowGpa: 1 });
    expect(a.students.avgGpa).toBeCloseTo(2.97, 2);
    expect(a.risk).toMatchObject({ high: 1, critical: 1 });
    expect(a.tutors).toMatchObject({ total: 2 });
    expect(a.visits).toMatchObject({ assignedStudents: 3, visitedStudents: 0 });
    const d = await getDashboardOverview(actors.dean);
    expect(d.students.total).toBe(3);
    expect(d.students.byFaculty).toEqual([{ facultyId: ID.F1, name: "Fizika fakulteti", count: 3 }]);
    expect(d.tutors.total).toBe(1);
    // I-QX01: fakultet filtri admin uchun ham talaba/tashrif/tyutor agregatlarini toraytiradi (dekan scope'i bilan bir xil).
    const af = await getDashboardOverview(actors.admin, new Date(), { facultyId: ID.F1 });
    expect(af.students.total).toBe(3);
    expect(af.tutors.total).toBe(1);
    expect(af.visits).toEqual(d.visits);
    await expect(getDashboardOverview(actors.tutor)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("risk-rules: zones hammaga, rules faqat admin", async () => {
    expect(await getRiskRules(actors.tutor)).toEqual({ zones: expect.objectContaining({ coverage: { green: 80, yellow: 50 } }) });
    expect(await getRiskRules(actors.admin)).toHaveProperty("rules");
  });
});

describe("users/roles", () => {
  let uid: string;
  it("yaratish, ro'yxat, dekan scope'i", async () => {
    await expect(createUser(actors.dean, { login: "x1", name: "X Bir", status: "active" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const u = await createUser(actors.admin, { login: "Komissiya1", name: "Komissiya A'zo", status: "active" });
    uid = u.id;
    expect(u.login).toBe("komissiya1");
    await expect(createUser(actors.admin, { login: "komissiya1", name: "Takror", status: "active" })).rejects.toMatchObject({ code: "CONFLICT" });
    const all = await listUsers(actors.admin, q(USER_LIST_OPTIONS));
    expect(all.total).toBe(6);
    expect(JSON.stringify(all)).not.toMatch(/password|failed|locked/i);
    const dean = await listUsers(actors.dean, q(USER_LIST_OPTIONS));
    expect(dean.items.map((x) => x.login).sort()).toEqual(["dean", "tutor01"]);
    await expect(getUser(actors.dean, ID.U_ADMIN)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("rol berish: basisDoc, scope, superadmin himoyasi, o'ziga taqiq; sessiyalar bekor", async () => {
    await db.insert(sessions).values({ id: "s".repeat(64), userId: uid, authMethod: "oauth_employee", expiresAt: new Date(Date.now() + 3600_000) });
    await expect(addUserRole(actors.admin, uid, { role: "commission", scopeKind: "global" })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(addUserRole(actors.admin, uid, { role: "dean", scopeKind: "global" })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(addUserRole(actors.admin, uid, { role: "superadmin", scopeKind: "global" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(addUserRole(actors.admin, ID.U_ADMIN, { role: "leadership", scopeKind: "global" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(addUserRole(actors.admin, ID.U_SUPER, { role: "leadership", scopeKind: "global" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const u = await addUserRole(actors.admin, uid, { role: "commission", scopeKind: "faculty", facultyId: ID.F1, basisDoc: "Buyruq №12, 2026-11-01" });
    expect(u.roles).toEqual([expect.objectContaining({ role: "commission", scopeKind: "faculty", facultyId: ID.F1 })]);
    expect(await db.select().from(sessions).where(eq(sessions.userId, uid))).toHaveLength(0);
    await expect(addUserRole(actors.admin, uid, { role: "commission", scopeKind: "faculty", facultyId: ID.F1, basisDoc: "Buyruq №12" })).rejects.toMatchObject({ code: "CONFLICT" });
    const removed = await removeUserRole(actors.admin, uid, u.roles[0].id);
    expect(removed.roles).toEqual([]);
    const full = await getUser(actors.admin, uid);
    expect(full.roleHistory).toHaveLength(1);
    const active = await db.select().from(userRoles).where(and(eq(userRoles.userId, uid)));
    expect(active[0].validTo).not.toBeNull();
    expect(await auditCount("role.grant")).toBe(1);
    expect(await auditCount("role.revoke")).toBe(1);
  });
  it("status: o'zini bloklay olmaydi; qulf 409", async () => {
    const me = await getUser(actors.admin, ID.U_ADMIN);
    await expect(patchUser(actors.admin, ID.U_ADMIN, { updatedAt: me.updatedAt, status: "blocked" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const u = await getUser(actors.admin, uid);
    await expect(patchUser(actors.admin, uid, { updatedAt: "2020-01-01T00:00:00Z", status: "blocked" })).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await patchUser(actors.admin, uid, { updatedAt: u.updatedAt, status: "blocked" })).status).toBe("blocked");
    expect(await auditCount("user.status")).toBe(1);
  });
});
