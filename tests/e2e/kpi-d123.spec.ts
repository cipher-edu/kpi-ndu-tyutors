/**
 * D-123: KPI bajarish normalari (Sozlamalar), ish beruvchi modeli nashri (buyruq PDF bilan) va yakuniy natijadan keyingi e'tiroz
 * (tyutor → komissiya raisi → qayta hisob + snapshot). 1440/390 px, gorizontal skroll yo'q.
 * YOZADI: FAQAT `dev:D-123` sinov davrlari (2019/2020, `api/dev/kpi-test?d123setup`), `dev_*` model, `dev:` foydalanuvchilar nomidan;
 * oxirida `?d123cleanup` bilan o'chiriladi. Real davrlar, natijalar va faol nizom modeli o'zgarmaydi.
 */
import { request, test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { API_TIMEOUT, BASE, devToken, loginAs, type LoginParams } from "./helpers";

test.skip(!devToken(), "E2E_DEV_TOKEN(_FILE) berilmagan");
test.describe.configure({ mode: "serial" });

let api: APIRequestContext;
let devTutorId = "";
let ids = { year: "", closed: "", open: "" };
const h = () => ({ "x-dev-token": devToken()!, Origin: BASE });
const admin = { role: "admin" } as unknown as LoginParams;
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

async function noHScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}

test.beforeAll(async () => {
  api = await request.newContext({ baseURL: BASE, timeout: API_TIMEOUT });
  await loginAs(api, admin);
  await api.post(`${BASE}/api/dev/kpi-test?d123cleanup=1`, { headers: h() });
  const d = (await (await api.get(`${BASE}/api/dev/kpi-test?d123=1`, { headers: h() })).json()) as { devTutors: { id: string }[] };
  devTutorId = d.devTutors[0]?.id ?? "";
  expect(devTutorId, "dev tyutor").not.toBe("");
  const r = await api.post(`${BASE}/api/dev/kpi-test?d123setup=${devTutorId}`, { headers: h() });
  expect(r.status(), "setup").toBe(200);
  ids = (await r.json()) as typeof ids;
});

test.afterAll(async () => {
  const r = await api.post(`${BASE}/api/dev/kpi-test?d123cleanup=1`, { headers: h() });
  expect(r.status(), "cleanup").toBe(200);
  await api?.dispose();
});

