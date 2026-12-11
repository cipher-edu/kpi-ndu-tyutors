/**
 * D-126 e2e: PWA (manifest, service worker, CSP worker-src), internetsiz tashrif (context.setOffline → IndexedDB navbati →
 * internet qaytganda avtomatik yuborish → `offline_sync`, avto-qabul yo'q), "Bugungi marshrut", ota-ona aloqa jurnali,
 * tashrif akti (QR) + ochiq tekshirish (/verify/act/<code>, login'siz, PII yo'q; rad etilsa "Bekor qilingan").
 * 1440 va 390 px. YOZADI: faqat `dev:` tyutor nomidan, oxirida `api/dev/kpi-test` cleanup (tashrif, akt, fayl, jurnal).
 * Playwright loyihasi: `visits-camera` (soxta kamera oqimi — jonli kamera surati).
 */
import { request, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { API_TIMEOUT, BASE, devToken, loginAs, trackConsole } from "./helpers";
import { expect, skipWithoutToken, test } from "./fixture";

skipWithoutToken();
test.describe.configure({ mode: "serial" });

const HERE = { latitude: 41.3111457, longitude: 69.2797213 };
const since = new Date(Date.now() - 60_000).toISOString();
let api: APIRequestContext;
let devTutorId = "";
let studentId = "";
let offlineVisitId = "";
let actCode = "";
const h = () => ({ "x-dev-token": devToken()!, Origin: BASE });

async function noHScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}

async function hydrated(page: Page, sel: string) {
  await page.waitForFunction((s) => {
    const b = document.querySelector(s);
    return !!b && Object.keys(b).some((k) => k.startsWith("__reactProps"));
  }, sel);
}

async function findDevTutor(req: APIRequestContext): Promise<string> {
  const r = await req.get(`${BASE}/api/v1/tutors?size=200&filter[active]=true`, { timeout: API_TIMEOUT });
  const tutors = ((await r.json()) as { data: { id: string; userId: string | null; studentCount: number }[] }).data.filter((t) => t.studentCount > 0);
  for (const t of tutors.filter((x) => x.userId)) {
    const d = await req.get(`${BASE}/api/dev/kpi-test?tutor=${t.id}`, { headers: h(), timeout: API_TIMEOUT });
    if (d.ok() && ((await d.json()) as { dev: boolean }).dev) return t.id;
  }
  const free = tutors.find((x) => !x.userId);
  if (!free) throw new Error("dev tyutor topilmadi");
  return free.id;
}

async function tutorContext(browser: Browser, viewport: { width: number; height: number }): Promise<BrowserContext> {
  const ctx = await browser.newContext({ viewport, geolocation: { ...HERE, accuracy: 12 }, permissions: ["geolocation", "camera"], locale: "uz-UZ", timezoneId: "Asia/Tashkent" });
  const who = await loginAs(ctx, { role: "tutor", tutor: devTutorId });
  expect(who.tutorId).toBe(devTutorId);
  return ctx;
}

async function shoot(page: Page, n: number) {
  const open = page.getByRole("button", { name: /Kamerani ochish|Yana surat olish/ });
  if (await open.count()) await open.click();
  const enable = page.getByRole("button", { name: "Kamerani yoqish" });
  if (await enable.count()) await enable.click();
  const video = page.getByTestId("camera-video");
  await expect(video).toBeVisible();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 20_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(350);
  await page.getByRole("button", { name: "Suratga olish" }).click();
  await expect(page.getByRole("img", { name: `Surat ${n}` })).toBeVisible();
}

test.beforeAll(async () => {
  api = await request.newContext({ baseURL: BASE, timeout: API_TIMEOUT });
  await loginAs(api, { role: "superadmin" });
  devTutorId = await findDevTutor(api);
  const d = await api.get(`${BASE}/api/dev/kpi-test?tutor=${devTutorId}`, { headers: h() });
  expect(((await d.json()) as { dev: boolean }).dev, "faqat dev: tyutor").toBe(true);
  const st = await api.get(`${BASE}/api/v1/tutors/${devTutorId}/students?size=5`);
  studentId = ((await st.json()) as { data: { id: string }[] }).data[0].id;
});

