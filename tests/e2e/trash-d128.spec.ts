/**
 * D-128: Savat. Tyutor tashrifni o'chiradi → "Savat"da ko'rinadi (talaba F.I.O., kim, sabab) → "Tiklash" → tashrif qaytadi;
 * tasdiqlangan tashrifni o'chirish urinishi — 409 "Tasdiqlangan/rad etilgan hujjatni o'chirib bo'lmaydi" va UI'da tugma yo'q;
 * superadmin hammaning savatini ko'radi (filtrlar, "Butunlay o'chirish"); 1440/390 px, gorizontal skroll yo'q.
 * YOZADI: tashriflar FAQAT `dev:` tyutor nomidan, oxirida `api/dev/kpi-test` cleanup bilan o'chiriladi (real ma'lumotga tegilmaydi).
 */
import { request, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";
import { API_TIMEOUT, BASE, devToken, loginAs } from "./helpers";
import { expect, skipWithoutToken, test } from "./fixture";

skipWithoutToken();
test.describe.configure({ mode: "serial" });

let api: APIRequestContext;
let devTutorId = "";
let devUserId = "";
let student: { id: string; fullName: string } | null = null;
const since = new Date(Date.now() - 60_000).toISOString();
const h = () => ({ "x-dev-token": devToken()!, Origin: BASE });
const LOCKED = "Tasdiqlangan/rad etilgan hujjatni o'chirib bo'lmaydi";

async function noHScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}
async function hydrated(page: Page, sel: string) {
  await page.waitForFunction((s) => {
    const b = document.querySelector(s);
    return !!b && Object.keys(b).some((k) => k.startsWith("__reactProps"));
  }, sel);
}
async function tutorCtx(browser: { newContext: (o: object) => Promise<BrowserContext> }, width: number) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 }, locale: "uz-UZ", timezoneId: "Asia/Tashkent" });
  devUserId = (await loginAs(ctx, { role: "tutor", tutor: devTutorId })).userId;
  return ctx;
}
async function createVisit(ctx: BrowserContext): Promise<{ id: string; version: number }> {
  const r = await ctx.request.post(`${BASE}/api/v1/visits`, {
    data: { studentId: student!.id, visitedAt: new Date().toISOString(), kind: "online", note: "dev:D-128 e2e" },
    headers: { Origin: BASE },
    timeout: API_TIMEOUT,
  });
  expect(r.status()).toBe(201);
  return ((await r.json()) as { data: { id: string; version: number } }).data;
}
async function deleteVisitApi(ctx: BrowserContext, v: { id: string; version: number }, reason: string) {
  return ctx.request.delete(`${BASE}/api/v1/visits/${v.id}?version=${v.version}&reason=${encodeURIComponent(reason)}`, { headers: { Origin: BASE }, timeout: API_TIMEOUT });
}

