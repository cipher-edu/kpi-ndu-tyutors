/**
 * D-127 e2e (FAQAT o'qiydi): tashrif akti ilova ichida — tyutor sahifasi "Hujjatni ko'rish" → modal "Akt" tabi (`?view=act`, yangi oyna
 * emas), `/visits` ro'yxati "Hujjat" ustuni → modal (`?mview=act`), `/visits/[id]?tab=act`, A4 chop etish sahifasi (bir manba —
 * `ActDocument`): "Tashrif joyi" (o'nlik + GMS, ±m, fix vaqti, Yandex havolasi — print'da to'liq URL), manzil manbasi, QR.
 * Sozlamalar → Hisobot rekvizitlari: fakultet qisqa kodlari formasi. 1440 va 390 px. Real qabul qilingan tashrif bo'lmasa — skip.
 */
import { request, type APIRequestContext, type Page } from "@playwright/test";
import { API_TIMEOUT, BASE, loginAs, trackConsole } from "./helpers";
import { expect, skipWithoutToken, test } from "./fixture";

skipWithoutToken();
test.describe.configure({ mode: "serial" });

let api: APIRequestContext;
let visit: { id: string; tutorId: string } | null = null;

async function noHScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}

test.beforeAll(async () => {
  api = await request.newContext({ baseURL: BASE, timeout: API_TIMEOUT });
  await loginAs(api, { role: "superadmin" });
  const r = await api.get(`${BASE}/api/v1/visits?size=50&sort=-visitedAt&filter[reviewStatus]=approved&from=2000-01-01&to=2100-01-01`);
  const items = r.ok() ? ((await r.json()) as { data: { id: string; tutorId: string; geo: unknown }[] }).data : [];
  const v = items.find((x) => x.geo) ?? items[0];
  visit = v ? { id: v.id, tutorId: v.tutorId } : null;
});

test("1440: tyutor sahifasi → 'Hujjatni ko'rish' → modal Akt tabi; chop etish sahifasi bir manbadan", async ({ browser }) => {
  test.skip(!visit, "qabul qilingan real tashrif yo'q");
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await loginAs(ctx, { role: "superadmin" });
  const page = await ctx.newPage();
  const errors = trackConsole(page);
  await page.goto(`/tutors/${visit!.tutorId}?tab=visits`);
  const link = page.getByTestId("act-open-link").first();
  await expect(link).toBeVisible();
  await expect(link).not.toHaveAttribute("target", "_blank");
  const pages = ctx.pages().length;
  await link.click();
  await expect(page).toHaveURL(/[?&]view=act/);
  expect(ctx.pages().length, "yangi oyna ochilmaydi").toBe(pages);
  const tab = page.getByTestId("visit-act-tab");
  await expect(tab).toBeVisible();
  await expect(tab.getByTestId("act-number")).toHaveText(/^\d{4}\/[A-Z0-9-]+\/\d{4}$/);
  await expect(tab.getByTestId("act-status")).toHaveText(/Haqiqiy|Bekor qilingan/);
  await expect(tab.getByTestId("act-qr")).toBeVisible();
  const number = (await tab.getByTestId("act-number").textContent())!;
  const place = tab.getByTestId("act-place");
  if (await place.getByTestId("act-coords").count()) {
    await expect(place.getByTestId("act-coords")).toHaveText(/^-?\d+\.\d{6}, -?\d+\.\d{6}$/);
    await expect(place.getByTestId("act-coords-dms")).toHaveText(/\d+°\d{2}′\d{2}\.\d″ [NS], \d+°\d{2}′\d{2}\.\d″ [EW]/);
    await expect(place.getByTestId("act-point-address")).toContainText(/Geocoder|manzil|Manzil/);
    await expect(place.getByTestId("act-yandex-link")).toHaveAttribute("href", /^https:\/\/yandex\.uz\/maps\/\?pt=/);
    await expect(place.getByTestId("act-map")).toHaveAttribute("src", /z=17/);
  }
  await expect(tab.getByTestId("act-address-source").first()).toContainText("Manba:");
  await expect(tab.getByTestId("act-print-link")).toHaveAttribute("href", `/visits/${visit!.id}/act`);
  await expect(tab.getByTestId("act-verify-link")).toHaveAttribute("href", /\/verify\/act\/[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22}$/);
  await page.screenshot({ path: "test-results/e2e/d127-modal-act-1440.png", fullPage: false });
  // "Tafsilot" tabiga qaytish
  await page.getByTestId("visit-tab-info").click();
  await expect(page).not.toHaveURL(/[?&]view=act/);
  await expect(page.getByTestId("review-status")).toBeVisible();

  // Chop etish sahifasi — o'sha raqam, print'da to'liq Yandex URL
  await page.goto(`/visits/${visit!.id}/act`);
  await expect(page.getByTestId("act-number")).toHaveText(number);
  if (await page.getByTestId("act-yandex-url").count()) {
    await expect(page.getByTestId("act-yandex-url")).toBeHidden();
    await page.emulateMedia({ media: "print" });
    await expect(page.getByTestId("act-yandex-url")).toBeVisible();
    await expect(page.getByTestId("act-yandex-url")).toHaveText(/^https:\/\/yandex\.uz\/maps\/\?pt=-?\d+\.\d{6},-?\d+\.\d{6}&z=17/);
    await page.emulateMedia({ media: "screen" });
  }
  await page.screenshot({ path: "test-results/e2e/d127-print-1440.png", fullPage: true });
  // /visits/[id]?tab=act
  await page.goto(`/visits/${visit!.id}?tab=act`);
  await expect(page.getByTestId("visit-act-tab").getByTestId("act-number")).toHaveText(number);
  expect(errors.filter((e) => !/yandex|favicon|frame/i.test(e))).toEqual([]);
  await ctx.close();
});

