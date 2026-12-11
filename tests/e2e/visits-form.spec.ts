/**
 * D-118: tyutor tashrif formasi — GPS (Playwright `geolocation` + ruxsat), aniqlik > 100 m bloklanadi, koordinata maydonlari
 * yashirin (qo'lda kiritib/surib bo'lmaydi), Yandex kaliti yo'q holati, surat shu formada (kamera input'i), 390/1440 px.
 * YOZADI: tashriflar FAQAT `dev:` tyutor nomidan, oxirida `api/dev/kpi-test` cleanup bilan o'chiriladi.
 */
import { request, type APIRequestContext, type Browser, type BrowserContext } from "@playwright/test";
import { API_TIMEOUT, BASE, devToken, loginAs, trackConsole } from "./helpers";
import { expect, skipWithoutToken, test } from "./fixture";

skipWithoutToken();
test.describe.configure({ mode: "serial" });

/** 1×1 PNG (haqiqiy, dekodlanadi). */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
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
  const ctx = await browser.newContext({ viewport, geolocation: { ...HERE, accuracy }, permissions: ["geolocation"], locale: "uz-UZ", timezoneId: "Asia/Tashkent" });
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

test("1440: GPS → aniqlik, yashirin koordinata, kalitsiz holat, surat bilan saqlash → tafsilot", async ({ browser }) => {
  const ctx = await tutorContext(browser, { width: 1440, height: 900 }, 15);
  const page = await ctx.newPage();
  const errors = trackConsole(page);
  await page.goto("/visits/new", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { level: 1, name: "Tashrif qo'shish" })).toBeVisible();

  // Koordinata qo'lda kiritilmaydi: geo maydonlari faqat yashirin
  await expect(page.locator('input[name^="geo"]:not([type="hidden"])')).toHaveCount(0);
  await expect(page.getByLabel(/kenglik|uzunlik|latitude|longitude/i)).toHaveCount(0);

  await page.locator("select[name=studentId]").selectOption({ index: 1 });
  await page.locator("select[name=kind]").selectOption("home");

  // Joylashuvsiz saqlash bloklanadi
  await page.getByRole("button", { name: "Tashrifni saqlash" }).click();
  await expect(page.getByText("Joylashuv aniqlanmagan").first()).toBeVisible();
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
  const needPhoto = page.getByText("Kamida 1 ta surat oling.");
  const photoRequired = (await needPhoto.count()) > 0;

  // Kamera input'i: accept=image/*, capture=environment, multiple
  const photos = page.locator("#visit-photos");
  await expect(photos).toHaveAttribute("accept", "image/*");
  await expect(photos).toHaveAttribute("capture", "environment");
  await expect(photos).toHaveAttribute("multiple", "");
  await photos.setInputFiles({ name: "kamera.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByRole("img", { name: "Surat 1" })).toBeVisible();

  await page.getByRole("button", { name: "Tashrifni saqlash" }).click();
  await expect(page).toHaveURL(/\/visits\/[0-9a-f-]{36}$/, { timeout: 120_000 });
  await expect(page.getByText(/Aniq ±15 m/)).toBeVisible();
  await expect(page.getByText("GPS vaqti")).toBeVisible();
  await expect(page.getByText(/Foto: 1 \/ 5/)).toBeVisible();
  // Tafsilot: doim kalitsiz bepul vidjet (JS API emas)
  await expect(page.getByTestId("yandex-widget")).toHaveAttribute("src", /^https:\/\/yandex\.uz\/map-widget\/v1\/\?ll=69\.279721,41\.311146&z=17&pt=69\.279721,41\.311146,pm2rdm/);
  await expect(page.locator('script[src*="api-maps.yandex.ru"]')).toHaveCount(0);
  expect(photoRequired).toBe(true);
  expect(errors).toEqual([]);
  await ctx.close();
});

test("390: aniqlik > 100 m → saqlash bloklanadi, gorizontal skroll yo'q", async ({ browser }) => {
  const ctx = await tutorContext(browser, { width: 390, height: 844 }, 450);
  const page = await ctx.newPage();
  const errors = trackConsole(page);
  await page.goto("/visits/new", { waitUntil: "domcontentloaded" });
  await page.locator("select[name=studentId]").selectOption({ index: 1 });
  await page.locator("select[name=kind]").selectOption("dorm");
  await page.getByRole("button", { name: "Joylashuvni aniqlash" }).click();
  await expect(page.getByTestId("geo-accuracy")).toContainText("±450 m");
  await expect(page.getByTestId("geo-problem")).toContainText("Ochiq joyga chiqing / GPS ni yoqing");
  await page.locator("#visit-photos").setInputFiles({ name: "k.png", mimeType: "image/png", buffer: PNG });
  await page.getByRole("button", { name: "Tashrifni saqlash" }).click();
  await expect(page).toHaveURL(/\/visits\/new$/);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  // Onlayn turi — joylashuv talab qilinmaydi
  await page.locator("select[name=kind]").selectOption("online");
  await expect(page.getByText("Onlayn tashrif uchun joylashuv yuborilmaydi.")).toBeVisible();
  await expect(page.locator('input[name^="geo"]')).toHaveCount(0);
  expect(errors).toEqual([]);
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
