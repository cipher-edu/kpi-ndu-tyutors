/**
 * D-126 (integratsiya, xotiradagi PGlite + haqiqiy migratsiyalar): internetsiz tashrif (72 soat, GPS recordedAt'ga nisbatan,
 * `offline_sync` — avto-qabul yo'q), akt (qabulda avtomatik raqam, ochiq tekshirish haqiqiy → rad etilsa bekor, PII yo'q),
 * ota-ona jurnali (ruxsatlar, telefon audit) va KPI `parents.contacts_count` (faqat so'ralganda).
 */
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("./_db")).createTestDb());

import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { auditLog, visitActs, visits } from "@/db/schema";
import { createVisitIdempotent, getActView, reviewVisits, verifyAct } from "@/server/visits";
import { contactsCountByTutor, createContact, listStudentContacts, revealContactPhone } from "@/server/parents";
import { buildMetrics } from "@/server/kpi/metrics";
import { actors, ID, seed } from "./_seed";

let dir = "";
const H = 3600_000;
const now = new Date("2026-12-11T10:00:00Z");

beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "te-d126-"));
  vi.stubEnv("UPLOAD_DIR", dir);
  vi.stubEnv("SECRET_BOX_KEY", "test-only-fake-key-0123456789abcdefghij");
  await seed();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

const audits = async (action: string) => (await db.select().from(auditLog).where(eq(auditLog.action, action))).length;

describe("internetsiz tashrif", () => {
  const rec = new Date(now.getTime() - 30 * H);
  const base = {
    studentId: ID.S1,
    visitedAt: new Date(rec.getTime() - 10 * 60_000).toISOString(),
    kind: "home" as const,
    geo: { lat: 41.3111457, lng: 69.2797213, accuracyM: 12, takenAt: new Date(rec.getTime() - 60_000).toISOString() },
  };
  let visitId = "";
  it("30 soat oldin qurilmada saqlangan → qabul, offline_recorded_at, pending + offline_sync", async () => {
    const r = await createVisitIdempotent(actors.tutor, { ...base, clientRequestId: "e1260000-0000-4000-8000-000000000001", offline: { recordedAt: rec.toISOString() } }, {}, now);
    visitId = r.visit.id;
    expect(r.visit.offlineRecordedAt).toBe(rec.toISOString());
    const [row] = await db.select().from(visits).where(eq(visits.id, visitId));
    expect(row.reviewStatus).toBe("pending");
    expect(row.autoApproved).toBe(false);
    expect(row.reviewFlags).toContain("offline_sync");
  });
  it("offline belgisisiz o'sha GPS — eskirgan (3 daq); 72 soatdan kech — rad", async () => {
    await expect(createVisitIdempotent(actors.tutor, { ...base }, {}, now)).rejects.toMatchObject({ code: "VALIDATION" });
    const old = new Date(now.getTime() - 73 * H);
    await expect(
      createVisitIdempotent(actors.tutor, { ...base, geo: { ...base.geo, takenAt: old.toISOString() }, visitedAt: old.toISOString(), offline: { recordedAt: old.toISOString() } }, {}, now),
    ).rejects.toMatchObject({ code: "VALIDATION", fields: { offline: expect.stringContaining("72 soat") } });
  });

  it("qo'lda qabul → akt (raqam yil/fakultet/ketma-ket), tekshirish haqiqiy; rad → bekor", async () => {
    expect(await db.select().from(visitActs)).toHaveLength(0);
    const res = await reviewVisits(actors.superadmin, { ids: [visitId], decision: "approved" }, {}, now);
    expect(res.updated).toBe(1);
    const acts = await db.select().from(visitActs);
    expect(acts).toHaveLength(1);
    expect(acts[0].number).toMatch(/^2026\/[A-Z0-9-]+\/0001$/);
    const view = await getActView(actors.dean, visitId);
    expect(view.act?.number).toBe(acts[0].number);
    expect(view.status).toBe("valid");
    expect(view.visit.offline).toBe(true);
    expect(view.decision.byName).toBeTruthy();
    expect(await audits("visit.act_doc.view")).toBe(1);
    const code = view.act!.code;
    const ok = await verifyAct(code);
    expect(ok).toMatchObject({ number: acts[0].number, status: "valid", date: "2026-12-10" });
    // PII yo'q: faqat raqam, sana, holat, fakultet
    expect(Object.keys(ok!).sort()).toEqual(["date", "facultyName", "number", "status"]);
    expect(await verifyAct(code.slice(0, -2) + "xx")).toBeNull();
    // Rahbariyat (read_sensitive yo'q): manzil qisqartirilgan, suratlar yo'q
    const lv = await getActView(actors.leadership, visitId);
    expect(lv.addressFull).toBe(false);
    expect(lv.photos).toBeNull();
    // Rad etish → "bekor"
    await reviewVisits(actors.superadmin, { ids: [visitId], decision: "rejected", note: "Sinov: rad etildi" }, {}, now);
    expect((await verifyAct(code))?.status).toBe("void");
    expect((await getActView(actors.dean, visitId)).status).toBe("void");
    // Qayta qabul — o'sha akt (yangi raqam emas)
    await reviewVisits(actors.superadmin, { ids: [visitId], decision: "approved", note: "Sinov: qayta qabul" }, {}, now);
    expect(await db.select().from(visitActs)).toHaveLength(1);
    expect((await verifyAct(code))?.status).toBe("valid");
  });
});

