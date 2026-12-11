/**
 * D-124: tyutor sahifasi → "Tashriflari" (`?tab=visits`), tashrif modali (`?visit=<id>`): ma'lumot, tarix, qabul / rad etish,
 * "Keyingi ko'rib chiqilmagan"; `/visits` ro'yxatida ham modal; `/tutors` "Ko'rib chiqish kerak" ustuni; dekan scope'i;
 * tyutor faqat ko'radi. 1440/390 px.
 * YOZADI: tashriflar FAQAT `dev:` tyutor nomidan, oxirida `api/dev/kpi-test` cleanup bilan o'chiriladi. Real tashriflarga qaror berilmaydi.
 */
import { request, type APIRequestContext, type Page } from "@playwright/test";
import { API_TIMEOUT, BASE, devToken, loginAs } from "./helpers";
import { expect, skipWithoutToken, test } from "./fixture";

skipWithoutToken();
test.describe.configure({ mode: "serial" });

let api: APIRequestContext;
let dev: { id: string; facultyId: string | null } = { id: "", facultyId: null };
let otherFaculty = "";
const created: string[] = [];
const since = new Date(Date.now() - 60_000).toISOString();
const h = () => ({ "x-dev-token": devToken()!, Origin: BASE });

async function noHScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}
/** React gidratatsiyasi tugagach (tugmalar ishlaydi). */
async function hydrated(page: Page, sel: string) {
  await page.waitForFunction((s) => {
    const b = document.querySelector(s);
    return !!b && Object.keys(b).some((k) => k.startsWith("__reactProps"));
  }, sel);
}

test.beforeAll(async () => {
  api = await request.newContext({ baseURL: BASE, timeout: API_TIMEOUT });
  await loginAs(api, { role: "superadmin" });
  const r = await api.get(`${BASE}/api/v1/tutors?size=200&filter[active]=true`, { timeout: API_TIMEOUT });
  const tutors = ((await r.json()) as { data: { id: string; userId: string | null; studentCount: number; facultyId: string | null }[] }).data;
  for (const t of tutors.filter((x) => x.userId && x.studentCount > 2)) {
    const d = await api.get(`${BASE}/api/dev/kpi-test?tutor=${t.id}`, { headers: h(), timeout: API_TIMEOUT });
    if (d.ok() && ((await d.json()) as { dev: boolean }).dev) {
      dev = { id: t.id, facultyId: t.facultyId };
      break;
    }
  }
  expect(dev.id, "dev tyutor").not.toBe("");
  otherFaculty = tutors.find((t) => t.facultyId && t.facultyId !== dev.facultyId)?.facultyId ?? "";

  // 3 ta onlayn tashrif (GPS yo'q → pending) — dev tyutor nomidan.
  const tctx = await request.newContext({ baseURL: BASE, timeout: API_TIMEOUT });
  await loginAs(tctx, { role: "tutor", tutor: dev.id });
  const s = await tctx.get(`${BASE}/api/v1/tutors/${dev.id}/students?size=3`, { timeout: API_TIMEOUT });
  const studs = ((await s.json()) as { data: { id: string }[] }).data;
  expect(studs.length).toBe(3);
  for (const [i, st] of studs.entries()) {
    const v = await tctx.post(`${BASE}/api/v1/visits`, {
      data: { studentId: st.id, visitedAt: new Date(Date.now() - (i + 1) * 60_000).toISOString(), kind: "online", note: `E2E D-124 #${i + 1}` },
      headers: { Origin: BASE },
      timeout: API_TIMEOUT,
    });
    expect(v.status()).toBe(201);
    created.push(((await v.json()) as { data: { id: string } }).data.id);
  }
  await tctx.dispose();
});

test.afterAll(async () => {
  if (dev.id) {
    const r = await api.post(`${BASE}/api/dev/kpi-test?cleanup=${dev.id}&since=${encodeURIComponent(since)}`, { headers: h(), timeout: API_TIMEOUT });
    expect(r.status(), "cleanup").toBe(200);
  }
  await api?.dispose();
});

