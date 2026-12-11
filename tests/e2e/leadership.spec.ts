/**
 * D-122: Rahbariyat paneli va vazirlik shaklidagi hisobotlar — rahbariyat (universitet) va dekan (o'z fakulteti) ko'rinishi,
 * tyutorga 404, chop etish sahifasi (sarlavha + imzo joylari), XLSX eksport. Faqat o'qish (eksport/chop etish auditi yoziladi).
 */
import { API_TIMEOUT, BASE, expectNotFound, loginAs, navLinks, openOk, trackConsole } from "./helpers";
import { expect, skipWithoutToken, test } from "./fixture";

skipWithoutToken();

test("rahbariyat: panel — reyting, dinamika, tyutorsiz, top/zaif, issiqlik xaritasi; menyu bandi", async ({ page, context }) => {
  const errors = trackConsole(page);
  await loginAs(context, { role: "leadership" });
  await openOk(page, "/dashboard/leadership");
  await expect(page.getByRole("heading", { level: 1, name: "Rahbariyat paneli" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Fakultetlar reytingi" })).toBeVisible();
  expect(await page.getByRole("table", { name: "Fakultetlar reytingi" }).locator("tbody tr").count()).toBeGreaterThan(1);
  for (const h of ["Chorak dinamikasi", "Tyutorsiz talabalar (fakultetlar bo'yicha)", "Eng yaxshi 10 tyutor", "Eng zaif 10 tyutor", "Tyutorlar issiqlik xaritasi"])
    await expect(page.getByRole("heading", { name: h })).toBeVisible();
  expect(await page.locator("table").filter({ hasText: "Davomat" }).last().locator("tbody tr").count()).toBeGreaterThan(0);
  await expect(page.getByRole("search", { name: "Panel filtrlari" }).getByRole("combobox")).toHaveCount(3);
  expect(await navLinks(page)).toContain("/dashboard/leadership");
  expect(errors).toEqual([]);
});

test("dekan: faqat o'z fakulteti (begona fakultet so'rovi e'tiborsiz), filtr qulflangan; tyutor → 404", async ({ page, context, data }) => {
  await loginAs(context, { role: "dean", faculty: data.facultyA });
  await openOk(page, `/dashboard/leadership?faculty=${data.facultyB}`);
  await expect(page.getByText(/^Fakultet: /).first()).toBeVisible();
  const rows = page.getByRole("table", { name: "Fakultetlar reytingi" }).locator("tbody tr");
  await expect(rows).toHaveCount(1);
  const own = (await rows.first().locator("td, th").nth(1).innerText()).trim();
  await openOk(page, "/reports/print/unassigned");
  await expect(page.getByText(`Fakultet: ${own}`)).toBeVisible();
  await loginAs(context, { role: "tutor", tutor: data.tutorA.id });
  await expectNotFound(page, "/dashboard/leadership");
  await expectNotFound(page, "/reports/print/tutor_quarterly");
});

test("vazirlik hisobotlari: choraklik hisobot — filtrlar, PDF (chop etish) sahifasi, XLSX", async ({ page, context }) => {
  await loginAs(context, { role: "leadership" });
  await openOk(page, "/reports?type=tutor_quarterly");
  await expect(page.getByRole("heading", { name: "Tyutorlar faoliyati choraklik hisoboti" })).toBeVisible();
  await expect(page.locator('select[name="quarter"]')).toBeVisible();
  const pdf = page.getByRole("link", { name: "PDF (chop etish)" });
  await expect(pdf).toBeVisible();
  const href = (await pdf.getAttribute("href"))!;
  expect(href).toMatch(/^\/reports\/print\/tutor_quarterly\?.*quarter=/);
  await openOk(page, href);
  await expect(page.getByText(/^Hisobot davri: /).first()).toBeVisible();
  await expect(page.getByRole("region", { name: "Imzolar" })).toContainText("Prorektor");
  await expect(page.getByRole("button", { name: "Chop etish / PDF" })).toBeVisible();
  const x = await context.request.get(`${BASE}/api/v1/reports/kpi_annual/export?format=xlsx`, { timeout: API_TIMEOUT });
  expect(x.status()).toBe(200);
  expect(x.headers()["content-type"]).toContain("spreadsheetml");
});
