/**
 * D-126: internetsiz tashrif qoidalari (72 soat, GPS/surat oynasi recordedAt'ga nisbatan, token surat paytida yaroqli,
 * avto-qabul yo'q), marshrut (≤ 50 m / bir xil manzil klasterlari, eng yaqin qo'shni), akt raqami va ochiq tekshirish imzosi,
 * ota-ona jurnali ruxsatlari.
 */
import { describe, expect, it } from "vitest";
import { checkOfflineRecordedAt, inOfflineCaptureWindow, OFFLINE_MAX_DELAY_MS } from "@/server/visits/offline";
import { CAPTURE_BEFORE_MS, checkPhotoCapture, issueCaptureToken } from "@/server/visits/capture";
import { checkVisitGeo } from "@/server/visits/geo";
import { evaluateAutoApprove } from "@/server/visits/norms-calc";
import { clusterStops, haversineM, nearestNeighborOrder } from "@/server/visits/route-calc";
import { actCode, facultyCodePart, formatActNumber, actYear, newActNonce, shortAddress, verifyActCode } from "@/server/visits/act-code";
import { canCreateContact, canEditContact, canReadContacts, canViewContactPhone, maskPhone } from "@/server/parents/access";
import type { RbacContext } from "@/server/rbac";

const U = "11111111-1111-4111-8111-111111111111";
const V = "22222222-2222-4222-8222-222222222222";
const H = 3600_000;

describe("D-126 internetsiz: recordedAt", () => {
  const now = new Date("2026-12-11T10:00:00Z");
  it("≤ 72 soat — qabul; 72 soatdan kech — 400", () => {
    expect(checkOfflineRecordedAt(new Date(now.getTime() - 71 * H).toISOString(), now).getTime()).toBe(now.getTime() - 71 * H);
    expect(() => checkOfflineRecordedAt(new Date(now.getTime() - OFFLINE_MAX_DELAY_MS - 1000).toISOString(), now)).toThrow(/72 soat/);
  });
  it("kelajak (> 60 s) va noto'g'ri — 400", () => {
    expect(() => checkOfflineRecordedAt(new Date(now.getTime() + 2 * 60_000).toISOString(), now)).toThrow(/kelajakda/);
    expect(() => checkOfflineRecordedAt("x", now)).toThrow();
  });
  it("GPS fix ≤ 3 daq — recordedAt'ga nisbatan (server vaqtiga emas)", () => {
    const rec = new Date(now.getTime() - 48 * H);
    const geo = { lat: 41.3111457, lng: 69.2797213, accuracyM: 12, takenAt: new Date(rec.getTime() - 60_000).toISOString() };
    expect(checkVisitGeo("home", geo, rec, rec)?.lat).toBe(41.3111457);
    // onlayn (now) bo'yicha — eskirgan
    expect(() => checkVisitGeo("home", geo, rec, now)).toThrow(/eskirgan/);
    // recordedAt'dan 5 daqiqa oldingi fix — rad
    expect(() => checkVisitGeo("home", { ...geo, takenAt: new Date(rec.getTime() - 5 * 60_000).toISOString() }, rec, rec)).toThrow();
  });
  it("surat oynasi: recordedAt − 15 daq … + 60 s", () => {
    const rec = new Date("2026-12-09T10:00:00Z");
    expect(inOfflineCaptureWindow(new Date(rec.getTime() - 10 * 60_000), rec, CAPTURE_BEFORE_MS)).toBe(true);
    expect(inOfflineCaptureWindow(new Date(rec.getTime() - 16 * 60_000), rec, CAPTURE_BEFORE_MS)).toBe(false);
    expect(inOfflineCaptureWindow(new Date(rec.getTime() + 2 * 60_000), rec, CAPTURE_BEFORE_MS)).toBe(false);
  });
  it("offline surat: tashrif 48 soatdan keyin yaratilgan, token surat paytida yaroqli → qabul", () => {
    const rec = new Date("2026-12-09T10:00:00Z");
    const iat = new Date(rec.getTime() - 2 * H);
    const created = new Date(rec.getTime() + 48 * H);
    const now = new Date(created.getTime() + 5_000);
    const token = issueCaptureToken(U, "new", iat);
    const cap = checkPhotoCapture(
      { source: "live_camera", capturedAt: new Date(rec.getTime() - 5 * 60_000).toISOString(), lat: 41.31, lng: 69.28, accuracyM: 10, token },
      { userId: U, visit: { id: V, createdAt: created, geo: { lat: 41.31, lng: 69.28 }, offlineRecordedAt: rec }, now },
    );
    expect(cap.flags).toEqual([]);
    // Xuddi shu surat onlayn tashrifda (offlineRecordedAt yo'q) — oyna tashqarisida
    expect(() =>
      checkPhotoCapture(
        { source: "live_camera", capturedAt: new Date(rec.getTime() - 5 * 60_000).toISOString(), token },
        { userId: U, visit: { id: V, createdAt: created, geo: null }, now },
      ),
    ).toThrow(/tashrif vaqtida olinmagan/);
  });
  it("offline surat: token surat olingan paytda muddati o'tgan (> 24 soat) → rad; surat sahifa ochilishidan oldin → rad", () => {
    const rec = new Date("2026-12-09T10:00:00Z");
    const created = new Date(rec.getTime() + H);
    const now = new Date(created.getTime() + 1000);
    const old = issueCaptureToken(U, "new", new Date(rec.getTime() - 25 * H));
    const input = { source: "live_camera", capturedAt: new Date(rec.getTime() - 60_000).toISOString(), token: old };
    expect(() => checkPhotoCapture(input, { userId: U, visit: { id: V, createdAt: created, geo: null, offlineRecordedAt: rec }, now })).toThrow(/24 soat/);
    const late = issueCaptureToken(U, "new", new Date(rec.getTime() - 30_000));
    expect(() => checkPhotoCapture({ ...input, capturedAt: new Date(rec.getTime() - 10 * 60_000).toISOString(), token: late }, { userId: U, visit: { id: V, createdAt: created, geo: null, offlineRecordedAt: rec }, now })).toThrow();
    // boshqa foydalanuvchi token'i
    const other = issueCaptureToken("33333333-3333-4333-8333-333333333333", "new", new Date(rec.getTime() - H));
    expect(() => checkPhotoCapture({ ...input, token: other }, { userId: U, visit: { id: V, createdAt: created, geo: null, offlineRecordedAt: rec }, now })).toThrow();
  });
  it("avto-qabul: offline yozuv hech qachon avto-qabul qilinmaydi", () => {
    const facts = { geo: { lat: 41.31, lng: 69.28, accuracyM: 10 }, studentGeo: { lat: 41.31, lng: 69.28 }, photoRequired: true, livePhotos: 1, geoFlags: [], captureFlags: [] };
    expect(evaluateAutoApprove(facts).approve).toBe(true);
    expect(evaluateAutoApprove({ ...facts, offlineSync: true })).toEqual({ approve: false, reasons: ["offline_sync"] });
  });
});

