/**
 * D-120: tashrif normalari (kategoriya tanlash/ustuvorlik, formula min(qabul, norma), N/A), avto-qabul shartlari,
 * xonadon tashrifi (bir nechta qator, umumiy fayl, idempotentlik), tasdiqlash huquqlari va yopilgan chorak.
 * Sintetik ma'lumot, PGlite xotirada.
 */
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("./_db")).createTestDb());

import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { auditLog, classifiers, files, kpiPeriods, visitFiles, visits } from "@/db/schema";
import {
  AUTO_APPROVE_DEFAULTS,
  createVisitIdempotent,
  evaluateAutoApprove,
  issueCaptureToken,
  listNormCategories,
  normFulfillment,
  normFulfillmentByTutor,
  resolveStudentNorm,
  reviewVisits,
  saveNormMatrix,
  setStudentZones,
  uploadVisitFile,
  type NormCategory,
} from "@/server/visits";
import { hasPermission } from "@/server/rbac";
import { actors, ID, seed } from "./_seed";

const cats: NormCategory[] = [
  { id: "dorm", code: "dorm", name: "TTJ", sortOrder: 1, match: { accommodation: ["15"] } },
  { id: "rent", code: "rent", name: "Ijara", sortOrder: 2, match: { accommodation: ["14"] } },
  { id: "red", code: "red", name: "Qizil", sortOrder: 7, match: { livingStatus: ["13"] } },
  { id: "unk", code: "unk", name: "Noma'lum", sortOrder: 8, match: { fallback: true } },
];
const norms = new Map([
  ["dorm", { count: 2, offline: true }],
  ["rent", { count: 1, offline: false }],
  ["red", { count: 3, offline: false }],
  ["unk", { count: 1, offline: false }],
]);

describe("norma tanlash (sof)", () => {
  it("bitta kategoriya; mos kelmasa — fallback; norma qatori yo'q → 0", () => {
    expect(resolveStudentNorm(cats, norms, { accommodation: "15", livingStatus: null })).toMatchObject({ count: 2, offline: true, categoryId: "dorm" });
    expect(resolveStudentNorm(cats, norms, { accommodation: "11", livingStatus: null })).toMatchObject({ count: 1, categoryId: "unk" });
    expect(resolveStudentNorm(cats, new Map(), { accommodation: "15", livingStatus: null }).count).toBe(0);
  });
  it("bir nechta kategoriya: max (standart) — eng katta norma; priority — tartibda birinchisi", () => {
    const s = { accommodation: "15", livingStatus: "13" };
    expect(resolveStudentNorm(cats, norms, s)).toMatchObject({ count: 3, categoryId: "red", matched: ["dorm", "red"] });
    expect(resolveStudentNorm(cats, norms, s, "priority")).toMatchObject({ count: 2, categoryId: "dorm" });
    // teng → ustuvorligi yuqorisi
    const eq2 = new Map([...norms, ["red", { count: 2, offline: false }]]);
    expect(resolveStudentNorm(cats, eq2, s).categoryId).toBe("dorm");
  });
  it("formula: Σ min(qabul, norma) / Σ norma; norma 0 maxrajga kirmaydi; faqat joyida; Σ=0 → null", () => {
    expect(
      normFulfillment([
        { norm: 2, offline: false, approved: 5, approvedOffline: 0 }, // 2 (cheklangan)
        { norm: 3, offline: false, approved: 1, approvedOffline: 1 }, // 1
        { norm: 0, offline: false, approved: 4, approvedOffline: 4 }, // hisobga olinmaydi
        { norm: 2, offline: true, approved: 2, approvedOffline: 1 }, // onlayn sanalmaydi → 1
      ]),
    ).toEqual({ num: 4, den: 7, pct: 57.14 });
    expect(normFulfillment([{ norm: 0, offline: false, approved: 3, approvedOffline: 3 }])).toEqual({ num: 0, den: 0, pct: null });
  });
});

describe("avto-qabul shartlari (sof)", () => {
  const ok = { geo: { lat: 41.3, lng: 69.2, accuracyM: 20 }, studentGeo: { lat: 41.301, lng: 69.2 }, photoRequired: true, livePhotos: 1, geoFlags: [], captureFlags: [] };
  it("hammasi bajarilsa — qabul", () => expect(evaluateAutoApprove(ok)).toEqual({ approve: true, reasons: [] }));
  it("har shart alohida", () => {
    expect(evaluateAutoApprove({ ...ok, geo: { ...ok.geo, accuracyM: 150 } }).reasons).toEqual(["geo_accuracy"]);
    expect(evaluateAutoApprove({ ...ok, studentGeo: { lat: 41.4, lng: 69.2 } }).reasons).toEqual(["far"]);
    expect(evaluateAutoApprove({ ...ok, studentGeo: null }).reasons).toEqual(["no_student_geo"]);
    expect(evaluateAutoApprove({ ...ok, studentGeo: null }, { ...AUTO_APPROVE_DEFAULTS, noStudentGeo: "approve" }).approve).toBe(true);
    expect(evaluateAutoApprove({ ...ok, livePhotos: 0 }).reasons).toEqual(["no_photo"]);
    expect(evaluateAutoApprove({ ...ok, livePhotos: 0, photoRequired: false }).approve).toBe(true);
    expect(evaluateAutoApprove({ ...ok, geoFlags: ["coords_round"], captureFlags: ["x"] }).reasons).toEqual(["geo_flags", "capture_flags"]);
    expect(evaluateAutoApprove({ ...ok, geo: null }).reasons).toContain("geo_missing");
    expect(evaluateAutoApprove(ok, { ...AUTO_APPROVE_DEFAULTS, enabled: false }).reasons).toEqual(["auto_off"]);
    expect(evaluateAutoApprove({ ...ok, studentGeo: { lat: 41.4, lng: 69.2 } }, { ...AUTO_APPROVE_DEFAULTS, farKm: 20 }).approve).toBe(true);
  });
});