test.afterAll(async () => {
  if (devTutorId) {
    const r = await api.post(`${BASE}/api/dev/kpi-test?cleanup=${devTutorId}&since=${encodeURIComponent(since)}`, { headers: h(), timeout: API_TIMEOUT });
    expect(r.status(), "cleanup").toBe(200);
  }
  await api?.dispose();
});

test("PWA: manifest, ikonlar, internetsiz sahifa ochiq; CSP worker-src/manifest-src; service worker ro'yxatdan o'tadi", async ({ browser }) => {
  const anon = await request.newContext({ baseURL: BASE });
  const m = await anon.get("/manifest.webmanifest");
  expect(m.status()).toBe(200);
  const mj = (await m.json()) as { name: string; display: string; icons: { src: string }[] };
  expect(mj.display).toBe("standalone");
  for (const i of mj.icons) expect((await anon.get(i.src)).status(), i.src).toBe(200);
  expect((await anon.get("/offline.html")).status()).toBe(200);
  const sw = await anon.get("/sw.js");
  expect(sw.status()).toBe(200);
  expect(await sw.text()).toContain('url.pathname.startsWith("/api/")');
  await anon.dispose();

  const ctx = await tutorContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  const errors = trackConsole(page);
  const res = await page.goto("/visits/install");
  const csp = res?.headers()["content-security-policy"] ?? "";
  expect(csp).toContain("worker-src 'self'");
  expect(csp).toContain("manifest-src 'self'");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
  await expect(page.getByRole("heading", { level: 1, name: "Telefonga o'rnatish" })).toBeVisible();
  await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration("/"))), { timeout: 30_000 }).toBe(true);
  await expect(page.getByTestId("sw-state")).toContainText(/faol|tekshirilmoqda/);
  expect(errors.filter((e) => /Content Security Policy|service ?worker/i.test(e))).toEqual([]);
  await ctx.close();
});

test("1440: internetsiz tashrif → navbat (IndexedDB) → internet qaytganda avtomatik yuboriladi, offline_sync / pending", async ({ browser }) => {
  const ctx = await tutorContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await page.goto(`/visits/new?student=${studentId}`, { waitUntil: "domcontentloaded" });
  await hydrated(page, '[data-testid="visit-files"] button');
  await page.locator("select[name=kind]").selectOption("home");
  await page.getByRole("button", { name: "Joylashuvni aniqlash" }).click();
  await expect(page.getByTestId("geo-accuracy")).toContainText("±12 m");
  await shoot(page, 1);
  await page.getByRole("button", { name: "Kamerani yopish" }).click();

  await ctx.setOffline(true);
  await expect(page.getByTestId("visit-offline-banner")).toBeVisible();
  await page.getByRole("button", { name: "Qurilmaga saqlash (internetsiz)" }).click();
  const queue = page.getByTestId("offline-queue");
  await expect(queue).toBeVisible();
  await expect(page.getByTestId("offline-queue-count")).toHaveText("1 ta tashrif yuborilmagan");
  await expect(page.getByTestId("offline-queue-item")).toHaveAttribute("data-status", "queued");
  // Forma yangi tashrif uchun tozalandi
  await expect(page.locator("select[name=kind]")).toHaveValue("");
  await page.screenshot({ path: "test-results/e2e/d126-offline-queue-1440.png", fullPage: true });

  await ctx.setOffline(false);
  // `online` hodisasi → PwaClient navbatni yuboradi (server action + fayl API)
  await expect(queue).toHaveCount(0, { timeout: 90_000 });

  const list = await api.get(`${BASE}/api/v1/visits?view=all&size=20&sort=-visitedAt&from=2026-01-01`);
  const items = ((await list.json()) as { data: { id: string; tutorId: string; offlineRecordedAt: string | null; review: { status: string; flags: string[] }; photoCount: number }[] }).data;
  const v = items.find((x) => x.tutorId === devTutorId && x.offlineRecordedAt);
  expect(v, "offline tashrif serverda").toBeTruthy();
  expect(v!.review.status).toBe("pending");
  expect(v!.review.flags).toContain("offline_sync");
  expect(v!.photoCount).toBe(1);
  offlineVisitId = v!.id;
  await ctx.close();
});