describe("D-126 marshrut: klaster va tartib", () => {
  const p = (lat: number, lng: number) => ({ lat, lng });
  it("≤ 50 m — bitta to'xtash (zanjir), uzoq — alohida", () => {
    const a = p(41.3, 69.28);
    const b = p(41.3003, 69.28); // ~33 m
    const c = p(41.3006, 69.28); // b'dan ~33 m (a'dan ~67 m — zanjir)
    const d = p(41.31, 69.28); // ~1.1 km
    expect(haversineM(a, b)).toBeLessThan(50);
    const stops = clusterStops([
      { id: "a", point: a },
      { id: "b", point: b },
      { id: "c", point: c },
      { id: "d", point: d },
    ]);
    expect(stops.map((s) => s.students.map((x) => x.id).sort().join(",")).sort()).toEqual(["a,b,c", "d"]);
  });
  it("bir xil manzil kaliti — nuqtasiz ham bitta xonadon", () => {
    const stops = clusterStops([
      { id: "a", point: null, addressKey: "navoiy sh mustaqillik 5" },
      { id: "b", point: null, addressKey: "navoiy sh mustaqillik 5" },
      { id: "c", point: null, addressKey: null },
    ]);
    expect(stops).toHaveLength(2);
    expect(stops.find((s) => s.students.length === 2)?.point).toBeNull();
  });
  it("eng yaqin qo'shni: joriy GPS'dan boshlab", () => {
    const stops = [
      { key: "far", point: p(41.4, 69.28) },
      { key: "near", point: p(41.301, 69.28) },
      { key: "mid", point: p(41.35, 69.28) },
      { key: "nogeo", point: null },
    ];
    const r = nearestNeighborOrder(stops, p(41.3, 69.28));
    expect(r.map((x) => x.stop.key)).toEqual(["near", "mid", "far"]);
    expect(r[0].legM).toBeGreaterThan(100);
    expect(nearestNeighborOrder(stops, null)[0].legM).toBeNull();
  });
});