test.beforeAll(async () => {
  api = await request.newContext({ baseURL: BASE, timeout: API_TIMEOUT });
  await loginAs(api, { role: "superadmin" });
  const r = await api.get(`${BASE}/api/v1/tutors?size=200&filter[active]=true`, { timeout: API_TIMEOUT });
  const tutors = ((await r.json()) as { data: { id: string; userId: string | null; studentCount: number }[] }).data.filter((t) => t.studentCount > 0);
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

test("390: tyutor tashrifni o'chiradi → Savat → Tiklash → tashrif qaytadi", async ({ browser }) => {
  const ctx = await tutorCtx(browser, 390);
  const s = await ctx.request.get(`${BASE}/api/v1/tutors/${devTutorId}/students?size=1`, { timeout: API_TIMEOUT });
  student = ((await s.json()) as { data: { id: string; fullName: string }[] }).data[0];
  expect(student).toBeTruthy();
  const v = await createVisit(ctx);
  const del = await deleteVisitApi(ctx, v, "dev:D-128 noto'g'ri talaba");
  expect(del.status()).toBe(204);
  expect((await ctx.request.get(`${BASE}/api/v1/visits/${v.id}`, { timeout: API_TIMEOUT })).status()).toBe(404);

  const page = await ctx.newPage();
  await page.goto(`${BASE}/trash?kind=visit`);
  await expect(page.getByRole("heading", { name: "Savat", level: 1 })).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: "dev:D-128 noto'g'ri talaba" });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(student!.fullName);
  await expect(row).toContainText("Tashrif");
  await expect(row.getByRole("button", { name: /Butunlay o'chirish/ })).toHaveCount(0); // faqat superadmin
  await noHScroll(page);
  await page.screenshot({ path: "test-results/e2e/d128-trash-tutor-390.png", fullPage: true });

  await hydrated(page, "table tbody tr button");
  await row.getByRole("button", { name: /Tiklash/ }).click();
  await expect(page.getByRole("row").filter({ hasText: "dev:D-128 noto'g'ri talaba" })).toHaveCount(0);
  expect((await ctx.request.get(`${BASE}/api/v1/visits/${v.id}`, { timeout: API_TIMEOUT })).status()).toBe(200);
  await ctx.close();
});

test("1440: tasdiqlangan tashrifni o'chirish urinishi rad etiladi (409) va UI'da o'chirish yo'q", async ({ browser }) => {
  const t = await tutorCtx(browser, 1440);
  const v = await createVisit(t);

  const sa = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await loginAs(sa, { role: "superadmin" });
  const p = await sa.newPage();
  await p.goto(`${BASE}/visits/${v.id}`);
  const panel = p.getByTestId("review-panel");
  await hydrated(p, '[data-testid="review-panel"] button');
  await panel.getByRole("button", { name: "Qabul qilish" }).click();
  await panel.getByRole("button", { name: "Qabul qilishni tasdiqlash" }).click();
  await expect(panel).toContainText("Qabul qilindi: 1 ta");
  await sa.close();

  const cur = ((await (await t.request.get(`${BASE}/api/v1/visits/${v.id}`, { timeout: API_TIMEOUT })).json()) as { data: { version: number; canDelete: boolean } }).data;
  expect(cur.canDelete).toBe(false);
  const del = await deleteVisitApi(t, { id: v.id, version: cur.version }, "dev:D-128 tasdiqlanganni o'chirish");
  expect(del.status()).toBe(409);
  expect(((await del.json()) as { error: { message: string } }).error.message).toBe(LOCKED);

  const page = await t.newPage();
  await page.goto(`${BASE}/visits/${v.id}/edit`);
  await expect(page.getByTestId("visit-delete-locked")).toContainText(LOCKED);
  await expect(page.getByRole("button", { name: /Tashrifni o'chirish/ })).toHaveCount(0);
  await noHScroll(page);
  await page.screenshot({ path: "test-results/e2e/d128-locked-1440.png", fullPage: true });
  await t.close();
});

for (const width of [1440, 390]) {
  test(`${width}: superadmin hammaning savatini ko'radi (kim o'chirgan / fakultet filtrlari, butunlay o'chirish)`, async ({ browser }) => {
    const t = await tutorCtx(browser, 1440);
    const v = await createVisit(t);
    const reason = `dev:D-128 superadmin ko'radi ${width}`;
    expect((await deleteVisitApi(t, v, reason)).status()).toBe(204);
    // boshqa tyutor (o'zi emas) bu yozuvni ko'rmaydi — API darajasida tekshiriladi (o'z savati)
    const own = (await (await t.request.get(`${BASE}/api/v1/trash?kind=visit`, { timeout: API_TIMEOUT })).json()) as { data: { all: boolean; items: { id: string }[] } };
    expect(own.data.all).toBe(false);
    expect(own.data.items.some((x) => x.id === v.id)).toBe(true);
    await t.close();

    const sa = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 } });
    await loginAs(sa, { role: "superadmin" });
    const page = await sa.newPage();
    await page.goto(`${BASE}/trash?deletedBy=${devUserId}`);
    await expect(page.getByRole("heading", { name: "Savat", level: 1 })).toBeVisible();
    await expect(page.getByLabel("Kim o'chirgan")).toBeVisible();
    await expect(page.getByLabel("Fakultet")).toBeVisible();
    await expect(page.getByRole("form", { name: "Savatni avtomatik tozalash" })).toBeVisible();
    const row = page.getByRole("row").filter({ hasText: reason });
    await expect(row).toHaveCount(1);
    await noHScroll(page);
    await page.screenshot({ path: `test-results/e2e/d128-trash-superadmin-${width}.png`, fullPage: true });
    if (width === 1440) {
      await hydrated(page, "table tbody tr button");
      await row.getByRole("button", { name: /Butunlay o'chirish/ }).click();
      await row.getByRole("button", { name: /Butunlay o'chirishni tasdiqlash/ }).click();
      await expect(page.getByRole("row").filter({ hasText: reason })).toHaveCount(0);
    }
    await sa.close();
  });
}
