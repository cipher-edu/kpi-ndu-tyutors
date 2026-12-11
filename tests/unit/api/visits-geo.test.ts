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
import {
  checkPhotoCapture,
  checkVisitGeo,
  clearVisitSettingsCache,
  createVisitIdempotent,
  getVisit,
  issueCaptureToken,
  listVisitFiles,
  listVisits,
  patchVisit,
  uploadVisitFile,
  verifyCaptureToken,
  VISIT_LIST_OPTIONS,
} from "@/server/visits";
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
  it("D-119: foto faqat jonli kamera metadata'si bilan (source majburiy → 400); akt photo_required'ni qanoatlantirmaydi", async () => {
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xdb, 0, 4, 0, 0, 0xff, 0xda, 0, 4, 1, 2, 0x11, 0x22, 0xff, 0xd9]);
    const f = (n: string) => new File([jpeg as BlobPart], n, { type: "image/jpeg" });
    const rnow = new Date();
    const tok = issueCaptureToken(ID.U_T1, first, new Date(rnow.getTime() - 5_000));
    // Akt (fayldan) — qabul, lekin foto hisoblanmaydi
    await uploadVisitFile(actors.tutor, first, "act", f("akt.jpg"), {}, rnow);
    expect((await getVisit(actors.tutor, first, rnow)).photoStatus).toBe("pending");
    // source yo'q / galereya → 400
    await expect(uploadVisitFile(actors.tutor, first, "photo", f("a.jpg"), {}, rnow)).rejects.toMatchObject({ code: "VALIDATION", status: 400, message: expect.stringMatching(/live_camera/) });
    await expect(uploadVisitFile(actors.tutor, first, "photo", f("a.jpg"), {}, rnow, { source: "gallery", capturedAt: rnow.toISOString(), token: tok })).rejects.toMatchObject({ status: 400 });
    // capturedAt oynadan tashqari (yaratilishdan 20 daqiqa oldin) → 400
    await expect(
      uploadVisitFile(actors.tutor, first, "photo", f("a.jpg"), {}, rnow, { source: "live_camera", capturedAt: new Date(rnow.getTime() - 20 * 60_000).toISOString(), token: tok }),
    ).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/15 daqiqa/) });
    // Yaroqli: GPS ~500 m uzoqda → qabul, "photo_far" belgisi
    const far = await uploadVisitFile(actors.tutor, first, "photo", f("b.jpg"), {}, rnow, { source: "live_camera", capturedAt: rnow.toISOString(), lat: G.lat + 0.0045, lng: G.lng, accuracyM: 12.4, token: tok });
    expect(far).toMatchObject({ source: "live_camera", captureAccuracyM: 12, captureFlags: ["photo_far"], takenAt: rnow.toISOString() });
    expect(far.captureDistanceM).toBeGreaterThan(450);
    const near = await uploadVisitFile(actors.tutor, first, "photo", f("c.jpg"), {}, rnow, { source: "live_camera", capturedAt: rnow.toISOString(), lat: G.lat + 0.0005, lng: G.lng, accuracyM: 8, token: tok });
    expect(near.captureFlags).toEqual([]);
    expect(near.captureDistanceM).toBeLessThan(100);
    const list = await listVisitFiles(actors.tutor, first, rnow);
    expect(list.items.filter((x) => x.kind === "photo").map((x) => x.captureFlags)).toEqual([["photo_far"], []]);
    expect((await getVisit(actors.tutor, first, rnow)).photoStatus).toBe("ok");
    // Bir martalik: shu token boshqa tashrifda — rad
    const { visit: other } = await createVisitIdempotent(actors.tutor, { studentId: ID.S1, visitedAt: visitedAt.toISOString(), kind: "online" }, {}, now);
    const reuseNew = issueCaptureToken(ID.U_T1, "new", new Date(rnow.getTime() - 60_000));
    await uploadVisitFile(actors.tutor, first, "photo", f("d.jpg"), {}, rnow, { source: "live_camera", capturedAt: rnow.toISOString(), token: reuseNew }).catch(() => null);
    await expect(uploadVisitFile(actors.tutor, other.id, "photo", f("e.jpg"), {}, new Date(), { source: "live_camera", capturedAt: new Date().toISOString(), token: reuseNew })).rejects.toMatchObject({
      status: 400,
      message: expect.stringMatching(/boshqa tashrifda/),
    });
  });
});

