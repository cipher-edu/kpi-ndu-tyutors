/**
 * D-129: KPI dalil yozuvlari — tyutor 2 yozuv × fayllar (≤ 5, ≤ 2 MB, sarlavha) → topshirish; komissiya yozuvlar bo'yicha
 * "hisoblanadi" → tasdiqlangan miqdor; tasdiqlangan dalilda o'chirish tugmalari yo'q. 1440/390 px, gorizontal skroll yo'q.
 * YOZADI: FAQAT `dev:D-129` sinov davri (2018, `api/dev/kpi-test?d129setup`) va `dev:` foydalanuvchilar nomidan; oxirida `?d129cleanup`.
 */
import { request, test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { API_TIMEOUT, BASE, devToken, loginAs, type LoginParams } from "./helpers";

test.skip(!devToken(), "E2E_DEV_TOKEN(_FILE) berilmagan");
test.describe.configure({ mode: "serial" });

let api: APIRequestContext;
let devTutorId = "";
let ids = { period: "", qtyCriterion: "" };
let subId = "";
const h = () => ({ "x-dev-token": devToken()!, Origin: BASE });
const admin = { role: "superadmin" } as LoginParams;
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const BIG = Buffer.concat([PDF, Buffer.alloc(2 * 1024 * 1024 + 100, 0x20)]);
const T1 = "dev:D-129 Ota-onalar yig'ilishi";
const T2 = "dev:D-129 Ma'naviyat soati";

async function noHScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}

test.beforeAll(async () => {
  api = await request.newContext({ baseURL: BASE, timeout: API_TIMEOUT });
  await loginAs(api, admin);
  await api.post(`${BASE}/api/dev/kpi-test?d129cleanup=1`, { headers: h() });
  const d = (await (await api.get(`${BASE}/api/dev/kpi-test?d129=1`, { headers: h() })).json()) as { devTutors: { id: string }[] };
  devTutorId = d.devTutors[0]?.id ?? "";
  expect(devTutorId, "dev tyutor").not.toBe("");
  const r = await api.post(`${BASE}/api/dev/kpi-test?d129setup=${devTutorId}`, { headers: h() });
  expect(r.status(), "setup").toBe(200);
  ids = (await r.json()) as typeof ids;
  expect(ids.qtyCriterion, "quantity_capped mezon").toBeTruthy();
});

test.afterAll(async () => {
  const r = await api.post(`${BASE}/api/dev/kpi-test?d129cleanup=1`, { headers: h() });
  expect(r.status(), "cleanup").toBe(200);
  await api?.dispose();
});

