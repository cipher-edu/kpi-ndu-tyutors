/**
 * D-118: tyutor tashrif formasi — GPS (Playwright `geolocation` + ruxsat), aniqlik > 100 m bloklanadi, koordinata maydonlari
 * yashirin (qo'lda kiritib/surib bo'lmaydi), Yandex kaliti yo'q holati, 390/1440 px.
 * D-119: surat FAQAT ilova ichidagi jonli kameradan (getUserMedia) — Chromium `--use-fake-device-for-media-stream` +
 * `--use-fake-ui-for-media-stream` (playwright.config: faqat shu spec), galereya/fayl input'i yo'q, ruxsat rad etilsa xabar,
 * Permissions-Policy camera=(self) faqat /visits*, API'ga to'g'ridan foto (source'siz) → 400.
 * YOZADI: tashriflar FAQAT `dev:` tyutor nomidan, oxirida `api/dev/kpi-test` cleanup bilan o'chiriladi.
 */
import { request, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { API_TIMEOUT, BASE, devToken, loginAs, trackConsole } from "./helpers";
import { expect, skipWithoutToken, test } from "./fixture";

skipWithoutToken();
test.describe.configure({ mode: "serial" });

/** 1×1 PNG (haqiqiy, dekodlanadi). */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

/** Dev server: gidratatsiyadan oldingi bosish yo'qoladi — forma tugmasiga React ulanguncha kutish. */
async function hydrated(page: Page) {
  await page.waitForFunction(() => {
    const b = document.querySelector('[data-testid="visit-files"] button');
    return !!b && Object.keys(b).some((k) => k.startsWith("__reactProps"));
  });
}

/** Galereya/fayldan surat tanlash yo'li yo'q: yagona fayl input'i — akt (capture yo'q). */
async function expectNoGalleryInput(page: Page) {
  await expect(page.locator("#visit-photos")).toHaveCount(0);
  await expect(page.locator("input[type=file][capture]")).toHaveCount(0);
  const inputs = page.locator("input[type=file]");
  await expect(inputs).toHaveCount(1);
  await expect(inputs.first()).toHaveAttribute("id", "visit-acts");
  await expect(inputs.first()).toHaveAttribute("aria-label", "Akt fayli");
}

/** Jonli kamera: panel ochiladi, real kadr (videoWidth > 0), "Suratga olish". */
async function shoot(page: Page, n: number) {
  const open = page.getByRole("button", { name: /Kamerani ochish|Yana surat olish/ });
  if (await open.count()) await open.click();
  // Ruxsat holati ko'rsatiladi; "Kamerani yoqish" (user gesture) → getUserMedia
  await expect(page.getByTestId("camera-permission")).toHaveAttribute("data-state", /prompt|granted/);
  const enable = page.getByRole("button", { name: "Kamerani yoqish" });
  if (await enable.count()) await enable.click();
  const video = page.getByTestId("camera-video");
  await expect(video).toBeVisible();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 20_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(350);
  await page.getByRole("button", { name: "Suratga olish" }).click();
  await expect(page.getByRole("img", { name: `Surat ${n}` })).toBeVisible();
}
const HERE = { latitude: 41.3111457, longitude: 69.2797213 };

let api: APIRequestContext;
let devTutorId = "";
const since = new Date(Date.now() - 60_000).toISOString();

async function findDevTutor(req: APIRequestContext): Promise<string> {
  await loginAs(req, { role: "superadmin" });
  const r = await req.get(`${BASE}/api/v1/tutors?size=200&filter[active]=true`, { timeout: API_TIMEOUT });
  const tutors = ((await r.json()) as { data: { id: string; userId: string | null; studentCount: number }[] }).data.filter((t) => t.studentCount > 0);
  const h = { "x-dev-token": devToken()!, Origin: BASE };
  // Avval allaqachon `dev:` user'ga bog'langan tyutor; yo'q bo'lsa — user'i yo'q tyutor (dev-login `dev:tutor:<id>` yaratadi).
  for (const t of tutors.filter((x) => x.userId)) {
    const d = await req.get(`${BASE}/api/dev/kpi-test?tutor=${t.id}`, { headers: h, timeout: API_TIMEOUT });
    if (d.ok() && ((await d.json()) as { dev: boolean }).dev) return t.id;
  }
  const free = tutors.find((x) => !x.userId);
  if (!free) throw new Error("dev tyutor topilmadi");
  return free.id;
}

async function tutorContext(browser: Browser, viewport: { width: number; height: number }, accuracy: number): Promise<BrowserContext> {
  const ctx = await browser.newContext({ viewport, geolocation: { ...HERE, accuracy }, permissions: ["geolocation", "camera"], locale: "uz-UZ", timezoneId: "Asia/Tashkent" });
  const who = await loginAs(ctx, { role: "tutor", tutor: devTutorId });
  expect(who.tutorId).toBe(devTutorId);
  return ctx;
}

test.beforeAll(async () => {
  api = await request.newContext({ baseURL: BASE, timeout: API_TIMEOUT });
  devTutorId = await findDevTutor(api);
  const d = await api.get(`${BASE}/api/dev/kpi-test?tutor=${devTutorId}`, { headers: { "x-dev-token": devToken()!, Origin: BASE } });
  expect(((await d.json()) as { dev: boolean }).dev, "faqat dev: tyutor").toBe(true);
});

test.afterAll(async () => {
  if (devTutorId) {
    const r = await api.post(`${BASE}/api/dev/kpi-test?cleanup=${devTutorId}&since=${encodeURIComponent(since)}`, { headers: { "x-dev-token": devToken()!, Origin: BASE }, timeout: API_TIMEOUT });
    expect(r.status(), "cleanup").toBe(200);
  }
  await api?.dispose();
});

test("1440: GPS → aniqlik, yashirin koordinata, kalitsiz holat, jonli kamera surati bilan saqlash → tafsilot", async ({ browser }) => {
  const ctx = await tutorContext(browser, { width: 1440, height: 900 }, 15);
  const page = await ctx.newPage();
  const errors = trackConsole(page);
  const res = await page.goto("/visits/new", { waitUntil: "domcontentloaded" });
  await hydrated(page);
  // D-119: Permissions-Policy — kamera/GPS faqat /visits* da
  expect(res?.headers()["permissions-policy"]).toContain("camera=(self)");
  expect(res?.headers()["permissions-policy"]).toContain("geolocation=(self)");
  await expect(page.getByRole("heading", { level: 1, name: "Tashrif qo'shish" })).toBeVisible();

  // Koordinata qo'lda kiritilmaydi: geo maydonlari faqat yashirin
  await expect(page.locator('input[name^="geo"]:not([type="hidden"])')).toHaveCount(0);
  await expect(page.getByLabel(/kenglik|uzunlik|latitude|longitude/i)).toHaveCount(0);

  await page.locator("select[name=studentId]").selectOption({ index: 1 });
  await page.locator("select[name=kind]").selectOption("home");

  // Joylashuvsiz saqlash bloklanadi
  // Dev server gidratatsiyasi kechikishi mumkin — xabar chiqquncha qayta bosiladi.
  await expect(async () => {
    await page.getByRole("button", { name: "Tashrifni saqlash" }).click();
    await expect(page.getByText("Joylashuv aniqlanmagan").first()).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/visits\/new$/);

  await page.getByRole("button", { name: "Joylashuvni aniqlash" }).click();
  await expect(page.getByTestId("geo-accuracy")).toContainText("±15 m");
  await expect(page.locator('input[name="geoLat"]')).toHaveAttribute("type", "hidden");
  await expect(page.locator('input[name="geoLat"]')).toHaveValue(String(HERE.latitude));
  await expect(page.locator('input[name="geoTakenAt"]')).toHaveValue(/^\d{4}-\d{2}-\d{2}T/);

  // Yandex kaliti sozlanmagan (dev) — aniq holat + koordinata matni; boshqa provayder yo'q
  const noKey = page.getByTestId("map-no-key");
  if (await noKey.count()) {
    await expect(noKey).toContainText("Yandex xarita kaliti sozlanmagan (Sozlamalar → Integratsiyalar)");
    await expect(page.getByTestId("map-coords")).toContainText("41.311146, 69.279721");
    // Bepul kalitsiz vidjet: GPS nuqtasi bilan, sandbox, havola
    const w = page.getByTestId("yandex-widget");
    await expect(w).toHaveAttribute("src", "https://yandex.uz/map-widget/v1/?ll=69.279721,41.311146&z=17&pt=69.279721,41.311146,pm2rdm");
    await expect(w).toHaveAttribute("sandbox", "allow-scripts allow-same-origin");
    await expect(w).toHaveAttribute("referrerpolicy", "no-referrer");
    await expect(page.getByRole("link", { name: "Yandex Xaritada ochish" })).toHaveAttribute("href", "https://yandex.uz/maps/?pt=69.279721,41.311146&z=17&l=map");
  }
  await expect(page.locator('script[src*="openstreetmap"], script[src*="google"], script[src*="leaflet"]')).toHaveCount(0);

  // Surat majburiy (standart photo_required=true) — suratsiz bloklanadi
  await page.getByRole("button", { name: "Tashrifni saqlash" }).click();
  await expect(page.getByText(/Kamida 1 ta surat oling/)).toBeVisible();

  // D-119: galereya/fayl input'i yo'q — faqat jonli kamera
  await expectNoGalleryInput(page);
  await shoot(page, 1);
  await shoot(page, 2);
  await page.getByRole("button", { name: "Kamerani yopish" }).click();
  await expect(page.getByTestId("camera-video")).toHaveCount(0);
  // Kamera oqimi to'xtatilgan (track.stop) — sahifada faol video track yo'q
  expect(await page.evaluate(() => [...document.querySelectorAll("video")].some((v) => (v.srcObject as MediaStream | null)?.getTracks().some((t) => t.readyState === "live")))).toBe(false);

  await page.getByRole("button", { name: "Tashrifni saqlash" }).click();
  await expect(page).toHaveURL(/\/visits\/[0-9a-f-]{36}$/, { timeout: 120_000 });
  await expect(page.getByText(/Aniq ±15 m/)).toBeVisible();
  await expect(page.getByText("GPS vaqti")).toBeVisible();
  await expect(page.getByText(/Foto: 2 \/ 5/)).toBeVisible();
  // D-119: suratlar yonida "Jonli kamera · HH:MM · ±m" belgisi
  await expect(page.getByTestId("live-camera-badge")).toHaveCount(2);
  await expect(page.getByTestId("live-camera-badge").first()).toHaveText(/^Jonli kamera · \d{2}:\d{2} · ±15 m$/);
  await expect(page.locator("input[type=file][accept*='image/webp']")).toHaveCount(0);
  // Tafsilot: doim kalitsiz bepul vidjet (JS API emas)
  await expect(page.getByTestId("yandex-widget")).toHaveAttribute("src", /^https:\/\/yandex\.uz\/map-widget\/v1\/\?ll=69\.279721,41\.311146&z=17&pt=69\.279721,41\.311146,pm2rdm/);
  await expect(page.locator('script[src*="api-maps.yandex.ru"]')).toHaveCount(0);
  expect(errors).toEqual([]);
  await ctx.close();
});

test("390: aniqlik > 100 m → saqlash bloklanadi, gorizontal skroll yo'q", async ({ browser }) => {
  const ctx = await tutorContext(browser, { width: 390, height: 844 }, 450);
  const page = await ctx.newPage();
  const errors = trackConsole(page);
  await page.goto("/visits/new", { waitUntil: "domcontentloaded" });
  await hydrated(page);
  await page.locator("select[name=studentId]").selectOption({ index: 1 });
  await page.locator("select[name=kind]").selectOption("dorm");
  await page.getByRole("button", { name: "Joylashuvni aniqlash" }).click();
  await expect(page.getByTestId("geo-accuracy")).toContainText("±450 m");
  await expect(page.getByTestId("geo-problem")).toContainText("Ochiq joyga chiqing / GPS ni yoqing");
  await expectNoGalleryInput(page);
  await shoot(page, 1);
  await page.getByRole("button", { name: "Tashrifni saqlash" }).click();
  await expect(page).toHaveURL(/\/visits\/new$/);
  // Kamera paneli ochiq holda ham gorizontal skroll yo'q
  await expect(page.getByTestId("camera-video")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  // Onlayn turi — joylashuv talab qilinmaydi
  await page.locator("select[name=kind]").selectOption("online");
  await expect(page.getByText("Onlayn tashrif uchun joylashuv yuborilmaydi.")).toBeVisible();
  await expect(page.locator('input[name^="geo"]')).toHaveCount(0);
  expect(errors).toEqual([]);
  await ctx.close();
});

async function deniedPage(browser: Browser, error: { name: string; message: string }) {
  const ctx = await tutorContext(browser, { width: 390, height: 844 }, 15);
  // Kamera sayt ruxsati berilmagan ("prompt") + getUserMedia rad (soxta UI doim ruxsat beradi — shuning uchun stub).
  await ctx.clearPermissions();
  await ctx.grantPermissions(["geolocation"]);
  await ctx.addInitScript((err) => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException(err.message, err.name));
  }, error);
  const page = await ctx.newPage();
  await page.goto("/visits/new", { waitUntil: "domcontentloaded" });
  await hydrated(page);
  await page.getByRole("button", { name: "Kamerani ochish" }).click();
  // Headless Chromium berilmagan ruxsatni "denied" deb beradi (oddiy brauzerda "prompt").
  await expect(page.getByTestId("camera-permission")).toHaveAttribute("data-state", /prompt|denied/);
  await expect(page.getByTestId("camera-permission")).toContainText(/so'raladi|rad etilgan/);
  await page.getByRole("button", { name: "Kamerani yoqish" }).click();
  await expect(page.getByText("Kameraga ruxsat bering")).toBeVisible();
  await expect(page.getByRole("button", { name: "Qayta urinish" })).toBeVisible();
  return { ctx, page };
}

test("390: kameraga ruxsat rad etilsa — 'Kameraga ruxsat bering' + ko'rsatma, suratsiz saqlash bloklanadi", async ({ browser }) => {
  const { ctx, page } = await deniedPage(browser, { name: "NotAllowedError", message: "Permission denied" });
  await expect(page.getByTestId("camera-error")).toHaveAttribute("data-kind", "denied");
  await expect(page.getByTestId("camera-error")).toContainText("Ruxsat berish");
  await expect(page.getByText(/Maxfiylik va xavfsizlik → Kamera/).first()).toBeVisible();
  await page.locator("select[name=studentId]").selectOption({ index: 1 });
  await page.locator("select[name=kind]").selectOption("home");
  await page.getByRole("button", { name: "Joylashuvni aniqlash" }).click();
  await expect(page.getByTestId("geo-accuracy")).toContainText("±15 m");
  await page.getByRole("button", { name: "Tashrifni saqlash" }).click();
  await expect(page.getByText(/Kamida 1 ta surat oling/)).toBeVisible();
  await expect(page).toHaveURL(/\/visits\/new$/);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await ctx.close();
});

test("macOS tizim darajasida rad (NotAllowedError 'by system') → Tizim sozlamalari ko'rsatmasi; kamera yo'q → NotFound", async ({ browser }) => {
  const a = await deniedPage(browser, { name: "NotAllowedError", message: "Permission denied by system" });
  await expect(a.page.getByTestId("camera-error")).toHaveAttribute("data-kind", "system");
  await expect(a.page.getByTestId("camera-error")).toContainText("Tizim sozlamalari → Maxfiylik va xavfsizlik → Kamera → Google Chrome");
  await a.ctx.close();
  const b = await deniedPage(browser, { name: "NotFoundError", message: "Requested device not found" });
  await expect(b.page.getByTestId("camera-error")).toHaveAttribute("data-kind", "nodevice");
  await b.ctx.close();
});

test("kompyuter: facingMode 'environment' cheklovi rad etilsa — istalgan kameraga qaytadi (FaceTime)", async ({ browser }) => {
  const ctx = await tutorContext(browser, { width: 1440, height: 900 }, 15);
  await ctx.addInitScript(() => {
    const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    (window as unknown as { __gum: unknown[] }).__gum = [];
    navigator.mediaDevices.getUserMedia = (c?: MediaStreamConstraints) => {
      (window as unknown as { __gum: unknown[] }).__gum.push(c);
      const v = c?.video;
      if (v && typeof v === "object" && "facingMode" in v) return Promise.reject(new DOMException("facingMode", "OverconstrainedError"));
      return orig(c);
    };
  });
  const page = await ctx.newPage();
  await page.goto("/visits/new", { waitUntil: "domcontentloaded" });
  await hydrated(page);
  await shoot(page, 1);
  const calls = await page.evaluate(() => (window as unknown as { __gum: unknown[] }).__gum);
  expect(calls).toEqual([{ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 } }, audio: false }, { video: true, audio: false }]);
  await ctx.close();
});

