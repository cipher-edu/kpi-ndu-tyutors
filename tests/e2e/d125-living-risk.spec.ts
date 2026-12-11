/**
 * D-125 e2e: talaba yashash joyi (kartochka bloki, GPS sahifasi — faqat qurilma GPS, aniqlik ≤ 100 m), xavf bali (kartochka,
 * /students filtr/saralash, tyutor paneli), Sozlamalar → "Xavf modeli", fakultet bo'yicha to'ldirilganlik kartasi. 1440 va 390 px.
 * YOZADI: faqat `dev:` tyutor nomidan (yangi `student_living` jadvali), oxirida `api/dev/kpi-test?d125cleanup` bilan tozalanadi.
 */
import { request, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { API_TIMEOUT, BASE, devToken, loginAs, trackConsole } from "./helpers";
import { expect, skipWithoutToken, test } from "./fixture";

skipWithoutToken();
test.describe.configure({ mode: "serial" });

const HERE = { latitude: 40.1032, longitude: 65.3734 };
const since = new Date(Date.now() - 60_000).toISOString();
const h = () => ({ "x-dev-token": devToken()!, Origin: BASE });
let api: APIRequestContext;
let devTutorId = "";
let studentId = "";

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];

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

async function tutorContext(browser: Browser, viewport: { width: number; height: number }, accuracy = 15): Promise<BrowserContext> {
  const ctx = await browser.newContext({ viewport, geolocation: { ...HERE, accuracy }, permissions: ["geolocation"], locale: "uz-UZ", timezoneId: "Asia/Tashkent" });
  const who = await loginAs(ctx, { role: "tutor", tutor: devTutorId });
  expect(who.tutorId).toBe(devTutorId);
  return ctx;
}

test.beforeAll(async () => {
  api = await request.newContext({ baseURL: BASE, timeout: API_TIMEOUT });
  await loginAs(api, { role: "superadmin" });
  devTutorId = await findDevTutor(api);
  const r = await api.get(`${BASE}/api/v1/tutors/${devTutorId}/students?size=5`);
  studentId = ((await r.json()) as { data: { id: string }[] }).data[0]!.id;
});

test.afterAll(async () => {
  if (devTutorId) {
    const r = await api.post(`${BASE}/api/dev/kpi-test?d125cleanup=${devTutorId}&since=${encodeURIComponent(since)}`, { headers: h() });
    expect(r.ok()).toBe(true);
  }
  await api?.dispose();
});