test("1440: tyutor — 2 yozuv × fayllar (sarlavha, 2 MB chegarasi) → topshirish", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await loginAs(ctx, { role: "tutor", tutor: devTutorId });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/kpi/my?periodId=${ids.period}&criterion=${ids.qtyCriterion}`);
  const box = page.getByTestId("evidence-entries");
  await expect(box).toBeVisible();

  const addEntry = async (title: string, date?: string) => {
    await box.getByTestId("entry-add").click();
    const nf = box.getByTestId("entry-new");
    await nf.getByLabel("Yozuv sarlavhasi").fill(title);
    if (date) await nf.getByLabel("Yozuv sanasi").fill(date);
    await nf.getByRole("button", { name: "Yozuvni qo'shish" }).click();
    await expect(box.getByText("Yozuv qo'shildi — endi fayllarni biriktiring")).toBeVisible();
    await expect(box.getByTestId("entry-card").filter({ hasText: title })).toBeVisible();
  };

  // sarlavha 3 belgidan kam — tugma faol emas
  await box.getByTestId("entry-add").click();
  await box.getByTestId("entry-new").getByLabel("Yozuv sarlavhasi").fill("ab");
  await expect(box.getByTestId("entry-new").getByRole("button", { name: "Yozuvni qo'shish" })).toBeDisabled();
  await box.getByTestId("entry-new").getByRole("button", { name: "Bekor qilish" }).click();

  await addEntry(T1, "2018-10-10");
  const c1 = box.getByTestId("entry-card").filter({ hasText: T1 });
  await c1.getByLabel(`Fayllar: ${T1}`).setInputFiles([
    { name: "bayonnoma.pdf", mimeType: "application/pdf", buffer: PDF },
    { name: "royxat.pdf", mimeType: "application/pdf", buffer: PDF },
    { name: "katta.pdf", mimeType: "application/pdf", buffer: BIG },
  ]);
  await expect(c1.getByText(/2 MB dan katta \(2\.0 MB\)/)).toBeVisible();
  await c1.getByTestId("pending-file").filter({ hasText: "katta.pdf" }).getByRole("button", { name: "Olib tashlash" }).click();
  await c1.getByLabel("Fayl sarlavhasi: bayonnoma.pdf").fill("Yig'ilish bayonnomasi");
  await c1.getByRole("button", { name: "Yuklash (2)" }).click();
  await expect(c1.getByText(/2 ta fayl yuklandi/)).toBeVisible();
  await expect(c1.getByText("Yig'ilish bayonnomasi")).toBeVisible();
  await expect(c1.getByText("2 / 5 fayl")).toBeVisible();

  await addEntry(T2);
  const c2 = box.getByTestId("entry-card").filter({ hasText: T2 });
  await expect(page.getByTestId("submit-problem")).toContainText(T2);
  // katta rasm (> 2 MB, shovqinli PNG) → klientda JPEG'ga siqish taklifi
  const png = await page.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 1400;
    c.height = 1400;
    const g = c.getContext("2d")!;
    const im = g.createImageData(1400, 1400);
    for (let i = 0; i < im.data.length; i++) im.data[i] = i % 4 === 3 ? 255 : Math.floor(Math.random() * 256);
    g.putImageData(im, 0, 0);
    const b = await new Promise<Blob>((r) => c.toBlob((x) => r(x!), "image/png"));
    const u8 = new Uint8Array(await b.arrayBuffer());
    let bin = "";
    for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    return btoa(bin);
  });
  const pngBuf = Buffer.from(png, "base64");
  expect(pngBuf.length).toBeGreaterThan(2 * 1024 * 1024);
  await c2.getByLabel(`Fayllar: ${T2}`).setInputFiles([
    { name: "foto.pdf", mimeType: "application/pdf", buffer: PDF },
    { name: "shovqin.png", mimeType: "image/png", buffer: pngBuf },
  ]);
  await expect(c2.getByText(/rasmni siqib yuklash mumkin/)).toBeVisible();
  await c2.getByRole("button", { name: /Siqish/ }).click();
  await expect(c2.getByTestId("pending-file").filter({ hasText: "shovqin.jpg" })).toBeVisible();
  await c2.getByRole("button", { name: "Yuklash (2)" }).click();
  await expect(c2.getByText(/2 ta fayl yuklandi/)).toBeVisible();
  await expect(box.getByTestId("entries-counter")).toContainText("2 /");
  await expect(box.getByTestId("entries-counter")).toContainText("4 fayl");

  // yozuvni tahrirlash
  await c2.getByRole("button", { name: "Tahrirlash" }).click();
  const c2e = box.getByTestId("entry-card").nth(1); // tahrir rejimida sarlavha — input qiymati (matn emas)
  await c2e.getByLabel("Yozuv izohi").fill("2-kurs talabalari bilan");
  await c2e.getByRole("button", { name: "Saqlash" }).click();
  await expect(box.getByTestId("entry-card").filter({ hasText: "2-kurs talabalari bilan" })).toBeVisible();

  await expect(page.getByTestId("qty-hint")).toContainText("Yozuvlar: 2 ta");
  await expect(page.getByTestId("submit-problem")).toHaveCount(0);
  await page.locator('input[name="confirm"]').check();
  await page.getByRole("button", { name: "Topshirish" }).click();
  await expect(page.getByText(/Topshirildi\. Baholash muddati/)).toBeVisible();
  await expect(box.getByRole("button", { name: "Yozuv qo'shish" })).toHaveCount(0);
  await expect(box.getByRole("button", { name: /O'chirish/ })).toHaveCount(0);
  await noHScroll(page);

  const my = (await (await ctx.request.get(`${BASE}/api/v1/kpi/submissions?periodId=${ids.period}`)).json()) as { data: { criteria: { id: string; submission: { id: string; quantity: number | null } | null }[] } };
  const sub = my.data.criteria.find((c) => c.id === ids.qtyCriterion)?.submission;
  expect(sub?.quantity).toBe(2);
  subId = sub!.id;
  await ctx.close();
});

test("1440: komissiya — yozuvlar bo'yicha baholash (1 ta hisoblanadi → miqdor 1)", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await loginAs(ctx, { role: "commission_chair" });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/kpi/review?periodId=${ids.period}&mine=0`);
  await expect(page.getByRole("columnheader", { name: "Yozuv / fayl" })).toBeVisible();
  await expect(page.getByText("2 / 4").first()).toBeVisible();
  await page.goto(`${BASE}/kpi/review?periodId=${ids.period}&mine=0&submission=${subId}`);
  const dlg = page.getByRole("dialog");
  await dlg.getByRole("button", { name: "Olish" }).click();
  await expect(dlg.getByTestId("review-entry")).toHaveCount(2);
  await expect(dlg.getByTestId("review-entry").filter({ hasText: T1 }).getByRole("link", { name: /Yig'ilish bayonnomasi/ })).toBeVisible();
  await expect(dlg.getByTestId("approved-qty")).toHaveValue("2");
  await dlg.getByLabel(`Hisoblanadi: ${T2}`).uncheck();
  await expect(dlg.getByTestId("approved-qty")).toHaveValue("1");
  await dlg.getByRole("button", { name: /^Tasdiqlash/ }).click();
  await expect(dlg.getByText("Tasdiqlandi").first()).toBeVisible();
  await noHScroll(page);
  await ctx.close();

  const t = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await loginAs(t, { role: "tutor", tutor: devTutorId });
  const p2 = await t.newPage();
  await p2.goto(`${BASE}/kpi/my?periodId=${ids.period}&criterion=${ids.qtyCriterion}`);
  const box = p2.getByTestId("evidence-entries");
  await expect(box.getByTestId("entry-card").filter({ hasText: T1 }).getByText("Hisoblandi")).toBeVisible();
  await expect(box.getByTestId("entry-card").filter({ hasText: T2 }).getByText("Hisoblanmadi")).toBeVisible();
  await expect(box.getByText(/Tasdiqlangan\/rad etilgan hujjatni o'chirib bo'lmaydi/)).toBeVisible();
  await expect(box.getByRole("button", { name: /O'chirish/ })).toHaveCount(0);
  // server ham taqiqlaydi (409)
  const det = (await (await t.request.get(`${BASE}/api/v1/kpi/submissions/${subId}`)).json()) as { data: { entries: { id: string }[] } };
  const del = await t.request.delete(`${BASE}/api/v1/kpi/submissions/${subId}/entries/${det.data.entries[0].id}`, { headers: { Origin: BASE } });
  expect(del.status()).toBe(409);
  await t.close();
});

test("390: Mening KPI (yozuvlar) va komissiya navbati — mobil, gorizontal skroll yo'q", async ({ browser }) => {
  const vp = { width: 390, height: 844 };
  const t = await browser.newContext({ viewport: vp });
  await loginAs(t, { role: "tutor", tutor: devTutorId });
  const pt = await t.newPage();
  await pt.goto(`${BASE}/kpi/my?periodId=${ids.period}&criterion=${ids.qtyCriterion}`);
  await expect(pt.getByTestId("evidence-entries")).toBeVisible();
  await expect(pt.getByTestId("entry-card")).toHaveCount(2);
  await noHScroll(pt);
  await t.close();
  const c = await browser.newContext({ viewport: vp });
  await loginAs(c, { role: "commission_chair" });
  const pc = await c.newPage();
  await pc.goto(`${BASE}/kpi/review?periodId=${ids.period}&tab=done&submission=${subId}`);
  await expect(pc.getByRole("dialog").getByTestId("review-entry")).toHaveCount(2);
  await noHScroll(pc);
  await c.close();
});