test("1440: superadmin — /tutors ustuni → Tashriflari → modal → qabul, keyingisi → rad etish", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await loginAs(ctx, { role: "superadmin" });
  const page = await ctx.newPage();

  await page.goto(`${BASE}/tutors?size=200`);
  await expect(page.getByRole("columnheader", { name: "Ko'rib chiqish kerak" })).toBeVisible();
  const link = page.locator(`a[href="/tutors/${dev.id}?tab=visits&status=pending"]`);
  if (await link.count()) {
    await link.first().click();
    await page.waitForURL(/tab=visits&status=pending/);
  } else await page.goto(`${BASE}/tutors/${dev.id}?tab=visits&status=pending`);

  const sec = page.getByTestId("tutor-visits");
  await expect(sec).toBeVisible();
  await expect(sec.getByText("Chorakdagi tashriflar")).toBeVisible();
  await expect(sec.getByText("Norma bajarilishi")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Tasdiqlash holati" })).toContainText("Ko'rib chiqish kerak (");
  await noHScroll(page);
  await page.screenshot({ path: "test-results/e2e/d124-tutor-visits-1440.png", fullPage: true });

  // Qator → modal (URL ?visit=)
  await hydrated(page, '[data-testid="tutor-visits"] tbody tr');
  await sec.locator("tbody tr").filter({ hasText: "Onlayn" }).first().click();
  await page.waitForURL(/visit=/);
  const modal = page.getByTestId("visit-modal");
  await expect(modal).toBeVisible();
  await expect(modal.getByTestId("review-status")).toContainText("Ko'rib chiqish kerak");
  await expect(modal.getByTestId("visit-history")).toContainText("Tashrif kiritildi");
  await expect(modal.getByTestId("visit-suspicion")).toBeVisible();
  await expect(page.getByRole("link", { name: "To'liq sahifada ochish" })).toBeVisible();
  const first = new URL(page.url()).searchParams.get("visit")!;
  expect(created).toContain(first);
  await page.screenshot({ path: "test-results/e2e/d124-modal-1440.png" });

  // Qabul qilish
  const panel = page.getByTestId("review-panel");
  await hydrated(page, '[data-testid="review-panel"] button');
  await panel.getByRole("button", { name: "Qabul qilish" }).click();
  await panel.getByRole("button", { name: "Qabul qilishni tasdiqlash" }).click();
  await expect(panel).toContainText("Qabul qilindi: 1 ta");
  await expect(modal.getByTestId("review-status")).toContainText("Qabul qilingan");
  await expect(modal.getByTestId("visit-history")).toContainText("Qaror: Ko'rib chiqish kerak → Qabul qilingan");

  // Keyingi ko'rib chiqilmagan → boshqa tashrif
  await page.getByTestId("visit-next").click();
  await page.waitForURL((u) => !!u.searchParams.get("visit") && u.searchParams.get("visit") !== first);
  const second = new URL(page.url()).searchParams.get("visit")!;
  expect(created).toContain(second);
  await expect(modal.getByTestId("review-status")).toContainText("Ko'rib chiqish kerak");
  await hydrated(page, '[data-testid="review-panel"] button');
  await panel.getByRole("button", { name: "Rad etish" }).click();
  await expect(panel.locator("textarea[name=note]")).toHaveAttribute("required", "");
  await panel.locator("textarea[name=note]").fill("E2E D-124: talaba bilan bog'lanilmagan");
  await panel.getByRole("button", { name: "Rad etishni tasdiqlash" }).click();
  await expect(panel).toContainText("Rad etildi: 1 ta");
  await expect(modal.getByTestId("review-status")).toContainText("Rad etish sababi: E2E D-124");

  // Yopish → ro'yxat yangilangan (rad etilgan tabida bor)
  await page.keyboard.press("Escape");
  await page.waitForURL((u) => !u.searchParams.get("visit"));
  await expect(modal).toHaveCount(0);
  await page.goto(`${BASE}/tutors/${dev.id}?tab=visits&status=rejected`);
  await expect(page.getByTestId("tutor-visits").locator("tbody")).toContainText("E2E D-124");
  await ctx.close();
});

test("1440: /visits ro'yxatida qator → modal; brauzer 'orqaga' yopadi", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await loginAs(ctx, { role: "superadmin" });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/visits?view=all&tid=${dev.id}&status=pending`);
  await hydrated(page, "table tbody tr");
  // Qator (holat katagi) bosiladi — havola emas.
  await page.locator("table tbody tr").first().getByText("Ko'rib chiqish kerak").first().click();
  await page.waitForURL(/visit=/);
  await expect(page.getByTestId("visit-modal")).toBeVisible();
  expect(page.url()).toContain("/visits?");
  await page.goBack();
  await page.waitForURL((u) => !u.searchParams.get("visit"));
  await expect(page.getByTestId("visit-modal")).toHaveCount(0);
  await ctx.close();
});

test("390: dekan (o'z fakulteti) — modal to'liq ekran, qaror tugmalari bor; begona fakultet dekani → 404", async ({ browser }) => {
  test.skip(!dev.facultyId, "dev tyutor fakultetsiz");
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await loginAs(ctx, { role: "dean", faculty: dev.facultyId! });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/tutors/${dev.id}?tab=visits&status=pending&visit=${created[2]}`);
  const modal = page.getByTestId("visit-modal");
  await expect(modal).toBeVisible();
  await expect(page.getByTestId("review-panel")).toBeVisible();
  const box = await page.locator("dialog[open]").boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(389);
  expect(box!.height).toBeGreaterThanOrEqual(840);
  await page.screenshot({ path: "test-results/e2e/d124-modal-dean-390.png" });
  await page.keyboard.press("Escape");
  await page.waitForURL((u) => !u.searchParams.get("visit"));
  await noHScroll(page);
  await page.screenshot({ path: "test-results/e2e/d124-tutor-visits-390.png", fullPage: true });
  await ctx.close();

  if (otherFaculty) {
    const o = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await loginAs(o, { role: "dean", faculty: otherFaculty });
    const p2 = await o.newPage();
    const res = await p2.goto(`${BASE}/tutors/${dev.id}?tab=visits`);
    expect(res!.status()).toBe(404);
    const r2 = await p2.goto(`${BASE}/visits?view=all&visit=${created[2]}`);
    expect(r2!.status()).toBe(200);
    await expect(p2.getByTestId("visit-modal")).toHaveCount(0);
    await o.close();
  }
});

test("390: tyutor — o'z tashrifi modalda faqat ko'rinadi (qaror tugmalari yo'q)", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await loginAs(ctx, { role: "tutor", tutor: dev.id });
  const page = await ctx.newPage();
  const res = await page.goto(`${BASE}/tutors/${dev.id}?tab=visits&visit=${created[2]}`);
  const url = res && res.status() === 200 && (await page.getByTestId("visit-modal").count()) ? page.url() : null;
  if (!url) await page.goto(`${BASE}/visits?view=all&visit=${created[2]}`);
  const modal = page.getByTestId("visit-modal");
  await expect(modal).toBeVisible();
  await expect(modal.getByTestId("review-status")).toContainText("Ko'rib chiqish kerak");
  await expect(page.getByTestId("review-panel")).toHaveCount(0);
  await expect(page.getByTestId("visit-next")).toHaveCount(0);
  await page.screenshot({ path: "test-results/e2e/d124-modal-tutor-390.png" });
  await ctx.close();
});
