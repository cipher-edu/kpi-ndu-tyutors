/**
 * D-118: tashrif joylashuvi faqat GPS'dan (server tekshiruvi: fix ≤ 3 daq, kelajak emas, aniqlik ≤ 100 m, O'zbekiston bbox,
 * onlayn turida ixtiyoriy), "shubhali" signallar (rad emas), `visits.photo_required` (standart true, 24 soat → "missing"),
 * foto `taken_at` ±48 soat. Sintetik ma'lumot, PGlite xotirada.
 */
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("./_db")).createTestDb());

import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { appSettings, students } from "@/db/schema";
import { buildCsp, generateNonce, mapsAllowedPath } from "@/server/security/headers";
import { checkVisitGeo, clearVisitSettingsCache, createVisitIdempotent, getVisit, listVisits, patchVisit, uploadVisitFile, VISIT_LIST_OPTIONS } from "@/server/visits";
import { parseListQuery } from "@/server/http";
import { actors, ID, seed } from "./_seed";

const now = new Date("2026-12-10T12:00:00+05:00");
const visitedAt = new Date("2026-12-10T11:50:00+05:00");
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
const G = { lat: 41.3111457, lng: 69.2797213, accuracyM: 18.4, takenAt: ago(30_000) };
let dir = "";

beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "te-visit-geo-"));
  vi.stubEnv("UPLOAD_DIR", dir);
  await seed();
  await db.update(students).set({ geoLat: 41.31, geoLng: 69.28 }).where(eq(students.id, ID.S1));
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

const fieldOf = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    return String((e as { fields?: Record<string, string> }).fields?.geo ?? (e as Error).message);
  }
  throw new Error("xato kutilgan edi");
};

