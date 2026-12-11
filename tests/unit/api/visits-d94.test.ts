/**
 * D-94 / I-QZ10: tashrif idempotentligi (DB UNIQUE), yashash tekshiruvi, o'chirish sababi, "uzoq" belgisi, fayllar (foto/akt):
 * tur/hajm/limit/oyna, EXIF/GPS tozalash, ko'rish huquqi + audit. Sintetik ma'lumot, PGlite xotirada, fayllar vaqtinchalik papkada.
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("./_db")).createTestDb());

import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { auditLog, classifiers, files, students, visits } from "@/db/schema";
import { createVisitIdempotent, deleteVisit, deleteVisitFile, getVisit, issueCaptureToken, listVisitFiles, patchVisit, readVisitFile, uploadVisitFile } from "@/server/visits";
import { readExif, sanitizeJpeg, sanitizePng } from "@/server/visits/image";
import { actors, ID, seed } from "./_seed";

let dir = "";
const now = new Date("2026-12-10T12:00:00+05:00");
const RID = "e1000000-0000-4000-8000-0000000000aa";
const audits = async (action: string) => (await db.select().from(auditLog).where(eq(auditLog.action, action))).length;

/** Big-endian TIFF: IFD0 {Orientation=6, ExifIFD→} ExifIFD {DateTimeOriginal}. */
function tiff(dateTime: string): Uint8Array {
  const dt = new TextEncoder().encode(`${dateTime}\0`); // 20 bayt
  const b = new Uint8Array(8 + 2 + 2 * 12 + 4 + 2 + 12 + 4 + dt.length);
  const v = new DataView(b.buffer);
  b.set([0x4d, 0x4d, 0, 0x2a]);
  v.setUint32(4, 8);
  v.setUint16(8, 2);
  // Orientation
  v.setUint16(10, 0x0112);
  v.setUint16(12, 3);
  v.setUint32(14, 1);
  v.setUint16(18, 6);
  // ExifIFD pointer
  const exifAt = 8 + 2 + 24 + 4;
  v.setUint16(22, 0x8769);
  v.setUint16(24, 4);
  v.setUint32(26, 1);
  v.setUint32(30, exifAt);
  v.setUint32(34, 0);
  v.setUint16(exifAt, 1);
  v.setUint16(exifAt + 2, 0x9003);
  v.setUint16(exifAt + 4, 2);
  v.setUint32(exifAt + 6, dt.length);
  const strAt = exifAt + 2 + 12 + 4;
  v.setUint32(exifAt + 10, strAt);
  b.set(dt, strAt);
  return b;
}

/** Minimal JPEG: SOI, APP0, APP1(Exif + "GPS" belgisi), DQT, SOS + ma'lumot, EOI. */
function jpeg(dateTime: string): Uint8Array {
  const app0 = [0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0];
  const exif = new Uint8Array([...new TextEncoder().encode("Exif\0\0"), ...tiff(dateTime), ...new TextEncoder().encode("GPSSECRET")]);
  const app1 = [0xff, 0xe1, (exif.length + 2) >> 8, (exif.length + 2) & 0xff, ...exif];
  const dqt = [0xff, 0xdb, 0, 4, 0, 0];
  const sos = [0xff, 0xda, 0, 4, 1, 2, 0x11, 0x22, 0x33];
  return Uint8Array.from([0xff, 0xd8, ...app0, ...app1, ...dqt, ...sos, 0xff, 0xd9]);
}

const PDF = new TextEncoder().encode("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const file = (buf: Uint8Array, name: string, type = "") => new File([buf as BlobPart], name, { type });

beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "te-visit-files-"));
  vi.stubEnv("UPLOAD_DIR", dir);
  vi.stubEnv("SECRET_BOX_KEY", "test-only-fake-key-0123456789abcdefghij");
  await seed();
  await db.insert(classifiers).values([
    { classifier: "h_student_living_status", code: "rent", name: { uz: "Ijarada" } },
    { classifier: "h_student_living_status", code: "dorm", name: { uz: "TTJ" } },
    { classifier: "h_accommodation", code: "11", name: { uz: "Shartnomali" } },
  ]);
  await db.update(students).set({ geoLat: 41.3, geoLng: 69.2 }).where(eq(students.id, ID.S1));
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