test("1440: normalar sahifasi — qulf, yopilgan chorak faqat o'qish, saqlash", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await loginAs(ctx, admin);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/settings/kpi-norms?part=A&year=${ids.year}`);
  await expect(page.getByRole("heading", { name: "KPI bajarish normalari", level: 1 })).toBeVisible();
  const card = page.getByTestId("norm-crit-I.a");
  await expect(card).toBeVisible();
  await expect(card.getByText(/maks\./)).toBeVisible();
  const q1 = card.locator("fieldset").filter({ hasText: "1-chorak" });
  const q2 = card.locator("fieldset").filter({ hasText: "2-chorak" });
  await expect(q1.getByLabel(/norma o'rnatish/)).toBeDisabled();
  await q2.getByLabel(/norma o'rnatish/).check();
  await q2.getByLabel(/kerakli ko'rsatkich/).fill("4");
  await q2.getByLabel(/birlik$/).fill("tadbir");
  await expect(page.getByText("1 ta katak o'zgargan")).toBeVisible();
  await page.getByRole("button", { name: "Normalarni saqlash" }).click();
  await expect(page.getByText(/Normalar saqlandi \(1 ta katak\)/)).toBeVisible();
  await expect(page.getByTestId("norm-crit-I.a").locator("fieldset").filter({ hasText: "2-chorak" }).getByLabel(/kerakli ko'rsatkich/)).toHaveValue("4");
  await noHScroll(page);
  await ctx.close();
});

test("1440: ish beruvchi modeli — bloklar, jami 100, nashr (buyruq PDF), davrga biriktirish", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await loginAs(ctx, admin);
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept());
  await page.goto(`${BASE}/kpi/models`);
  await expect(page.getByRole("heading", { name: "Vazirlik nizomi (501-son buyruq)" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ish beruvchi mezonlari (ichki buyruq)", level: 2 })).toBeVisible();
  const form = page.locator("#b-new").locator("xpath=ancestor::section[1]");
  await form.locator('input[name="code"]').fill("dev_e2e");
  await form.locator('input[name="name"]').fill("dev:D-123 Ish beruvchi mezonlari");
  await form.getByRole("button", { name: "Ish beruvchi modelini yaratish" }).click();
  await expect(page.getByText(/Ish beruvchi modeli yaratildi/)).toBeVisible();
  // ikkinchi blok
  const blocks = page.locator("#blocks").locator("xpath=ancestor::section[1]");
  await blocks.locator('form:has(button:text("Blok qo\'shish")) input[name="code"]').fill("2");
  await blocks.locator('form:has(button:text("Blok qo\'shish")) input[name="name"]').fill("Intizom");
  await blocks.getByRole("button", { name: "Blok qo'shish" }).click();
  await expect(page.getByText("Blok qo'shildi")).toBeVisible();
  const add = page.locator("#crit-add").locator("xpath=ancestor::section[1]");
  const addCrit = async (code: string, name: string, kind: string, max: string, block: string) => {
    await add.locator('input[name="code"]').fill(code);
    await add.locator('input[name="name"]').fill(name);
    await add.locator('select[name="kind"]').selectOption(kind);
    await add.locator('input[name="max"]').fill(max);
    await add.locator('select[name="blockId"]').selectOption({ label: block });
    await add.getByRole("button", { name: "Qo'shish" }).click();
    await expect(page.getByText("Mezon qo'shildi")).toBeVisible();
  };
  await addCrit("E1", "Hisobot o'z vaqtida", "boolean", "40", "1. Ish beruvchi mezonlari");
  await expect(page.getByText("40 / 100 ball")).toBeVisible();
  await addCrit("E2", "Ichki tadbirlar", "manual_scale", "60", "2. Intizom");
  await expect(page.getByText("100 / 100 ball")).toBeVisible();
  const pub = page.getByTestId("employer-publish");
  await pub.locator('input[name="docNumber"]').fill("dev-45");
  await pub.locator('input[name="docDate"]').fill("2026-12-01");
  await pub.locator('input[name="approverPosition"]').fill("Rektor");
  await pub.locator('input[name="approverName"]').fill("Sinov Sinovov");
  await pub.locator('input[name="docFile"]').setInputFiles({ name: "buyruq.pdf", mimeType: "application/pdf", buffer: PDF });
  await pub.getByRole("button", { name: "Nashr qilish" }).click();
  await expect(page.getByText(/Versiya nashr qilindi/)).toBeVisible();
  await expect(page.getByText(/Tasdiqlagan: Rektor Sinov Sinovov/)).toBeVisible();
  const href = await page.getByRole("link", { name: "Buyruq fayli (PDF)" }).getAttribute("href");
  const f = await ctx.request.get(`${BASE}${href}`);
  expect(f.status()).toBe(200);
  // davrga biriktirish (faqat sinov davri)
  await page.goto(`${BASE}/kpi/periods/${ids.open}`);
  const emp = page.locator("#employer").locator("xpath=ancestor::section[1]");
  const opt = await emp.locator('select[name="bVersionId"] option', { hasText: "dev:D-123 Ish beruvchi" }).getAttribute("value");
  await emp.locator('select[name="bVersionId"]').selectOption(opt!);
  await emp.getByRole("button", { name: "Saqlash" }).click();
  await expect(page.getByText(/Ish beruvchi mezonlari sozlamasi saqlandi/)).toBeVisible();
  await noHScroll(page);
  await ctx.close();
});

test("1440: e'tiroz — tyutor (sabab + fayl) → rais qanoatlantiradi → qayta hisob, arxiv", async ({ browser }) => {
  const t = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await loginAs(t, { role: "tutor", tutor: devTutorId });
  const page = await t.newPage();
  await page.goto(`${BASE}/kpi/my?periodId=${ids.closed}`);
  await expect(page.getByText(/e'tiroz berishingiz mumkin/)).toBeVisible();
  await page.getByRole("link", { name: "E'tiroz berish" }).first().click();
  const form = page.getByTestId("appeal-form");
  await expect(form).toBeVisible();
  await form.locator('textarea[name="note"]').fill("Ikkinchi tadbir bayonnomasi hisobga olinmagan, ilova qilinmoqda.");
  await form.getByRole("button", { name: "Qoralama yaratish" }).click();
  await expect(form.getByText(/Qoralama saqlandi/)).toBeVisible();
  await form.getByLabel(/Fayl tavsifi/).fill("Tadbir bayonnomasi");
  await form.getByLabel("E'tiroz fayli").setInputFiles({ name: "bayonnoma.pdf", mimeType: "application/pdf", buffer: PDF });
  await expect(form.getByText("Fayl yuklandi")).toBeVisible();
  await expect(form.getByRole("link", { name: "bayonnoma.pdf" })).toBeVisible();
  await form.locator('input[name="confirm"]').check();
  await form.getByRole("button", { name: "E'tirozni yuborish" }).click();
  await expect(form.getByText("Komissiya raisi ko'rib chiqmoqda.")).toBeVisible();
  await expect(form.getByText(/Javob muddati:/)).toBeVisible();
  await t.close();

  const c = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await loginAs(c, { role: "commission_chair" });
  const cp = await c.newPage();
  await cp.goto(`${BASE}/kpi/appeals`);
  await expect(cp.getByRole("heading", { name: "E'tirozlar (yakuniy natija)", level: 1 })).toBeVisible();
  await cp.locator("table a[href*=\"/kpi/appeals?\"]").first().click();
  const det = cp.getByTestId("appeal-detail");
  await expect(det).toBeVisible();
  await expect(det.getByRole("link", { name: "bayonnoma.pdf" })).toBeVisible();
  await det.getByLabel(/Qanoatlantirish/).check();
  await det.locator('input[name="score"]').fill("4.5");
  await det.locator('textarea[name="comment"]').fill("Bayonnoma tasdiqlandi, ball qayta belgilandi.");
  await det.getByRole("button", { name: "Qarorni saqlash" }).click();
  await expect(cp.getByText(/E'tiroz qanoatlantirildi\. Natija qayta hisoblandi, reyting snapshoti #2/)).toBeVisible();
  await cp.goto(`${BASE}/kpi/appeals?tab=archive`);
  await expect(cp.getByText("Qanoatlantirildi").first()).toBeVisible();
  await noHScroll(cp);
  await c.close();

  const t2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await loginAs(t2, { role: "tutor", tutor: devTutorId });
  const p2 = await t2.newPage();
  await p2.goto(`${BASE}/kpi/my?periodId=${ids.closed}&tab=history`);
  await expect(p2.getByRole("heading", { name: "E'tirozlarim" })).toBeVisible();
  await expect(p2.getByText("Bayonnoma tasdiqlandi, ball qayta belgilandi.")).toBeVisible();
  await t2.close();
});

test("390: normalar, modellar, e'tirozlar, Mening KPI — mobil, gorizontal skroll yo'q", async ({ browser }) => {
  const vp = { width: 390, height: 844 };
  const a = await browser.newContext({ viewport: vp });
  await loginAs(a, admin);
  const pa = await a.newPage();
  for (const u of [`/settings/kpi-norms?part=A&year=${ids.year}`, `/settings/kpi-norms?part=B&year=${ids.year}`, "/kpi/models"]) {
    await pa.goto(`${BASE}${u}`);
    await expect(pa.locator("h1")).toBeVisible();
    await noHScroll(pa);
  }
  await a.close();
  const c = await browser.newContext({ viewport: vp });
  await loginAs(c, { role: "commission_chair" });
  const pc = await c.newPage();
  await pc.goto(`${BASE}/kpi/appeals?tab=archive`);
  await expect(pc.locator("h1")).toBeVisible();
  await noHScroll(pc);
  await c.close();
  const t = await browser.newContext({ viewport: vp });
  await loginAs(t, { role: "tutor", tutor: devTutorId });
  const pt = await t.newPage();
  await pt.goto(`${BASE}/kpi/my?periodId=${ids.closed}`);
  await expect(pt.locator("h1")).toBeVisible();
  await noHScroll(pt);
  await t.close();
});