describe("ota-ona aloqa jurnali va KPI metrikasi", () => {
  let id = "";
  it("tyutor yozadi (o'z talabasi); dekan/admin yoza olmaydi; begona talaba — 404", async () => {
    const c = await createContact(actors.tutor, { studentId: ID.S1, kind: "call", contactedOn: "2026-12-05", contactWith: "mother", topic: "Davomat masalasi", phone: "+998 90 111 22 33" }, {}, now);
    id = c.id;
    expect(c.hasPhone).toBe(true);
    expect(JSON.stringify(c)).not.toContain("111");
    await expect(createContact(actors.dean, { studentId: ID.S1, kind: "call", contactedOn: "2026-12-05", contactWith: "mother", topic: "x y z" }, {}, now)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(createContact(actors.tutor, { studentId: ID.S3, kind: "call", contactedOn: "2026-12-05", contactWith: "mother", topic: "x y z" }, {}, now)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(createContact(actors.tutor, { studentId: ID.S1, kind: "call", contactedOn: "2026-12-30", contactWith: "mother", topic: "kelajak" }, {}, now)).rejects.toMatchObject({ code: "VALIDATION" });
  });
  it("ko'rish: dekan (fakultet) ko'radi; telefon — read_sensitive + audit; rahbariyat telefonni ko'rmaydi", async () => {
    const d = await listStudentContacts(actors.dean, ID.S1);
    expect(d.items).toHaveLength(1);
    expect(d.items[0].canViewPhone).toBe(true);
    expect(d.canCreate).toBe(false);
    expect((await revealContactPhone(actors.dean, id)).phone).toBe("+998901112233");
    expect(await audits("parents.contact.phone.view")).toBe(1);
    const l = await listStudentContacts(actors.leadership, ID.S1);
    expect(l.items[0].canViewPhone).toBe(false);
    await expect(revealContactPhone(actors.leadership, id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("parents.contacts_count: davr bo'yicha soni; faqat so'ralganda kirishga qo'shiladi", async () => {
    expect((await contactsCountByTutor([ID.T1], "2026-12-01", "2027-02-28")).get(ID.T1)).toBe(1);
    expect((await contactsCountByTutor([ID.T1], "2026-09-01", "2026-11-30")).get(ID.T1)).toBe(0);
    const plain = await buildMetrics([ID.T1], "2026-12-01", "2027-02-28");
    expect("parents.contacts_count" in plain.get(ID.T1)!.metrics).toBe(false);
    const withP = await buildMetrics([ID.T1], "2026-12-01", "2027-02-28", { optional: ["parents.contacts_count"] });
    expect(withP.get(ID.T1)!.metrics["parents.contacts_count"]).toBe(1);
  });
});
