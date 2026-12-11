/**
 * D-130 e2e: Dashboard → Umumiy → "Kontrakt qarzdorligi" (kartalar, fakultet / kurs jadvallari + JAMI, URL saralash,
 * matritsa, qator → /students?contract=debt, Excel eksport, /reports katalogi). Superadmin va dekan; 1440 va 390 px.
 * Faqat o'qiydi (eksport — faqat yuklab olish; audit yozuvi eksport siyosatining o'zi).
 */
import { type Page } from "@playwright/test";
import { loginAs, trackConsole } from "./helpers";
import { expect, skipWithoutToken, test } from "./fixture";

skipWithoutToken();
test.describe.configure({ mode: "serial" });

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];
const SHOTS = process.env.E2E_SHOTS_DIR;

async function noHScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}
const num = (s: string) => Number(s.replace(/[^\d]/g, ""));

async function rowDebts(page: Page, testId: string): Promise<number[]> {
  return (await page.getByTestId(testId).locator("tbody tr td:nth-child(6)").allInnerTexts()).map(num);
}

test("superadmin: kontrakt qarzdorligi — kartalar, JAMI, saralash, drill-down, eksport", async ({ browser }) => {
  test.setTimeout(6 * 60_000);
  for (const vp of VIEWPORTS) {
    const ctx = await browser.newContext({ viewport: vp, locale: "uz-UZ", timezoneId: "Asia/Tashkent" });
    await loginAs(ctx, { role: "superadmin" });
    const page = await ctx.newPage();
    const errors = trackConsole(page);
    await page.goto("/dashboard/overview");
    const sec = page.getByTestId("contract-debt");
    await expect(sec).toBeVisible();
    await expect(page.getByTestId("contract-debt-year")).toContainText(/\d{4}-\d{4} o'quv yili/);
    await expect(page.getByTestId("contract-debt-cards")).toContainText("Jami qarz");
    // Fakultetlar: standart — qarz kamayish tartibida; JAMI = qatorlar yig'indisi.
    const debts = await rowDebts(page, "contract-debt-faculties");
    expect(debts.length).toBeGreaterThan(1);
    expect([...debts].sort((a, b) => b - a)).toEqual(debts);
    const total = num(await page.getByTestId("contract-debt-faculties-total").locator("td:nth-child(6)").innerText());
    expect(debts.reduce((a, b) => a + b, 0)).toBe(total);
    const courseDebts = await rowDebts(page, "contract-debt-courses");
    expect(courseDebts.reduce((a, b) => a + b, 0)).toBe(total);
    // Jadvallar mobil'da gorizontal skrolli konteynerda — sahifaning o'zi skrollanmaydi.
    await noHScroll(page);
    if (vp.width === 1440) await expect(page.getByTestId("contract-debt-matrix")).toBeVisible();
    if (SHOTS) await sec.screenshot({ path: `${SHOTS}/d130-superadmin-${vp.width}.png` });

    if (vp.width === 1440) {
      // URL-driven saralash: "Qarz" sarlavhasi → o'sish tartibi.
      await page.getByTestId("contract-debt-faculties").locator("thead th").nth(5).locator("a").click();
      await page.waitForURL(/dfs=debt/);
      const asc = await rowDebts(page, "contract-debt-faculties");
      expect([...asc].sort((a, b) => a - b)).toEqual(asc);
      // Qator → /students (fakultet + qarzdor filtri), qarzdorlar soni mos.
      const first = page.getByTestId("contract-debt-faculties").locator("tbody tr").first();
      const debtors = num((await first.locator("td:nth-child(3)").innerText()).split("\n")[0]!);
      await first.locator("td").first().locator("a").click();
      await page.waitForURL(/\/students\?.*contract=debt/);
      expect(page.url()).toMatch(/faculty=[0-9a-f-]{36}/);
      await expect(page.locator('select[name="contract"]')).toHaveValue("debt");
      await expect(page.getByText(/^Kontrakt qarzdorlari$/).first()).toBeVisible();
      expect(await page.locator("main").innerText()).toContain(new Intl.NumberFormat("en-US").format(debtors).replace(/,/g, " "));
      // Eksport (XLSX) va /reports katalogi.
      await page.goto("/dashboard/overview");
      const href = await page.getByTestId("contract-debt-export").getAttribute("href");
      const res = await page.request.get(href!);
      expect(res.status()).toBe(200);
      expect(res.headers()["content-type"]).toContain("spreadsheetml");
      await page.goto("/reports?type=contract_debt");
      await expect(page.getByRole("heading", { name: "Kontrakt qarzdorligi" })).toBeVisible();
      await expect(page.locator("main")).toContainText("JAMI");
    }
    expect(errors, "konsol xatolari").toEqual([]);
    await ctx.close();
  }
});

test("dekan: faqat o'z fakulteti, kurs kesimi shu fakultet bo'yicha", async ({ browser, data }) => {
  test.setTimeout(4 * 60_000);
  for (const vp of VIEWPORTS) {
    const ctx = await browser.newContext({ viewport: vp, locale: "uz-UZ", timezoneId: "Asia/Tashkent" });
    await loginAs(ctx, { role: "dean", faculty: data.facultyA });
    const page = await ctx.newPage();
    const errors = trackConsole(page);
    await page.goto(`/dashboard/overview?faculty=${data.facultyB}`);
    const sec = page.getByTestId("contract-debt");
    await expect(sec).toBeVisible();
    await expect(page.getByTestId("contract-debt-faculties").locator("tbody tr")).toHaveCount(1);
    const link = await page.getByTestId("contract-debt-faculties").locator("tbody tr a").first().getAttribute("href");
    expect(link).toContain(`faculty=${data.facultyA}`);
    const total = num(await page.getByTestId("contract-debt-faculties-total").locator("td:nth-child(6)").innerText());
    const courseDebts = await rowDebts(page, "contract-debt-courses");
    expect(courseDebts.reduce((a, b) => a + b, 0)).toBe(total);
    await noHScroll(page);
    if (SHOTS) await sec.screenshot({ path: `${SHOTS}/d130-dean-${vp.width}.png` });
    expect(errors, "konsol xatolari").toEqual([]);
    await ctx.close();
  }
});