describe("D-126 akt: raqam va tekshirish kodi", () => {
  it("raqam formati yil/fakultet/ketma-ket", () => {
    expect(formatActNumber(2026, facultyCodePart("iqt-01"), 7)).toBe("2026/IQT-01/0007");
    expect(facultyCodePart(null, 123)).toBe("F123");
    expect(facultyCodePart("  ", null)).toBe("F0");
    expect(actYear(new Date("2026-12-31T20:00:00Z"))).toBe(2027); // Toshkent UTC+5
  });
  it("imzo: haqiqiy kod tasdiqlanadi, o'zgartirilgan/soxta — null", () => {
    const n = newActNonce();
    const c = actCode(n);
    expect(c).toMatch(/^[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22}$/);
    expect(verifyActCode(c)).toBe(n);
    const flipped = c.slice(0, -1) + (c.endsWith("A") ? "B" : "A");
    expect(verifyActCode(flipped)).toBeNull();
    expect(verifyActCode(`${newActNonce()}.${c.split(".")[1]}`)).toBeNull();
    expect(verifyActCode("garbage")).toBeNull();
    expect(verifyActCode(null)).toBeNull();
    expect(newActNonce()).not.toBe(n);
  });
  it("manzil qisqartirish (sezgir ruxsat yo'q)", () => {
    expect(shortAddress("Navoiy viloyati, Navoiy shahri, Mustaqillik ko'chasi 5, 12-xonadon")).toBe("Navoiy viloyati, Navoiy shahri, …");
    expect(shortAddress("Navoiy viloyati, Karmana")).toBe("Navoiy viloyati, …");
    expect(shortAddress(null)).toBeNull();
  });
});

describe("D-126 ota-ona jurnali ruxsatlari", () => {
  const F1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const F2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const T = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const tutor: RbacContext = { userId: U, tutorId: T, grants: [{ role: "tutor", scopeKind: "self", facultyId: null }] };
  const dean: RbacContext = { userId: U, tutorId: null, grants: [{ role: "dean", scopeKind: "faculty", facultyId: F1 }] };
  const leader: RbacContext = { userId: U, tutorId: null, grants: [{ role: "leadership", scopeKind: "global", facultyId: null }] };
  const admin: RbacContext = { userId: U, tutorId: null, grants: [{ role: "superadmin", scopeKind: "global", facultyId: null }] };
  it("yozish — faqat tyutor", () => {
    expect(canCreateContact(tutor)).toBe(true);
    expect(canCreateContact(dean)).toBe(false);
    expect(canCreateContact(admin)).toBe(false);
  });
  it("o'qish — scope: tyutor o'z talabasi/yozuvi, dekan o'z fakulteti, rahbariyat hammasi", () => {
    expect(canReadContacts(tutor, { facultyId: F1, assignedToActor: true })).toBe(true);
    expect(canReadContacts(tutor, { facultyId: F1, assignedToActor: false, authorTutorId: T })).toBe(true);
    expect(canReadContacts(tutor, { facultyId: F1, assignedToActor: false })).toBe(false);
    expect(canReadContacts(dean, { facultyId: F1, assignedToActor: false })).toBe(true);
    expect(canReadContacts(dean, { facultyId: F2, assignedToActor: false })).toBe(false);
    expect(canReadContacts(leader, { facultyId: F2, assignedToActor: false })).toBe(true);
  });
  it("telefon — faqat read_sensitive scope (rahbariyatda yo'q)", () => {
    expect(canViewContactPhone(leader, { facultyId: F1, assignedToActor: false })).toBe(false);
    expect(canViewContactPhone(dean, { facultyId: F1, assignedToActor: false })).toBe(true);
    expect(canViewContactPhone(dean, { facultyId: F2, assignedToActor: false })).toBe(false);
    expect(canViewContactPhone(tutor, { facultyId: F1, assignedToActor: true })).toBe(true);
    expect(canViewContactPhone(tutor, { facultyId: F1, assignedToActor: false, authorTutorId: T })).toBe(false);
    expect(canViewContactPhone(admin, { facultyId: null, assignedToActor: false })).toBe(true);
  });
  it("tahrir — muallif, 7 kun", () => {
    const now = new Date("2026-12-11T10:00:00Z");
    expect(canEditContact(tutor, { tutorId: T, createdAt: new Date(now.getTime() - 6 * 24 * H) }, now)).toBe(true);
    expect(canEditContact(tutor, { tutorId: T, createdAt: new Date(now.getTime() - 8 * 24 * H) }, now)).toBe(false);
    expect(canEditContact(tutor, { tutorId: F2, createdAt: now }, now)).toBe(false);
    expect(maskPhone("+998901234567")).toBe("+998 •• ••• •• 67");
  });
});