test("API: tayyor faylni to'g'ridan foto sifatida yuborish (source/token'siz) → 400; akt — mumkin", async ({ browser }) => {
  const ctx = await tutorContext(browser, { width: 1440, height: 900 }, 15);
  const students = await ctx.request.get(`${BASE}/api/v1/tutors/${devTutorId}/students?size=1`, { timeout: API_TIMEOUT });
  const studentId = ((await students.json()) as { data: { id: string }[] }).data[0].id;
  const v = await ctx.request.post(`${BASE}/api/v1/visits`, { data: { studentId, visitedAt: new Date().toISOString(), kind: "online" }, headers: { Origin: BASE }, timeout: API_TIMEOUT });
  expect(v.status()).toBe(201);
  const id = ((await v.json()) as { data: { id: string } }).data.id;
  const up = (multipart: Record<string, string | { name: string; mimeType: string; buffer: Buffer }>) =>
    ctx.request.post(`${BASE}/api/v1/visits/${id}/files`, { multipart, headers: { Origin: BASE }, timeout: API_TIMEOUT });
  const file = { name: "galereya.png", mimeType: "image/png", buffer: PNG };
  const plain = await up({ kind: "photo", file });
  expect(plain.status()).toBe(400);
  expect(((await plain.json()) as { error: { message: string } }).error.message).toMatch(/live_camera/);
  const forged = await up({ kind: "photo", file, source: "live_camera", capturedAt: new Date().toISOString(), captureToken: "c1.soxta" });
  expect(forged.status()).toBe(400);
  expect(((await forged.json()) as { error: { message: string } }).error.message).toMatch(/Surat sessiyasi/);
  const act = await up({ kind: "act", file: { name: "akt.png", mimeType: "image/png", buffer: PNG } });
  expect(act.status()).toBe(201);
  // Boshqa sahifalarda kamera yopiq
  const dash = await ctx.request.get(`${BASE}/dashboard`, { maxRedirects: 0, timeout: API_TIMEOUT });
  expect(dash.headers()["permissions-policy"]).toContain("camera=()");
  await ctx.close();
});