describe("rasm metama'lumotini tozalash", () => {
  it("JPEG: DateTimeOriginal o'qiladi, Exif/GPS olib tashlanadi, Orientation qoladi", () => {
    const r = sanitizeJpeg(jpeg("2026:12:10 09:30:00"))!;
    expect(r.takenAt?.toISOString()).toBe("2026-12-10T04:30:00.000Z");
    const txt = Buffer.from(r.buf).toString("latin1");
    expect(txt).not.toContain("GPSSECRET");
    expect(txt).not.toContain("09:30:00");
    expect(readExif(r.buf.subarray(r.buf.indexOf(0x4d, 20))).orientation).toBe(6);
    expect(r.buf.at(-1)).toBe(0xd9);
  });
  it("buzilgan JPEG/PNG → null", () => {
    expect(sanitizeJpeg(Uint8Array.from([0xff, 0xd8, 0x00, 0x00, 0x00]))).toBeNull();
    expect(sanitizePng(Uint8Array.from([1, 2, 3]))).toBeNull();
  });
});

describe("tashrif D-94", () => {
  let id = "";
  it("idempotentlik: bir xil clientRequestId → bitta yozuv (ketma-ket va parallel)", async () => {
    const input = { studentId: ID.S1, visitedAt: "2026-12-10T10:00:00+05:00", kind: "rent" as const, geo: { lat: 41.36, lng: 69.2, accuracyM: 20, takenAt: "2026-12-10T11:58:00+05:00" }, clientRequestId: RID, livingCheck: { confirmed: false, changes: { livingStatus: "dorm", roommates: 3 } } };
    const [a, b] = await Promise.all([createVisitIdempotent(actors.tutor, input, {}, now), createVisitIdempotent(actors.tutor, input, {}, now)]);
    expect(a.visit.id).toBe(b.visit.id);
    expect([a.replayed, b.replayed].sort()).toEqual([false, true]);
    const c = await createVisitIdempotent(actors.tutor, input, {}, now);
    expect(c).toMatchObject({ replayed: true, visit: { id: a.visit.id } });
    expect((await db.select().from(visits).where(eq(visits.clientRequestId, RID))).length).toBe(1);
    expect(await audits("visit.create")).toBe(1);
    id = a.visit.id;
  });
  it("yashash tekshiruvi: before (HEMIS) + changes, nomlar; noto'g'ri kod → 422; uzoq (> 3 km)", async () => {
    const v = await getVisit(actors.tutor, id, now);
    expect(v.livingCheck).toEqual({ confirmed: false, before: { livingStatus: "rent", accommodation: null, roommates: null }, changes: { livingStatus: "dorm", roommates: 3 } });
    expect(v.living.find((r) => r.label === "Yashash holati")).toEqual({ label: "Yashash holati", before: "Ijarada", after: "TTJ" });
    expect(v.distanceKm).toBeGreaterThan(6);
    expect(v.far).toBe(true);
    await expect(
      createVisitIdempotent(actors.tutor, { studentId: ID.S1, visitedAt: "2026-12-10T10:00:00+05:00", kind: "online", livingCheck: { confirmed: false, changes: { livingStatus: "castle" } } }, {}, now),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    const p = await patchVisit(actors.tutor, id, { version: 1, livingCheck: { confirmed: true } }, {}, now);
    expect(p.livingCheck).toEqual({ confirmed: true, before: { livingStatus: "rent", accommodation: null, roommates: null } });
  });
  it("fayllar: foto tozalanadi, taken_at; tur/limit; ko'rish huquqi va audit; 24 soatdan keyin yuklanmaydi", async () => {
    // D-119: foto faqat jonli kamera metadata'si bilan; EXIF vaqti e'tiborsiz (taken_at = capturedAt). Vaqt oynasi tashrif
    // yaratilgan (real) vaqtga nisbatan — shuning uchun foto yuklovlarida real `new Date()`.
    const rnow = new Date();
    const live = { source: "live_camera", capturedAt: rnow.toISOString(), token: issueCaptureToken(ID.U_T1, id, new Date(rnow.getTime() - 1000)) };
    const up = await uploadVisitFile(actors.tutor, id, "photo", file(jpeg("2026:12:01 09:30:00"), "IMG_1.jpg"), {}, rnow, live);
    expect(up).toMatchObject({ kind: "photo", mime: "image/jpeg", source: "live_camera", takenAt: rnow.toISOString() });
    const [row] = await db.select().from(files).where(eq(files.id, up.id));
    expect(row.storageKey.startsWith("visits/")).toBe(true);
    expect((await readFile(path.join(dir, row.storageKey))).toString("latin1")).not.toContain("GPSSECRET");
    // Akt — PDF ruxsat, foto sifatida PDF — 415
    await expect(uploadVisitFile(actors.tutor, id, "photo", file(PDF, "a.pdf"), {}, rnow, live)).rejects.toMatchObject({ code: "UNSUPPORTED_MEDIA_TYPE" });
    const act = await uploadVisitFile(actors.tutor, id, "act", file(PDF, "akt.pdf"), {}, now);
    expect(act.mime).toBe("application/pdf");
    // Boshqa tyutor / admin yuklay olmaydi
    await expect(uploadVisitFile({ ...actors.tutor, tutorId: ID.T2 }, id, "photo", file(jpeg("2026:12:10 09:00:00"), "x.jpg"), {}, now)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(uploadVisitFile(actors.admin, id, "photo", file(jpeg("2026:12:10 09:00:00"), "x.jpg"), {}, now)).rejects.toMatchObject({ code: "FORBIDDEN" });
    // Oyna: foto 24 soat, akt 7 kun
    const later = new Date(Date.now() + 25 * 3600_000);
    await expect(uploadVisitFile(actors.tutor, id, "photo", file(jpeg("2026:12:10 09:00:00"), "x.jpg"), {}, later)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const view = await listVisitFiles(actors.tutor, id, now);
    expect(view.items.map((f) => f.kind)).toEqual(["photo", "act"]);
    expect(view).toMatchObject({ canView: true, canAdd: { photo: true, act: true } });
    // Ko'rish: tyutor (o'z tashrifi) — audit visit.photo.view; dekan (read_sensitive S) — ha; rahbariyat (read_sensitive yo'q) — 403
    const r = await readVisitFile(actors.tutor, id, up.id);
    expect(r.buf.length).toBe(row.sizeBytes);
    expect(await audits("visit.photo.view")).toBe(1);
    await readVisitFile(actors.dean, id, act.id);
    expect(await audits("visit.act.view")).toBe(1);
    await expect(readVisitFile(actors.leadership, id, up.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await listVisitFiles(actors.leadership, id, now)).canView).toBe(false);
    // O'chirish (muallif) — soft delete
    await deleteVisitFile(actors.tutor, id, act.id, {}, now);
    const [gone] = await db.select().from(files).where(eq(files.id, act.id));
    expect(gone.deletedAt).not.toBeNull();
    expect((await getVisit(actors.tutor, id, now)).actCount).toBe(0);
    expect((await getVisit(actors.tutor, id, now)).photoCount).toBe(1);
  });
  it("o'chirish: sabab majburiy, deleted_reason, keyin clientRequestId takrori → 409", async () => {
    await expect(deleteVisit(actors.tutor, id, 2, "  ", {}, now)).rejects.toMatchObject({ code: "VALIDATION" });
    await deleteVisit(actors.tutor, id, 2, "Boshqa talabaga kiritilgan", {}, now);
    const [row] = await db.select().from(visits).where(and(eq(visits.id, id)));
    expect(row).toMatchObject({ deletedReason: "Boshqa talabaga kiritilgan" });
    await expect(createVisitIdempotent(actors.tutor, { studentId: ID.S1, visitedAt: "2026-12-10T10:00:00+05:00", kind: "rent", clientRequestId: RID }, {}, now)).rejects.toMatchObject({ code: "CONFLICT" });
  });
});
