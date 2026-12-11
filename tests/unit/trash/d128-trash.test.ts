/**
 * D-128 · Savat va o'chirish taqiqi (xotiradagi PGlite + haqiqiy migratsiya; sintetik ma'lumot).
 * Tekshiriladi: taqiq qoidalari har tur uchun (tashrif, tashrif fayli, KPI dalili va fayli, ota-ona yozuvi), savat ko'rinish doirasi
 * (egasi / boshqa tyutor / admin / superadmin), tiklash qoidalari (yopilgan davr, dublikat, ota-yozuv savatda), butunlay o'chirish
 * faqat superadmin, avtomatik tozalash sozlamasi (standart o'chiq) va audit.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("../api/_db")).createTestDb());

import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { deleteVisit } from "@/server/visits/service";
import { deleteVisitFile } from "@/server/visits/files";
import { deleteSubmission } from "@/server/kpi/submission-delete";
import { deleteEvidenceFile } from "@/server/kpi/files";
import { deleteContact } from "@/server/parents/service";
import { countTrash, getTrashSettings, listTrash, purgeExpired, purgeTrashItem, restoreTrashItem, saveTrashSettings } from "@/server/trash/service";
import {
  canPurgeTrash,
  canRestoreTrash,
  canSeeAllTrash,
  decidedBlock,
  IN_REVIEW_DELETE_MESSAGE,
  LOCKED_DELETE_MESSAGE,
  PERIOD_CLOSED_DELETE_MESSAGE,
  purgeDue,
  submissionDeleteBlock,
  TRASH_SETTINGS_DEFAULTS,
  visitDeleteBlock,
} from "@/server/trash/rules";
import { actors, ID, seed } from "../api/_seed";

const tutor2 = { userId: "d0000000-0000-4000-8000-0000000000a2", tutorId: ID.T2, grants: [{ role: "tutor" as const, scopeKind: "self" as const, facultyId: null }] };
const tk = (d: Date) => new Date(d.getTime() + 5 * 3600_000).toISOString().slice(0, 10);
const H = 3600_000;

async function newVisit(review: "pending" | "approved" | "rejected" = "pending", studentId = ID.S1) {
  const [v] = await db
    .insert(s.visits)
    .values({ tutorId: ID.T1, studentId, visitedAt: new Date(Date.now() - H), kind: "online", reviewStatus: review, reviewedBy: review === "pending" ? null : ID.U_SUPER })
    .returning();
  return v;
}

async function newFile(name = "akt.pdf") {
  const [f] = await db.insert(s.files).values({ storageKey: `visits/${crypto.randomUUID()}`, originalName: name, mime: "application/pdf", sizeBytes: 10, sha256: "x", scanStatus: "skipped", uploadedBy: ID.U_T1 }).returning();
  return f;
}

let periodId = "";
let critId = "";
let crit2Id = "";

beforeAll(async () => {
  await seed();
  await db.insert(s.users).values({ id: tutor2.userId, login: "tutor02", name: "Valiyeva Tyutor", status: "active" });
  await db.update(s.tutors).set({ userId: tutor2.userId }).where(eq(s.tutors.id, ID.T2));
  await db.insert(s.featureFlags).values([
    { key: "kpi.tutor_delete", enabled: true },
    { key: "kpi.tutor_upload", enabled: true },
  ]).onConflictDoNothing();
  const [m] = await db.insert(s.kpiModels).values({ code: "t128", part: "A", name: { uz: "Test A" }, isActive: true }).returning();
  const [v] = await db.insert(s.kpiModelVersions).values({ modelId: m.id, versionNo: 1, status: "published" }).returning();
  const [b] = await db.insert(s.kpiBlocks).values({ versionId: v.id, code: "I", name: { uz: "Blok I" }, maxScore: 50, sortOrder: 1 }).returning();
  const cs = await db
    .insert(s.kpiCriteria)
    .values([
      { blockId: b.id, code: "I.a", name: { uz: "Tadbirlar o'tkazish" }, maxScore: 25, kind: "manual_scale", config: { step: 1 }, sortOrder: 1 },
      { blockId: b.id, code: "I.b", name: { uz: "To'garaklar" }, maxScore: 25, kind: "manual_scale", config: { step: 1 }, sortOrder: 2 },
    ])
    .returning();
  critId = cs[0].id;
  crit2Id = cs[1].id;
  const [p] = await db.insert(s.kpiPeriods).values({ name: "Sinov chorak", kind: "quarter", startsOn: "2020-01-01", endsOn: "2020-03-31", aVersionId: v.id, status: "open" }).returning();
  periodId = p.id;
});

describe("D-128 qoidalar (sof)", () => {
  it("tasdiqlangan/rad etilgan — taqiq, pending/draft/returned — ruxsat", () => {
    expect(decidedBlock("approved")).toBe(LOCKED_DELETE_MESSAGE);
    expect(decidedBlock("rejected")).toBe(LOCKED_DELETE_MESSAGE);
    expect(decidedBlock("pending")).toBeNull();
    expect(visitDeleteBlock(["pending", "approved"])).toBe(LOCKED_DELETE_MESSAGE); // xonadon
    expect(visitDeleteBlock("pending")).toBeNull();
    expect(submissionDeleteBlock("draft", "open")).toBeNull();
    expect(submissionDeleteBlock("returned", "review")).toBeNull();
    expect(submissionDeleteBlock("approved", "open")).toBe(LOCKED_DELETE_MESSAGE);
    expect(submissionDeleteBlock("rejected", "closed")).toBe(LOCKED_DELETE_MESSAGE);
    expect(submissionDeleteBlock("draft", "closed")).toBe(PERIOD_CLOSED_DELETE_MESSAGE);
    expect(submissionDeleteBlock("draft", "archived")).toBe(PERIOD_CLOSED_DELETE_MESSAGE);
    expect(submissionDeleteBlock("submitted", "open")).toBe(IN_REVIEW_DELETE_MESSAGE);
  });
  it("ko'rish/tiklash/butunlay o'chirish huquqlari", () => {
    const own = { deletedBy: ID.U_T1, ownerTutorId: ID.T1 };
    expect(canSeeAllTrash(actors.superadmin)).toBe(true);
    expect(canSeeAllTrash(actors.admin)).toBe(true);
    expect(canSeeAllTrash(actors.tutor)).toBe(false);
    expect(canSeeAllTrash(actors.dean)).toBe(false);
    expect(canRestoreTrash(actors.tutor, own)).toBe(true);
    expect(canRestoreTrash(tutor2, own)).toBe(false);
    expect(canRestoreTrash(actors.admin, own)).toBe(false); // admin ko'radi, lekin begonasini tiklamaydi
    expect(canRestoreTrash(actors.superadmin, own)).toBe(true);
    expect(canPurgeTrash(actors.superadmin)).toBe(true);
    expect(canPurgeTrash(actors.admin)).toBe(false);
    expect(canPurgeTrash(actors.tutor)).toBe(false);
  });
  it("avtomatik tozalash: standart o'chiq; yoqilganda `days` dan keyin", () => {
    const now = new Date("2026-12-11T00:00:00Z");
    expect(TRASH_SETTINGS_DEFAULTS).toEqual({ autoPurge: false, days: 30 });
    expect(purgeDue(new Date(now.getTime() - 40 * 86_400_000), now, TRASH_SETTINGS_DEFAULTS)).toBe(false);
    expect(purgeDue(new Date(now.getTime() - 31 * 86_400_000), now, { autoPurge: true, days: 30 })).toBe(true);
    expect(purgeDue(new Date(now.getTime() - 29 * 86_400_000), now, { autoPurge: true, days: 30 })).toBe(false);
  });
});

describe("D-128 tashrif: taqiq → savat → tiklash", () => {
  it("tasdiqlangan va rad etilgan tashrif o'chirilmaydi (409, superadmin uchun ham yo'l yo'q)", async () => {
    for (const st of ["approved", "rejected"] as const) {
      const v = await newVisit(st);
      await expect(deleteVisit(actors.tutor, v.id, v.version, "xato kiritilgan")).rejects.toMatchObject({ code: "CONFLICT", status: 409, message: LOCKED_DELETE_MESSAGE });
      const [row] = await db.select().from(s.visits).where(eq(s.visits.id, v.id));
      expect(row.deletedAt).toBeNull();
    }
  });

  it("pending → savatga (deleted_by, sabab), egasi va superadmin/admin ko'radi, boshqa tyutor ko'rmaydi", async () => {
    const v = await newVisit("pending");
    await deleteVisit(actors.tutor, v.id, v.version, "Noto'g'ri talaba tanlandi");
    const [row] = await db.select().from(s.visits).where(eq(s.visits.id, v.id));
    expect(row.deletedBy).toBe(ID.U_T1);
    expect(row.deletedReason).toBe("Noto'g'ri talaba tanlandi");
    const mine = await listTrash(actors.tutor, { kind: "visit" });
    const it = mine.items.find((x) => x.id === v.id)!;
    expect(it.title).toBe("Talaba Bir"); // ID emas — talaba F.I.O.
    expect(it.deletedByName).toBe("Aliyev Tyutor");
    expect(it.canRestore).toBe(true);
    expect(it.canPurge).toBe(false);
    expect(mine.all).toBe(false);
    expect((await listTrash(tutor2)).items.some((x) => x.id === v.id)).toBe(false);
    expect((await listTrash(actors.dean)).items.some((x) => x.id === v.id)).toBe(false);
    const sa = await listTrash(actors.superadmin, { deletedBy: ID.U_T1, faculty: ID.F1, kind: "visit" });
    expect(sa.all).toBe(true);
    expect(sa.items.some((x) => x.id === v.id && x.canPurge)).toBe(true);
    expect((await listTrash(actors.superadmin, { faculty: ID.F2 })).items.some((x) => x.id === v.id)).toBe(false);
    expect((await listTrash(actors.admin)).items.find((x) => x.id === v.id)?.canRestore).toBe(false);
    expect(await countTrash(actors.tutor)).toBeGreaterThan(0);

    // boshqa tyutor — 404, admin — 403, egasi — tiklaydi (audit)
    await expect(restoreTrashItem(tutor2, "visit", v.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(restoreTrashItem(actors.admin, "visit", v.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await restoreTrashItem(actors.tutor, "visit", v.id);
    const [back] = await db.select().from(s.visits).where(eq(s.visits.id, v.id));
    expect(back.deletedAt).toBeNull();
    expect(back.deletedBy).toBeNull();
    const logs = await db.select().from(s.auditLog).where(and(eq(s.auditLog.action, "trash.restore"), eq(s.auditLog.entityId, v.id)));
    expect(logs).toHaveLength(1);
  });

  it("tiklash: davr (chorak) yakunlangan bo'lsa — 409", async () => {
    const v = await newVisit("pending");
    await deleteVisit(actors.tutor, v.id, v.version, "Takroriy yozuv kiritildi");
    const today = tk(new Date());
    const [q] = await db.insert(s.kpiPeriods).values({ name: "Yopiq chorak", kind: "quarter", startsOn: today, endsOn: today, status: "closed" }).returning();
    try {
      await expect(restoreTrashItem(actors.tutor, "visit", v.id)).rejects.toMatchObject({ code: "CONFLICT", message: expect.stringContaining("tiklab bo'lmaydi") });
      // yopilgan chorakdagi pending tashrifni o'chirish ham yo'q
      const v2 = await newVisit("pending");
      await expect(deleteVisit(actors.tutor, v2.id, v2.version, "Xato kiritilgan yozuv")).rejects.toMatchObject({ code: "CONFLICT" });
    } finally {
      await db.delete(s.kpiPeriods).where(eq(s.kpiPeriods.id, q.id));
    }
  });

  it("butunlay o'chirish — faqat superadmin (tyutor/admin 403), qator va fayl bog'lanishi yo'qoladi", async () => {
    const v = await newVisit("pending");
    const f = await newFile();
    await db.insert(s.visitFiles).values({ visitId: v.id, fileId: f.id, kind: "act" });
    await deleteVisit(actors.tutor, v.id, v.version, "Sinov uchun yozuv edi");
    await expect(purgeTrashItem(actors.tutor, "visit", v.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(purgeTrashItem(actors.admin, "visit", v.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await purgeTrashItem(actors.superadmin, "visit", v.id);
    expect(await db.select().from(s.visits).where(eq(s.visits.id, v.id))).toHaveLength(0);
    expect(await db.select().from(s.files).where(eq(s.files.id, f.id))).toHaveLength(0);
    expect(await db.select().from(s.auditLog).where(and(eq(s.auditLog.action, "trash.purge"), eq(s.auditLog.entityId, v.id)))).toHaveLength(1);
  });
});

describe("D-128 tashrif fayli", () => {
  it("tasdiqlangan tashrif fayli (akt) o'chirilmaydi — 409", async () => {
    const v = await newVisit("approved");
    const f = await newFile();
    await db.insert(s.visitFiles).values({ visitId: v.id, fileId: f.id, kind: "act" });
    await expect(deleteVisitFile(actors.tutor, v.id, f.id)).rejects.toMatchObject({ code: "CONFLICT", message: LOCKED_DELETE_MESSAGE });
  });

  it("pending → savat (bog'lanish saqlanadi) → tashrif savatda bo'lsa tiklash yo'q → tashrifdan keyin tiklanadi", async () => {
    const v = await newVisit("pending");
    const f = await newFile("akt-2.pdf");
    await db.insert(s.visitFiles).values({ visitId: v.id, fileId: f.id, kind: "act" });
    await deleteVisitFile(actors.tutor, v.id, f.id, {}, new Date(), "Noto'g'ri fayl");
    const [ff] = await db.select().from(s.files).where(eq(s.files.id, f.id));
    expect(ff.deletedBy).toBe(ID.U_T1);
    expect(await db.select().from(s.visitFiles).where(eq(s.visitFiles.fileId, f.id))).toHaveLength(1);
    const it = (await listTrash(actors.tutor, { kind: "visit_file" })).items.find((x) => x.id === f.id)!;
    expect(it.title).toBe("Akt: akt-2.pdf");
    expect(it.detail).toContain("Talaba Bir");
    await deleteVisit(actors.tutor, v.id, (await db.select().from(s.visits).where(eq(s.visits.id, v.id)))[0].version, "Butun tashrif xato");
    await expect(restoreTrashItem(actors.tutor, "visit_file", f.id)).rejects.toMatchObject({ code: "CONFLICT", message: expect.stringContaining("avval tashrifni tiklang") });
    await restoreTrashItem(actors.tutor, "visit", v.id);
    await restoreTrashItem(actors.tutor, "visit_file", f.id);
    expect((await db.select().from(s.files).where(eq(s.files.id, f.id)))[0].deletedAt).toBeNull();
  });
});

describe("D-128 KPI dalili va fayli", () => {
  async function sub(status: string, criterionId = critId) {
    const [r] = await db.insert(s.kpiSubmissions).values({ periodId, tutorId: ID.T1, criterionId, status, note: "sinov" }).returning();
    return r;
  }

  it("tasdiqlangan/rad etilgan/ko'rib chiqilayotgan dalil o'chirilmaydi; fayli ham", async () => {
    for (const st of ["approved", "rejected"]) {
      const r = await sub(st);
      await expect(deleteSubmission(actors.tutor, r.id, { version: r.version })).rejects.toMatchObject({ code: "CONFLICT", message: LOCKED_DELETE_MESSAGE });
      const f = await newFile("dalil.pdf");
      await db.insert(s.kpiEvidenceItems).values({ submissionId: r.id, kind: "file", fileId: f.id });
      await expect(deleteEvidenceFile(actors.tutor, r.id, f.id)).rejects.toMatchObject({ code: "CONFLICT", message: LOCKED_DELETE_MESSAGE });
      await db.delete(s.kpiSubmissions).where(eq(s.kpiSubmissions.id, r.id));
    }
    const r = await sub("submitted");
    await expect(deleteSubmission(actors.tutor, r.id)).rejects.toMatchObject({ code: "CONFLICT", message: IN_REVIEW_DELETE_MESSAGE });
    await db.delete(s.kpiSubmissions).where(eq(s.kpiSubmissions.id, r.id));
  });

  it("yakunlangan davr — o'chirish yo'q", async () => {
    const r = await sub("draft");
    await db.update(s.kpiPeriods).set({ status: "closed" }).where(eq(s.kpiPeriods.id, periodId));
    try {
      await expect(deleteSubmission(actors.tutor, r.id)).rejects.toMatchObject({ code: "CONFLICT", message: PERIOD_CLOSED_DELETE_MESSAGE });
    } finally {
      await db.update(s.kpiPeriods).set({ status: "open" }).where(eq(s.kpiPeriods.id, periodId));
      await db.delete(s.kpiSubmissions).where(eq(s.kpiSubmissions.id, r.id));
    }
  });

  it("qoralama → savat (mezon nomi bilan) → dublikat bo'lsa tiklash yo'q → dublikat olib tashlansa tiklanadi; boshqa tyutor 404", async () => {
    const r = await sub("draft", crit2Id);
    await expect(deleteSubmission(tutor2, r.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await deleteSubmission(actors.tutor, r.id, { version: r.version, reason: "Boshqa mezonga" });
    const it = (await listTrash(actors.tutor, { kind: "kpi_submission" })).items.find((x) => x.id === r.id)!;
    expect(it.title).toBe("To'garaklar");
    expect(it.reason).toBe("Boshqa mezonga");
    const dup = await sub("draft", crit2Id);
    await expect(restoreTrashItem(actors.tutor, "kpi_submission", r.id)).rejects.toMatchObject({ code: "CONFLICT", message: expect.stringContaining("yangi dalil mavjud") });
    await db.delete(s.kpiSubmissions).where(eq(s.kpiSubmissions.id, dup.id));
    await restoreTrashItem(actors.tutor, "kpi_submission", r.id);
    expect((await db.select().from(s.kpiSubmissions).where(eq(s.kpiSubmissions.id, r.id)))[0].deletedAt).toBeNull();
    await db.delete(s.kpiSubmissions).where(eq(s.kpiSubmissions.id, r.id));
  });
});

describe("D-128 ota-ona aloqa yozuvi", () => {
  it("savatga → tiklash; yakunlangan chorakda o'chirish yo'q", async () => {
    const day = tk(new Date());
    const [c] = await db.insert(s.parentContacts).values({ studentId: ID.S1, tutorId: ID.T1, kind: "call", contactedOn: day, contactWith: "mother", topic: "Davomat", createdBy: ID.U_T1 }).returning();
    const [q] = await db.insert(s.kpiPeriods).values({ name: "Yopiq", kind: "quarter", startsOn: day, endsOn: day, status: "archived" }).returning();
    await expect(deleteContact(actors.tutor, c.id)).rejects.toMatchObject({ code: "CONFLICT" });
    await db.delete(s.kpiPeriods).where(eq(s.kpiPeriods.id, q.id));
    await deleteContact(actors.tutor, c.id, {}, new Date(), "Takror");
    const it = (await listTrash(actors.tutor, { kind: "parent_contact" })).items.find((x) => x.id === c.id)!;
    expect(it.title).toBe("Talaba Bir");
    expect(it.detail).toContain("Qo'ng'iroq");
    await restoreTrashItem(actors.tutor, "parent_contact", c.id);
    expect((await db.select().from(s.parentContacts).where(eq(s.parentContacts.id, c.id)))[0].deletedAt).toBeNull();
  });
});

describe("D-128 avtomatik tozalash sozlamasi", () => {
  it("faqat superadmin o'zgartiradi; yoqilganda eski yozuvlar tozalanadi (audit mode=auto)", async () => {
    expect(await getTrashSettings()).toEqual({ autoPurge: false, days: 30 });
    await expect(saveTrashSettings(actors.admin, { autoPurge: true, days: 30 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(saveTrashSettings(actors.superadmin, { autoPurge: true, days: 3 })).rejects.toMatchObject({ code: "VALIDATION" });
    const v = await newVisit("pending", ID.S2);
    await db.update(s.visits).set({ deletedAt: new Date(Date.now() - 40 * 86_400_000), deletedBy: ID.U_T1, deletedReason: "eski" }).where(eq(s.visits.id, v.id));
    expect((await purgeExpired()).purged).toBe(0); // o'chiq — hech narsa o'chmaydi
    await saveTrashSettings(actors.superadmin, { autoPurge: true, days: 30 });
    const r = await purgeExpired();
    expect(r.purged).toBeGreaterThanOrEqual(1);
    expect(await db.select().from(s.visits).where(eq(s.visits.id, v.id))).toHaveLength(0);
    const [a] = await db.select().from(s.auditLog).where(and(eq(s.auditLog.action, "trash.purge"), eq(s.auditLog.entityId, v.id)));
    expect((a.after as { mode: string }).mode).toBe("auto");
    await saveTrashSettings(actors.superadmin, { autoPurge: false, days: 30 });
  });
});
