/**
 * D-120: Sozlamalar → Tashrif normalari (matritsa, kategoriyalar), xonadon tashrifi (bir nechta talaba), tasdiqlash
 * (rad etish sababi bilan, butun xonadonga), tyutor ro'yxatida holat va sabab; 1440/390 px, gorizontal skroll yo'q.
 * YOZADI: tashriflar FAQAT `dev:` tyutor nomidan, oxirida `api/dev/kpi-test` cleanup bilan o'chiriladi. Normalar o'zgartirilmaydi.
 */
import { request, type APIRequestContext, type Page } from "@playwright/test";
import { API_TIMEOUT, BASE, devToken, loginAs } from "./helpers";
import { expect, skipWithoutToken, test } from "./fixture";

skipWithoutToken();
test.describe.configure({ mode: "serial" });

let api: APIRequestContext;
let devTutorId = "";
let visitId = "";
let students: { id: string; fullName: string }[] = [];
const since = new Date(Date.now() - 60_000).toISOString();
const h = () => ({ "x-dev-token": devToken()!, Origin: BASE });

async function noHScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}

test.beforeAll(async () => {
  api = await request.newContext({ baseURL: BASE, timeout: API_TIMEOUT });
  await loginAs(api, { role: "superadmin" });
  const r = await api.get(`${BASE}/api/v1/tutors?size=200&filter[active]=true`, { timeout: API_TIMEOUT });
  const tutors = ((await r.json()) as { data: { id: string; userId: string | null; studentCount: number }[] }).data.filter((t) => t.studentCount > 1);
  for (const t of tutors.filter((x) => x.userId)) {
    const d = await api.get(`${BASE}/api/dev/kpi-test?tutor=${t.id}`, { headers: h(), timeout: API_TIMEOUT });
    if (d.ok() && ((await d.json()) as { dev: boolean }).dev) {
      devTutorId = t.id;
      break;
    }
  }
  devTutorId ||= tutors.find((x) => !x.userId)?.id ?? "";
  expect(devTutorId, "dev tyutor").not.toBe("");
});

test.afterAll(async () => {
  if (devTutorId) {
    const r = await api.post(`${BASE}/api/dev/kpi-test?cleanup=${devTutorId}&since=${encodeURIComponent(since)}`, { headers: h(), timeout: API_TIMEOUT });
    expect(r.status(), "cleanup").toBe(200);
  }
  await api?.dispose();
});

for (const vp of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`${vp.width}: Sozlamalar → Tashrif normalari — matritsa, kategoriyalar, sozlamalar`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: vp });
    await loginAs(ctx, { role: "superadmin" });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/settings/visit-norms`);
    await expect(page.getByRole("heading", { name: "Tashrif normalari", level: 1 })).toBeVisible();
    await expect(page.getByTestId("norm-matrix")).toBeVisible();
    await expect(page.getByTestId("norm-categories").locator("> li")).toHaveCount(8);
    await expect(page.getByRole("button", { name: "Barcha choraklarga nusxalash" }).first()).toBeVisible();
    await expect(page.locator("input[name=fullThresholdPct]")).toHaveValue("80");
    await noHScroll(page);
    await page.screenshot({ path: `test-results/e2e/d120-norms-${vp.width}.png`, fullPage: true });
    await ctx.close();
  });
}

test("390: tyutor — xonadon maydoni, API orqali xonadon tashrifi (2 talaba) → tafsilot va ro'yxatda holat", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "uz-UZ", timezoneId: "Asia/Tashkent" });
  await loginAs(ctx, { role: "tutor", tutor: devTutorId });
  const s = await ctx.request.get(`${BASE}/api/v1/tutors/${devTutorId}/students?size=2`, { timeout: API_TIMEOUT });
  students = ((await s.json()) as { data: { id: string; fullName: string }[] }).data;
  expect(students.length).toBe(2);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/visits/new`);
  const hh = page.getByTestId("household");
  await expect(hh).toBeVisible();
  await page.locator("select[name=studentId]").selectOption(students[0].id);
  await page.locator("#household-search").fill(students[1].fullName.slice(0, 5));
  await page.getByRole("list", { name: "Qidiruv natijalari" }).getByRole("button").first().click();
  await expect(hh.getByRole("list", { name: "Xonadondagi talabalar" }).locator("> li")).toHaveCount(1);
  await noHScroll(page);
  await page.screenshot({ path: "test-results/e2e/d120-form-390.png", fullPage: true });

  const v = await ctx.request.post(`${BASE}/api/v1/visits`, {
    data: { studentId: students[0].id, visitedAt: new Date().toISOString(), kind: "online", household: [{ studentId: students[1].id, livingCheck: { confirmed: true } }] },
    headers: { Origin: BASE },
    timeout: API_TIMEOUT,
  });
  expect(v.status()).toBe(201);
  visitId = ((await v.json()) as { data: { id: string } }).data.id;
  await page.goto(`${BASE}/visits/${visitId}`);
  await expect(page.getByTestId("review-status")).toContainText("Ko'rib chiqish kerak");
  await expect(page.getByTestId("review-status")).toContainText("Xonadon tashrifi: 2 talaba");
  await expect(page.getByTestId("review-panel")).toHaveCount(0); // o'z tashrifini tasdiqlay olmaydi
  await noHScroll(page);
  await ctx.close();
});

test("1440: superadmin — xonadon tashrifini rad etish (sabab majburiy) → tyutor ro'yxatida 'Rad etilgan' va sabab", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await loginAs(ctx, { role: "superadmin" });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/visits/${visitId}`);
  const panel = page.getByTestId("review-panel");
  await page.waitForFunction(() => {
    const b = document.querySelector('[data-testid="review-panel"] button');
    return !!b && Object.keys(b).some((k) => k.startsWith("__reactProps"));
  });
  await panel.getByRole("button", { name: "Rad etish" }).click();
  await expect(panel.locator("textarea[name=note]")).toHaveAttribute("required", "");
  await panel.locator("textarea[name=note]").fill("E2E sinov: talaba bu manzilda yashamaydi");
  await panel.getByRole("button", { name: "Rad etishni tasdiqlash" }).click();
  await expect(panel).toContainText("Rad etildi: 2 ta");
  await expect(page.getByTestId("review-status")).toContainText("Rad etish sababi: E2E sinov");
  await page.screenshot({ path: "test-results/e2e/d120-detail-1440.png", fullPage: true });
  await ctx.close();

  const t = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await loginAs(t, { role: "tutor", tutor: devTutorId });
  const p2 = await t.newPage();
  await p2.goto(`${BASE}/visits?view=all&status=rejected`);
  await expect(p2.getByRole("table").first()).toContainText("E2E sinov");
  await noHScroll(p2);
  await t.close();
});