test("tyutor: yashash bloki — tur/manzil saqlanadi, tarix yoziladi; GPS sahifasi (aniqlik > 100 m rad)", async ({ browser }) => {
  test.setTimeout(6 * 60_000);
  // 1) Aniqligi past GPS → saqlash bloklanadi.
  const bad = await tutorContext(browser, VIEWPORTS[1]!, 250);
  const bp = await bad.newPage();
  await bp.goto(`/visits/living/${studentId}`);
  await hydrated(bp, '[data-testid="living-form"]');
  await bp.getByRole("button", { name: "Hozirgi joyni manzil sifatida belgilash" }).click();
  await expect(bp.getByTestId("living-accuracy")).toContainText("250");
  await expect(bp.getByRole("button", { name: "Saqlash" })).toBeDisabled();
  await noHScroll(bp);
  await bad.close();

  // 2) Kartochka: tur + manzil (GPS'siz) — 1440 px.
  const ctx = await tutorContext(browser, VIEWPORTS[0]!);
  const page = await ctx.newPage();
  const errors = trackConsole(page);
  await page.goto(`/students/${studentId}#yashash`);
  const block = page.getByTestId("living-block");
  await expect(block).toBeVisible();
  await expect(page.getByTestId("risk-block")).toBeVisible();
  await hydrated(page, '[data-testid="living-form"]');
  const form = page.getByTestId("living-form");
  if (!(await form.isVisible())) await block.locator("summary").first().click();
  await form.locator('select[name="accommodationCode"]').selectOption("14");
  await form.locator('input[name="address"]').fill("Sinov ko'chasi 1-uy");
  await form.locator('input[name="landlordPhone"]').fill("12345");
  await form.getByRole("button", { name: "Saqlash" }).click();
  await expect(form.locator("#living-phone-err")).toBeVisible();
  await form.locator('input[name="landlordPhone"]').fill("90 123 45 67");
  await form.getByRole("button", { name: "Saqlash" }).click();
  await expect(block).toContainText("ERP ·", { timeout: 30_000 });
  await expect(page.getByTestId("living-history").locator("li")).not.toHaveCount(0);
  await expect(block).toContainText("Ijara");
  // Tyutor — o'z talabasi uchun `students.read_sensitive` (O): saqlangan qiymat faqat so'rab ochiladi (audit).
  await expect(page.getByTestId("living-sensitive")).toHaveCount(0);
  await page.getByTestId("living-reveal").click();
  await expect(page.getByTestId("living-sensitive")).toContainText("+998901234567");
  await noHScroll(page);

  // 3) GPS sahifasi (to'liq yuklash) → nuqta saqlanadi → kartochkaga qaytadi.
  await page.getByTestId("living-gps-link").first().click();
  await page.waitForURL(/\/visits\/living\//);
  await hydrated(page, '[data-testid="living-form"]');
  await page.getByRole("button", { name: "Hozirgi joyni manzil sifatida belgilash" }).click();
  await expect(page.getByTestId("living-accuracy")).toContainText("15");
  await page.getByRole("button", { name: "Saqlash" }).click();
  await page.waitForURL(new RegExp(`/students/${studentId}`), { timeout: 60_000 });
  await expect(page.getByTestId("living-block")).toContainText(/to'ldirilgan/i);
  expect(errors, "konsol xatolari").toEqual([]);
  await ctx.close();
});

test("superadmin: maxfiy ma'lumot ochiladi (audit), /students xavf va yashash filtrlari", async ({ browser }) => {
  test.setTimeout(6 * 60_000);
  for (const vp of VIEWPORTS) {
    const ctx = await browser.newContext({ viewport: vp, locale: "uz-UZ" });
    await loginAs(ctx, { role: "superadmin" });
    const page = await ctx.newPage();
    await page.goto(`/students/${studentId}#yashash`);
    await hydrated(page, '[data-testid="living-reveal"]');
    await page.getByTestId("living-reveal").click();
    await expect(page.getByTestId("living-sensitive")).toContainText("Sinov ko'chasi 1-uy");
    await expect(page.getByTestId("living-sensitive")).toContainText("+998901234567");
    await expect(page.getByTestId("risk-factors")).toBeVisible();
    await noHScroll(page);

    await page.goto(`/students?living=done&tutorId=${devTutorId}`);
    await expect(page.locator(`a[href*="${studentId}"]`).first()).toBeVisible();
    await page.goto(`/students?living=missing&tutorId=${devTutorId}`);
    await expect(page.locator(`main a[href="/students/${studentId}"]`)).toHaveCount(0);
    await page.goto(`/students?risk=red&sort=risk_desc`);
    await expect(page.locator("main h1")).toBeVisible();
    await noHScroll(page);
    await ctx.close();
  }
});

test("Sozlamalar → Xavf modeli; tyutor paneli; fakultet bo'yicha to'ldirilganlik", async ({ browser }) => {
  test.setTimeout(6 * 60_000);
  for (const vp of VIEWPORTS) {
    const ctx = await browser.newContext({ viewport: vp, locale: "uz-UZ" });
    await loginAs(ctx, { role: "superadmin" });
    const page = await ctx.newPage();
    const errors = trackConsole(page);
    await page.goto("/settings/risk-model");
    await expect(page.getByTestId("risk-model-form")).toBeVisible();
    await expect(page.getByTestId("risk-dist")).toBeVisible();
    await expect(page.getByTestId("risk-autozone")).not.toBeChecked();
    await noHScroll(page);
    await page.goto(`/tutors/${devTutorId}`);
    await expect(page.getByTestId("tutor-risk-panel")).toBeVisible();
    await expect(page.getByTestId("living-missing")).toBeVisible();
    await noHScroll(page);
    await page.goto("/dashboard/overview");
    await expect(page.getByTestId("living-completion")).toBeVisible();
    await noHScroll(page);
    expect(errors, "konsol xatolari").toEqual([]);
    await ctx.close();
  }
  const t = await tutorContext(browser, VIEWPORTS[1]!);
  const p = await t.newPage();
  await p.goto("/me");
  await expect(p.getByTestId("tutor-risk-panel")).toBeVisible();
  await noHScroll(p);
  await t.close();
});