/* ───────────────────────── DB ───────────────────────── */

let dir = "";
const now = new Date("2026-12-10T12:00:00+05:00");
const Q_OPEN = "f9000000-0000-4000-8000-000000000002";
const Q_CLOSED = "f9000000-0000-4000-8000-000000000001";
const PNG = Uint8Array.from(
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"),
);
const audits = async (action: string) => (await db.select().from(auditLog).where(eq(auditLog.action, action))).length;

beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "te-d120-"));
  vi.stubEnv("UPLOAD_DIR", dir);
  vi.stubEnv("SECRET_BOX_KEY", "test-only-fake-key-0123456789abcdefghij");
  await seed();
  await db.insert(classifiers).values(["11", "12", "13"].map((code) => ({ classifier: "h_student_living_status", code, name: { uz: `Hudud ${code}` } })));
  await db.insert(kpiPeriods).values([
    { id: Q_CLOSED, name: "1-chorak", kind: "quarter", startsOn: "2026-09-01", endsOn: "2026-11-30", status: "closed" },
    { id: Q_OPEN, name: "2-chorak", kind: "quarter", startsOn: "2026-12-01", endsOn: "2027-02-28", status: "open" },
  ]);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

describe("normalar matritsasi va KPI metrikasi", () => {
  it("standart kategoriyalar migratsiyada; Σ norma = 0 → N/A (izoh bilan)", async () => {
    const list = await listNormCategories();
    expect(list.map((c) => c.code)).toEqual(["dorm", "rent", "own_home", "relative", "zone_green", "zone_yellow", "zone_red", "unknown"]);
    const r = await normFulfillmentByTutor([ID.T1], "2026-12-01", "2027-02-28");
    expect(r.byTutor.get(ID.T1)).toMatchObject({ value: null, den: 0 });
    expect(r.byTutor.get(ID.T1)?.note).toContain("qo'llanilmaydi");
  });
  it("faqat admin saqlaydi; yopilgan chorak o'zgarmaydi; audit", async () => {
    const unk = (await listNormCategories()).find((c) => c.code === "unknown")!;
    await expect(saveNormMatrix(actors.dean, [{ categoryId: unk.id, periodId: Q_OPEN, count: 2, offline: false }])).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(saveNormMatrix(actors.superadmin, [{ categoryId: unk.id, periodId: Q_CLOSED, count: 2, offline: false }])).rejects.toMatchObject({ name: "PeriodClosedError" });
    await expect(saveNormMatrix(actors.superadmin, [{ categoryId: unk.id, periodId: Q_OPEN, count: 11, offline: false }])).rejects.toMatchObject({ code: "VALIDATION" });
    expect(await saveNormMatrix(actors.superadmin, [{ categoryId: unk.id, periodId: Q_OPEN, count: 2, offline: false }])).toEqual({ changed: 1 });
    expect(await audits("visits.norms.update")).toBe(1);
  });
  it("hudud (ERP) belgisi kategoriyani o'zgartiradi (max norma)", async () => {
    const red = (await listNormCategories()).find((c) => c.code === "zone_red")!;
    await saveNormMatrix(actors.superadmin, [{ categoryId: red.id, periodId: Q_OPEN, count: 3, offline: false }]);
    await expect(setStudentZones(actors.dean, [ID.S2], "13")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await setStudentZones(actors.superadmin, [ID.S2], "13");
    const r = await normFulfillmentByTutor([ID.T1], "2026-12-01", "2027-02-28");
    expect(r.byTutor.get(ID.T1)).toMatchObject({ value: 0, num: 0, den: 5 }); // S1: 2 (noma'lum), S2: 3 (qizil)
  });
});

describe("xonadon tashrifi va tasdiqlash", () => {
  let primary = "";
  let sibling = "";
  it("bitta saqlash → har talabaga qator, umumiy household_id; takror so'rov — o'sha qatorlar", async () => {
    const input = {
      studentId: ID.S1,
      visitedAt: "2026-12-10T10:00:00+05:00",
      kind: "rent" as const,
      geo: { lat: 41.3, lng: 69.2, accuracyM: 20, takenAt: "2026-12-10T11:58:00+05:00" },
      clientRequestId: "e1200000-0000-4000-8000-0000000000aa",
      household: [{ studentId: ID.S2, livingCheck: { confirmed: true } }],
    };
    const a = await createVisitIdempotent(actors.tutor, input, {}, now);
    expect(a.replayed).toBe(false);
    expect(a.householdVisitIds).toHaveLength(2);
    const rows = await db.select().from(visits);
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((r) => r.householdId)).size).toBe(1);
    expect(rows.every((r) => r.reviewStatus === "pending")).toBe(true); // foto yo'q, talaba koordinatasi yo'q
    const b = await createVisitIdempotent(actors.tutor, input, {}, now);
    expect(b).toMatchObject({ replayed: true, visit: { id: a.visit.id } });
    expect((await db.select().from(visits)).length).toBe(2);
    // boshqa tyutor talabasi / takror talaba → 422
    await expect(createVisitIdempotent(actors.tutor, { ...input, clientRequestId: undefined, household: [{ studentId: ID.S3 }] }, {}, now)).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(createVisitIdempotent(actors.tutor, { ...input, clientRequestId: undefined, household: [{ studentId: ID.S1 }] }, {}, now)).rejects.toMatchObject({ code: "VALIDATION" });
    primary = a.visit.id;
    sibling = a.householdVisitIds.find((x) => x !== primary)!;
  });
  it("surat bir marta saqlanadi va xonadondagi barcha qatorlarga bog'lanadi", async () => {
    const rnow = new Date();
    const live = { source: "live_camera", capturedAt: rnow.toISOString(), token: issueCaptureToken(ID.U_T1, primary, new Date(rnow.getTime() - 1000)) };
    const up = await uploadVisitFile(actors.tutor, primary, "photo", new File([PNG as BlobPart], "a.png", { type: "image/png" }), {}, rnow, live);
    expect((await db.select().from(files)).filter((f) => f.id === up.id)).toHaveLength(1);
    const links = await db.select().from(visitFiles).where(eq(visitFiles.fileId, up.id));
    expect(links.map((l) => l.visitId).sort()).toEqual([primary, sibling].sort());
  });
  it("huquqlar: tyutor tasdiqlay olmaydi; dekan — o'z fakulteti; rad etish sababsiz emas", async () => {
    await expect(reviewVisits(actors.tutor, { ids: [primary], decision: "approved" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(hasPermission(actors.dean, "visits.review")).toBe(true);
    expect(hasPermission(actors.admin, "visits.review")).toBe(false);
    // dekan + o'sha tyutor (o'z tashrifi) → taqiq
    const deanTutor = { ...actors.dean, tutorId: ID.T1 };
    await expect(reviewVisits(deanTutor, { ids: [primary], decision: "approved", household: false })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(reviewVisits(actors.dean, { ids: [primary], decision: "rejected", note: "yo'q" })).rejects.toMatchObject({ code: "VALIDATION" });
  });
  it("xonadon: bitta qaror hammasiga; istisno — faqat bitta talaba; KPI faqat qabul qilinganlarni sanaydi", async () => {
    expect(await reviewVisits(actors.dean, { ids: [primary], decision: "approved" })).toEqual({ updated: 2, skipped: [] });
    expect(await audits("visit.review")).toBe(2);
    let r = await normFulfillmentByTutor([ID.T1], "2026-12-01", "2027-02-28");
    expect(r.byTutor.get(ID.T1)).toMatchObject({ num: 2, den: 5, value: 40 });
    // qarorni o'zgartirish — sabab majburiy
    await expect(reviewVisits(actors.dean, { ids: [sibling], decision: "rejected", household: false })).rejects.toMatchObject({ code: "VALIDATION" });
    expect(await reviewVisits(actors.dean, { ids: [sibling], decision: "rejected", note: "Talaba bu manzilda yashamaydi", household: false })).toEqual({ updated: 1, skipped: [] });
    const [p, s] = await Promise.all([db.select().from(visits).where(eq(visits.id, primary)), db.select().from(visits).where(eq(visits.id, sibling))]);
    expect([p[0].reviewStatus, s[0].reviewStatus]).toEqual(["approved", "rejected"]);
    r = await normFulfillmentByTutor([ID.T1], "2026-12-01", "2027-02-28");
    expect(r.byTutor.get(ID.T1)).toMatchObject({ num: 1, den: 5, value: 20 });
  });
  it("boshqa fakultet tashrifi — topilmaydi; yopilgan chorak — qaror o'zgarmaydi", async () => {
    const t2 = await db.insert(visits).values({ tutorId: ID.T2, studentId: ID.S3, visitedAt: new Date("2026-12-09T10:00:00+05:00"), kind: "online" }).returning();
    await expect(reviewVisits(actors.dean, { ids: [t2[0].id], decision: "approved" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await db.update(visits).set({ visitedAt: new Date("2026-11-20T10:00:00+05:00") }).where(eq(visits.id, t2[0].id));
    await expect(reviewVisits(actors.superadmin, { ids: [t2[0].id], decision: "approved" })).rejects.toMatchObject({ name: "PeriodClosedError" });
  });
});