test("390: /visits 'Hujjat' ustuni → modal Akt tabi (mview=act), gorizontal aylantirishsiz", async ({ browser }) => {
  test.skip(!visit, "qabul qilingan real tashrif yo'q");
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await loginAs(ctx, { role: "superadmin" });
  const page = await ctx.newPage();
  await page.goto(`/visits?view=all&visit=${visit!.id}&mview=act`);
  const tab = page.getByTestId("visit-act-tab");
  await expect(tab).toBeVisible();
  await expect(tab.getByTestId("act-students-list")).toBeVisible();
  await expect(tab.getByTestId("act-students")).toBeHidden();
  await noHScroll(page);
  const box = await tab.boundingBox();
  expect(box!.width).toBeLessThanOrEqual(390);
  await page.screenshot({ path: "test-results/e2e/d127-modal-act-390.png", fullPage: false });
  // modal yopilganda ro'yxat ko'rinishi (`view=all`) saqlanadi
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/view=all/);
  await expect(page).not.toHaveURL(/mview=act|visit=/);
  // jadvaldagi havola
  const link = page.getByTestId("act-open-link").first();
  if (await link.count()) await expect(link).toHaveAttribute("href", /mview=act/);
  await page.goto(`/visits/${visit!.id}/act`);
  await expect(page.getByTestId("act")).toBeVisible();
  await noHScroll(page);
  await page.screenshot({ path: "test-results/e2e/d127-print-390.png", fullPage: true });
  await ctx.close();
});

test("Sozlamalar → Hisobot rekvizitlari: fakultet qisqa kodlari", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await loginAs(ctx, { role: "superadmin" });
  const page = await ctx.newPage();
  await page.goto("/settings/reports");
  const form = page.getByTestId("act-codes-form");
  await expect(form).toBeVisible();
  const inputs = form.locator("input[name^='code:']");
  expect(await inputs.count()).toBeGreaterThan(0);
  const placeholders = await inputs.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).placeholder).filter(Boolean));
  expect(placeholders.every((p) => /^[A-Z]{2,4}$/.test(p))).toBe(true);
  expect(new Set(placeholders).size).toBe(placeholders.length);
  await ctx.close();
});