test("API: eski GPS vaqti / O'zbekistondan tashqari → 400 (server ham tekshiradi)", async ({ browser }) => {
  const ctx = await tutorContext(browser, { width: 1440, height: 900 }, 15);
  const students = await ctx.request.get(`${BASE}/api/v1/tutors/${devTutorId}/students?size=1`, { timeout: API_TIMEOUT });
  const studentId = ((await students.json()) as { data: { id: string }[] }).data[0].id;
  const body = (geo: Record<string, unknown>) => ({ studentId, visitedAt: new Date().toISOString(), kind: "home", geo });
  const post = (b: unknown) => ctx.request.post(`${BASE}/api/v1/visits`, { data: b, headers: { Origin: BASE }, timeout: API_TIMEOUT });
  const stale = await post(body({ lat: 41.3111457, lng: 69.2797213, accuracyM: 10, takenAt: new Date(Date.now() - 5 * 60_000).toISOString() }));
  expect(stale.status()).toBe(400);
  expect(((await stale.json()) as { error: { fields: Record<string, string> } }).error.fields.geo).toMatch(/3 daqiqadan eski/);
  const abroad = await post(body({ lat: 55.7558123, lng: 37.6173123, accuracyM: 10, takenAt: new Date().toISOString() }));
  expect(abroad.status()).toBe(400);
  const coarse = await post(body({ lat: 41.3111457, lng: 69.2797213, accuracyM: 250, takenAt: new Date().toISOString() }));
  expect(coarse.status()).toBe(400);
  const none = await post({ studentId, visitedAt: new Date().toISOString(), kind: "home" });
  expect(none.status()).toBe(400);
  await ctx.close();
});