describe("D-119 checkPhotoCapture / capture token (sof)", () => {
  const created = new Date("2026-12-10T12:00:00+05:00");
  const V = "e3000000-0000-4000-8000-000000000001";
  const visit = { id: V, createdAt: created, geo: { lat: 41.3111457, lng: 69.2797213 } };
  const at = (ms: number) => new Date(created.getTime() + ms);
  const tok = (scope = V, iat = at(-60_000), user = ID.U_T1) => issueCaptureToken(user, scope, iat);
  const cap = (o: Partial<{ source: string | null; capturedAt: string | null; token: string | null; lat: number; lng: number; accuracyM: number }> = {}) => ({
    source: "live_camera",
    capturedAt: at(0).toISOString(),
    token: tok(),
    ...o,
  });
  const run = (c: ReturnType<typeof cap> | null, now = at(30_000), v: typeof visit | (Omit<typeof visit, "geo"> & { geo: null }) = visit) =>
    checkPhotoCapture(c, { userId: ID.U_T1, visit: v, now });
  const msg = (fn: () => unknown): string => {
    try {
      fn();
    } catch (e) {
      expect((e as { status?: number }).status).toBe(400);
      return (e as Error).message;
    }
    throw new Error("xato kutilgan edi");
  };

  it("source=live_camera majburiy", () => {
    expect(msg(() => run(null))).toMatch(/live_camera/);
    expect(msg(() => run(cap({ source: null })))).toMatch(/live_camera/);
    expect(msg(() => run(cap({ source: "file" })))).toMatch(/live_camera/);
  });
  it("capturedAt oynasi: yaratilishdan −15 daqiqa … +24 soat, kelajak emas", () => {
    expect(msg(() => run(cap({ capturedAt: null })))).toMatch(/capturedAt/);
    expect(msg(() => run(cap({ capturedAt: "kecha" })))).toMatch(/capturedAt/);
    expect(msg(() => run(cap({ capturedAt: at(-15 * 60_000 - 1000).toISOString(), token: tok(V, at(-20 * 60_000)) })))).toMatch(/15 daqiqa oldin — 24 soat keyin/);
    expect(run(cap({ capturedAt: at(-14 * 60_000).toISOString(), token: tok(V, at(-20 * 60_000)) })).capturedAt).toEqual(at(-14 * 60_000));
    const late = at(24 * 3600_000 + 60_000);
    expect(msg(() => run(cap({ capturedAt: late.toISOString() }), new Date(late.getTime() + 1000)))).toMatch(/24 soat keyin/);
    expect(run(cap({ capturedAt: at(23 * 3600_000).toISOString(), token: tok(V, at(22 * 3600_000)) }), at(23 * 3600_000 + 5000)).flags).toEqual(["photo_no_gps"]);
    expect(msg(() => run(cap({ capturedAt: at(5 * 60_000).toISOString() }), at(60_000)))).toMatch(/kelajakda/);
  });
  it("capture token: imzo, egasi, tashrif, 'new' (tashrif token'dan keyin), 24 soat, suratdan oldin berilgan", () => {
    const ctx = { userId: ID.U_T1, visitId: V, visitCreatedAt: created, now: at(30_000) };
    expect(verifyCaptureToken(tok(), ctx).nonce).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(msg(() => run(cap({ token: null })))).toMatch(/sahifani yangilang/);
    const t = tok();
    const forged = t.slice(0, -2) + (t.endsWith("AA") ? "BB" : "AA");
    expect(msg(() => run(cap({ token: forged })))).toMatch(/yaroqsiz/);
    expect(msg(() => run(cap({ token: tok(V, at(-60_000), ID.U_DEAN) })))).toMatch(/yaroqsiz/);
    expect(msg(() => run(cap({ token: tok("e3000000-0000-4000-8000-000000000002") })))).toMatch(/yaroqsiz/);
    // "new": tashrif token berilgandan keyin yaratilgan bo'lsa — ha; oldin yaratilgan tashrifga — yo'q
    expect(run(cap({ token: tok("new", at(-5 * 60_000)) })).nonce).toBeTruthy();
    expect(msg(() => run(cap({ token: tok("new", at(5 * 60_000)), capturedAt: at(6 * 60_000).toISOString() }), at(7 * 60_000)))).toMatch(/yaroqsiz/);
    // 24 soatdan eski token
    expect(msg(() => run(cap({ capturedAt: at(20 * 3600_000).toISOString(), token: tok(V, at(-5 * 3600_000)) }), at(20 * 3600_000)))).toMatch(/muddati/);
    // surat token (sahifa) ochilishidan oldin olingan
    expect(msg(() => run(cap({ capturedAt: at(-5 * 60_000).toISOString(), token: tok(V, at(-60_000)) })))).toMatch(/sahifa ochilishidan oldin/);
  });
  it("surat GPS'i tashrif nuqtasidan > 300 m → 'photo_far' (rad emas); GPS yo'q → 'photo_no_gps'; onlayn (geo yo'q) → belgisiz", () => {
    const far = run(cap({ lat: 41.3111457 + 0.003, lng: 69.2797213, accuracyM: 9 }));
    expect(far.flags).toEqual(["photo_far"]);
    expect(far.distanceM).toBeGreaterThan(300);
    const edge = run(cap({ lat: 41.3111457 + 0.0026, lng: 69.2797213, accuracyM: 9 }));
    expect(edge.distanceM).toBeLessThanOrEqual(300);
    expect(edge.flags).toEqual([]);
    expect(run(cap()).flags).toEqual(["photo_no_gps"]);
    expect(run(cap(), at(30_000), { ...visit, geo: null }).flags).toEqual([]);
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
    // Vidjet iframe'i hamma sahifada (client-side o'tish), boshqa Yandex ruxsatlari yo'q
    expect(off).toMatch(/frame-src https:\/\/yandex\.uz https:\/\/yandex\.ru;/);
    expect(off).not.toMatch(/(script|img|connect)-src [^;]*yandex/);
    expect(off).not.toContain("api-maps");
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