test("390: Bugungi marshrut — xarita/ro'yxat, gorizontal skroll yo'q; Tashrif boshlash → forma oldindan to'ldirilgan", async ({ browser }) => {
  const ctx = await tutorContext(browser, { width: 390, height: 844 });
  const page = await ctx.newPage();
  const errors = trackConsole(page);
  await page.goto("/visits/route");
  await expect(page.getByRole("heading", { level: 1, name: "Bugungi marshrut" })).toBeVisible();
  const total = page.getByTestId("route-total");
  if (await total.count()) {
    await expect(total).toContainText("talaba");
    const start = page.getByRole("link", { name: "Tashrif boshlash" }).first();
    const href = await start.getAttribute("href");
    expect(href).toMatch(/^\/visits\/new\?student=[0-9a-f-]{36}/);
    if (await page.getByTestId("route-widget").count()) {
      await expect(page.getByTestId("route-widget")).toHaveAttribute("src", /^https:\/\/yandex\.uz\/map-widget\/v1\/\?ll=.*pm2rdl1/);
      await expect(page.getByTestId("route-gps")).toContainText(/joriy joylashuvdan|Joylashuv/);
    }
    await noHScroll(page);
    await page.screenshot({ path: "test-results/e2e/d126-route-390.png", fullPage: true });
    await start.click();
    await expect(page).toHaveURL(/\/visits\/new\?student=/);
    const sid = new URL(page.url()).searchParams.get("student");
    await expect(page.locator("select[name=studentId]")).toHaveValue(sid!);
  } else {
    await expect(page.getByText(/talaba yo'q|Chorak/)).toBeVisible();
    await noHScroll(page);
    await page.screenshot({ path: "test-results/e2e/d126-route-390.png", fullPage: true });
  }
  expect(errors).toEqual([]);
  await ctx.close();
});

test("1440 + 390: ota-ona aloqa jurnali — tyutor yozadi, telefon faqat 'Ko'rsatish' bilan; tyutor sahifasida ko'rinadi", async ({ browser }) => {
  for (const vp of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    const ctx = await tutorContext(browser, vp);
    const page = await ctx.newPage();
    await page.goto(`/students/${studentId}`);
    const box = page.getByTestId("parent-contacts");
    await expect(box).toBeVisible();
    await expect(page.getByTestId("parent-contacts-count")).toContainText("ta yozuv");
    await hydrated(page, '[data-testid="parent-contacts"] button');
    await box.getByRole("button", { name: "Aloqa qo'shish" }).click();
    await box.locator("select[name=kind]").selectOption("parents_meeting");
    await box.locator("select[name=contactWith]").selectOption("father");
    await box.locator("input[name=topic]").fill(`E2E D-126 mavzu ${vp.width}`);
    await box.locator("textarea[name=result]").fill("Kelishildi");
    await box.locator("input[name=phone]").fill("+998 90 765 43 21");
    await box.getByRole("button", { name: "Saqlash" }).click();
    const entry = box.getByTestId("parent-contact").filter({ hasText: `E2E D-126 mavzu ${vp.width}` });
    await expect(entry).toBeVisible();
    await expect(entry).toContainText("Ota-onalar yig'ilishi");
    await expect(entry).not.toContainText("765");
    await entry.getByRole("button", { name: "Ko'rsatish" }).click();
    await expect(entry.getByTestId("parent-phone")).toHaveText("+998907654321");
    await noHScroll(page);
    await box.screenshot({ path: `test-results/e2e/d126-parents-${vp.width}.png` });
    await ctx.close();
  }
  const adm = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await loginAs(adm, { role: "superadmin" });
  const p = await adm.newPage();
  await p.goto(`/tutors/${devTutorId}`);
  await expect(p.getByTestId("parent-contacts")).toContainText("E2E D-126 mavzu 1440");
  await adm.close();
});

test("1440: akt — qabul qilingandan keyin raqam + QR; /verify/act ochiq (PII yo'q); rad etilsa 'Bekor qilingan'", async ({ browser }) => {
  expect(offlineVisitId, "offline tashrif oldingi testda yaratilgan").not.toBe("");
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await loginAs(ctx, { role: "superadmin" });
  const page = await ctx.newPage();
  // Akt hali yo'q (pending)
  await page.goto(`/visits/${offlineVisitId}/act`);
  await expect(page.getByTestId("act-missing")).toBeVisible();
  // Qabul qilish (UI)
  await page.goto(`/visits/${offlineVisitId}`);
  await expect(page.getByTestId("review-status")).toContainText("Internetsiz yozilgan");
  const panel = page.getByTestId("review-panel");
  await hydrated(page, '[data-testid="review-panel"] button');
  await panel.getByRole("button", { name: "Qabul qilish" }).click();
  await panel.getByRole("button", { name: "Qabul qilishni tasdiqlash" }).click();
  await expect(page.getByTestId("visit-act-link").first()).toBeVisible({ timeout: 30_000 });

  await page.goto(`/visits/${offlineVisitId}/act`);
  await expect(page.getByTestId("act")).toHaveAttribute("data-status", "valid");
  await expect(page.getByTestId("act-number")).toHaveText(/^\d{4}\/[A-Z0-9-]+\/\d{4}$/);
  const number = (await page.getByTestId("act-number").textContent())!;
  const qr = page.getByTestId("act-qr");
  await expect(qr).toBeVisible();
  const footer = await page.locator("text=/\\/verify\\/act\\//").last().textContent();
  actCode = /\/verify\/act\/([A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22})/.exec(footer ?? "")![1];
  // Brauzer QR dekoderi bo'lsa — QR'dagi havola aynan tekshirish manzili
  const decoded = await page.evaluate(async () => {
    const BD = (globalThis as unknown as { BarcodeDetector?: new (o: unknown) => { detect: (s: ImageBitmapSource) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
    if (!BD) return null;
    const svg = document.querySelector('[data-testid="act-qr"]') as SVGSVGElement;
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = c.height = 400;
    c.getContext("2d")!.drawImage(img, 0, 0, 400, 400);
    try {
      const r = await new BD({ formats: ["qr_code"] }).detect(c);
      return r[0]?.rawValue ?? "";
    } catch {
      return null;
    }
  });
  if (decoded !== null && decoded !== "") expect(decoded).toContain(`/verify/act/${actCode}`);
  await page.emulateMedia({ media: "print" });
  await page.screenshot({ path: "test-results/e2e/d126-act-print-1440.png", fullPage: true });
  await page.emulateMedia({ media: "screen" });

  // Ochiq tekshirish — login'siz, 390 px
  const anon = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const vp = await anon.newPage();
  const r = await vp.goto(`/verify/act/${actCode}`);
  expect(r?.status()).toBe(200);
  await expect(vp.getByTestId("verify-result")).toHaveAttribute("data-status", "valid");
  await expect(vp.getByTestId("verify-number")).toHaveText(number);
  const text = (await vp.locator("main").textContent()) ?? "";
  expect(text).not.toContain("DEV");
  await noHScroll(vp);
  await vp.screenshot({ path: "test-results/e2e/d126-verify-390.png", fullPage: true });
  // Soxta kod
  await vp.goto(`/verify/act/${actCode.slice(0, -3)}abc`);
  await expect(vp.getByTestId("verify-result")).toHaveAttribute("data-status", "not_found");

  // Rad etish → "bekor"
  await page.goto(`/visits/${offlineVisitId}`);
  await hydrated(page, '[data-testid="review-panel"] button');
  await panel.getByRole("button", { name: "Rad etish" }).click();
  await panel.locator("textarea[name=note]").fill("E2E D-126: akt bekor qilinishi sinovi");
  await panel.getByRole("button", { name: "Rad etishni tasdiqlash" }).click();
  await expect(page.getByTestId("review-status")).toContainText("E2E D-126", { timeout: 30_000 });
  await vp.goto(`/verify/act/${actCode}`);
  await expect(vp.getByTestId("verify-result")).toHaveAttribute("data-status", "void");
  await expect(vp.getByRole("heading", { level: 1 })).toHaveText("Bekor qilingan");
  await page.goto(`/visits/${offlineVisitId}/act`);
  await expect(page.getByTestId("act-void")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/e2e/d126-act-void-390.png", fullPage: true });
  await anon.close();
  await ctx.close();
});