describe("checkVisitGeo (sof)", () => {
  it("yaroqli fix → yaxlitlangan aniqlik, signal yo'q", () => {
    const r = checkVisitGeo("home", G, visitedAt, now)!;
    expect(r).toMatchObject({ lat: G.lat, lng: G.lng, accuracyM: 18, flags: [] });
  });
  it("lokatsiya majburiy (onlayn turidan tashqari); onlayn → null", () => {
    expect(fieldOf(() => checkVisitGeo("home", null, visitedAt, now))).toMatch(/majburiy/);
    expect(fieldOf(() => checkVisitGeo("dorm", undefined, visitedAt, now))).toMatch(/majburiy/);
    expect(checkVisitGeo("online", null, visitedAt, now)).toBeNull();
  });
  it("eski timestamp (> 3 daq) va kelajak (> 60 s) rad", () => {
    expect(fieldOf(() => checkVisitGeo("home", { ...G, takenAt: ago(3 * 60_000 + 1000) }, visitedAt, now))).toMatch(/3 daqiqadan eski/);
    expect(checkVisitGeo("home", { ...G, takenAt: ago(2 * 60_000 + 50_000) }, visitedAt, now)).not.toBeNull();
    expect(fieldOf(() => checkVisitGeo("home", { ...G, takenAt: ago(-90_000) }, visitedAt, now))).toMatch(/kelajakda/);
  });
  it("aniqlik > 100 m rad", () => {
    expect(fieldOf(() => checkVisitGeo("home", { ...G, accuracyM: 100.5 }, visitedAt, now))).toMatch(/Ochiq joyga chiqing \/ GPS ni yoqing/);
    expect(checkVisitGeo("home", { ...G, accuracyM: 100 }, visitedAt, now)).not.toBeNull();
  });
  it("O'zbekiston chegarasidan (bbox) tashqari rad", () => {
    expect(fieldOf(() => checkVisitGeo("home", { ...G, lat: 55.7558, lng: 37.6173 }, visitedAt, now))).toMatch(/O'zbekiston/);
    expect(fieldOf(() => checkVisitGeo("home", { ...G, lat: 36.5, lng: 67.1 }, visitedAt, now))).toMatch(/O'zbekiston/);
    expect(checkVisitGeo("home", { ...G, lat: 42.4601, lng: 59.6103 }, visitedAt, now)).not.toBeNull(); // Nukus
    expect(checkVisitGeo("home", { ...G, lat: 37.2242, lng: 67.2783 }, visitedAt, now)).not.toBeNull(); // Termiz
  });
  it("onlayn turida geo berilsa ham shu qoidalar", () => {
    expect(fieldOf(() => checkVisitGeo("online", { ...G, accuracyM: 500 }, visitedAt, now))).toMatch(/Aniqlik/);
  });
  it("shubhali signallar: aniqlik 0, yaxlit koordinata, kech fix — rad emas", () => {
    expect(checkVisitGeo("home", { ...G, accuracyM: 0 }, visitedAt, now)!.flags).toEqual(["accuracy_tiny"]);
    expect(checkVisitGeo("home", { ...G, lat: 41.3111, lng: 69.2797 }, visitedAt, now)!.flags).toEqual(["coords_round"]);
    expect(checkVisitGeo("home", G, new Date("2026-12-10T08:00:00+05:00"), now)!.flags).toEqual(["geo_late"]);
  });
});

describe("createVisit: geo + photo_required", () => {
  let first = "";
  it("joylashuvsiz (home) → 422; onlayn → saqlanadi, geo null", async () => {
    await expect(createVisitIdempotent(actors.tutor, { studentId: ID.S1, visitedAt: visitedAt.toISOString(), kind: "home" }, {}, now)).rejects.toMatchObject({ code: "VALIDATION", fields: { geo: expect.any(String) } });
    await expect(
      createVisitIdempotent(actors.tutor, { studentId: ID.S1, visitedAt: visitedAt.toISOString(), kind: "home", geo: { ...G, takenAt: ago(10 * 60_000) } }, {}, now),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    const on = await createVisitIdempotent(actors.tutor, { studentId: ID.S1, visitedAt: visitedAt.toISOString(), kind: "online" }, {}, now);
    expect(on.visit.geo).toBeNull();
  });
  it("yaroqli geo: takenAt, masofa, standart photo_required=true → 'pending', 24 soatdan keyin 'missing'; foto → 'ok'", async () => {
    const { visit } = await createVisitIdempotent(actors.tutor, { studentId: ID.S1, visitedAt: visitedAt.toISOString(), kind: "home", geo: G }, {}, now);
    first = visit.id;
    expect(visit.geo).toMatchObject({ lat: 41.311146, lng: 69.279721, accuracyM: 18, takenAt: G.takenAt });
    expect(visit.geoFlags).toEqual([]);
    expect(visit.photoStatus).toBe("pending");
    expect(visit.far).toBe(false);
    const created = new Date(visit.createdAt).getTime();
    expect((await getVisit(actors.tutor, first, new Date(created + 25 * 3600_000))).photoStatus).toBe("missing");
    const d = await getVisit(actors.tutor, first, now);
    expect(d.studentGeo).toEqual({ lat: 41.31, lng: 69.28 });
    // ro'yxatda talaba nuqtasi chiqmaydi
    const l = await listVisits(actors.tutor, parseListQuery(new URLSearchParams(), VISIT_LIST_OPTIONS), { from: new Date("2026-12-01"), to: now });
    expect(l.items[0]).not.toHaveProperty("studentGeo");
  });
  it("bir xil koordinata takrori → coords_repeat (rad emas)", async () => {
    const { visit } = await createVisitIdempotent(actors.tutor, { studentId: ID.S1, visitedAt: visitedAt.toISOString(), kind: "dorm", geo: { ...G, takenAt: ago(5_000) } }, {}, now);
    expect(visit.geoFlags).toEqual(["coords_repeat"]);
    expect((await getVisit(actors.tutor, visit.id, now)).geoFlags).toEqual(["coords_repeat"]);
  });
  it("photo_required=false (app_settings) → photoStatus null", async () => {
    await db.insert(appSettings).values({ key: "visits.photo_required", value: false });
    clearVisitSettingsCache();
    const { visit } = await createVisitIdempotent(actors.tutor, { studentId: ID.S1, visitedAt: visitedAt.toISOString(), kind: "rent", geo: { ...G, lat: 41.3122334, takenAt: ago(1_000) } }, {}, now);
    expect(visit.photoStatus).toBeNull();
    await db.delete(appSettings).where(eq(appSettings.key, "visits.photo_required"));
    clearVisitSettingsCache();
  });
  it("onlayn tashrifni joyidagi turga o'tkazib bo'lmaydi (geo yo'q)", async () => {
    const { visit } = await createVisitIdempotent(actors.tutor, { studentId: ID.S1, visitedAt: visitedAt.toISOString(), kind: "online", clientRequestId: "e2000000-0000-4000-8000-0000000000bb" }, {}, now);
    await expect(patchVisit(actors.tutor, visit.id, { version: 1, kind: "home" }, {}, now)).rejects.toMatchObject({ code: "VALIDATION", fields: { kind: expect.any(String) } });
  });
  it("foto: klient yuborgan asl EXIF vaqti (kichraytirilgan, EXIF'siz JPEG) ±48 soat → shubhali; yuklangach photoStatus ok", async () => {
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xdb, 0, 4, 0, 0, 0xff, 0xda, 0, 4, 1, 2, 0x11, 0x22, 0xff, 0xd9]);
    const f = (n: string) => new File([jpeg as BlobPart], n, { type: "image/jpeg" });
    const old = await uploadVisitFile(actors.tutor, first, "photo", f("a.jpg"), {}, now, new Date("2026-12-07T10:00:00+05:00"));
    expect(old).toMatchObject({ takenSuspicious: true, takenAt: "2026-12-07T05:00:00.000Z" });
    const fresh = await uploadVisitFile(actors.tutor, first, "photo", f("b.jpg"), {}, now, new Date("2026-12-10T11:49:00+05:00"));
    expect(fresh.takenSuspicious).toBe(false);
    const future = await uploadVisitFile(actors.tutor, first, "photo", f("c.jpg"), {}, now, new Date("2026-12-13T11:49:00+05:00"));
    expect(future.takenAt).toBeNull(); // kelajakdagi klient vaqti qabul qilinmaydi
    expect((await getVisit(actors.tutor, first, now)).photoStatus).toBe("ok");
  });
});

describe("CSP (D-118): Yandex domenlari faqat /visits sahifalarida", () => {
  it("maps=true → script/img/connect/frame/style; aks holda yo'q", () => {
    const n = generateNonce();
    const on = buildCsp(n, { dev: false, maps: true });
    expect(on).toMatch(/script-src [^;]*https:\/\/api-maps\.yandex\.ru/);
    expect(on).toMatch(/img-src [^;]*https:\/\/\*\.maps\.yandex\.net/);
    expect(on).toMatch(/connect-src [^;]*https:\/\/api-maps\.yandex\.ru/);
    expect(on).toMatch(/frame-src https:\/\/api-maps\.yandex\.ru https:\/\/yandex\.uz https:\/\/yandex\.ru/);
    expect(on).not.toMatch(/script-src [^;]*yandex\.uz/);
    expect(on).toMatch(/style-src [^;]*blob:/);
    expect(on).not.toContain("unsafe-eval");
    const off = buildCsp(n, { dev: false });
    expect(off).not.toContain("yandex");
    expect(mapsAllowedPath("/visits/new")).toBe(true);
    expect(mapsAllowedPath("/visits")).toBe(true);
    expect(mapsAllowedPath("/visitsx")).toBe(false);
    expect(mapsAllowedPath("/dashboard")).toBe(false);
  });
});

describe("kalitsiz Yandex vidjeti", () => {
  it("iframe src: ll=lng,lat; tashrif qizil, talaba ko'k nuqta", async () => {
    const { widgetSrc } = await import("@/components/visits/mapWidget");
    expect(widgetSrc([{ lat: 41.3111457, lng: 69.2797213, label: "t", tone: "visit" }])).toBe("https://yandex.uz/map-widget/v1/?ll=69.279721,41.311146&z=17&pt=69.279721,41.311146,pm2rdm");
    expect(widgetSrc([{ lat: 41.3, lng: 69.2, label: "t", tone: "visit" }, { lat: 41.31, lng: 69.28, label: "s", tone: "student" }])).toBe(
      "https://yandex.uz/map-widget/v1/?ll=69.200000,41.300000&z=17&pt=69.200000,41.300000,pm2rdm~69.280000,41.310000,pm2blm",
    );
  });
});
