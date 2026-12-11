/**
 * D-132: Taqdimot (`/presentation`) — standart taqdimot rejimi (1920×1080 slaydlar, overlay boshqaruv, klaviatura → ← Space Home End
 * 1–9 P G Esc, raqam/progress), filtrlar/eksport drawer'da, "Hisobot" — ilova jadvallari; XLSX/CSV; menyuda Dashboard'dan keyin; dekan — faqat o'z fakulteti;
 * tyutor → 404. Faqat o'qish (eksport auditi yoziladi).
 */
import { API_TIMEOUT, BASE, expectNotFound, loginAs, navLinks, openOk, trackConsole } from "./helpers";
import { expect, skipWithoutToken, test } from "./fixture";

skipWithoutToken();

const counter = (page: import("@playwright/test").Page) => page.locator('nav[aria-label="Taqdimot boshqaruvi"] output');

test("rahbariyat: to'g'ridan taqdimot rejimi (sidebar yo'q), menyu bandi; hisobot — ilova jadvallari; filtrlar drawer'da; eksport", async ({ page, context }) => {
  const errors = trackConsole(page);
  await loginAs(context, { role: "leadership" });
  await openOk(page, "/dashboard/overview");
  const links = await navLinks(page);
  expect(links.indexOf("/presentation")).toBe(links.indexOf("/dashboard/overview") + 1);
  await openOk(page, "/presentation");
  // Faqat taqdimot boshqaruvi (AppShell navigatsiyasi yo'q)
  await expect(page.getByRole("navigation")).toHaveCount(1);
  await expect(counter(page)).toContainText(/^01 \/ \d+/);
  await expect(page.locator("section.pres-slide:not(.hidden) h1")).toBeVisible();
  // Filtrlar va eksport — drawer
  await page.mouse.move(400, 400);
  await page.getByRole("button", { name: "Filtrlar va eksport" }).click();
  await expect(page.getByRole("search", { name: "Taqdimot filtrlari" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Excel/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Filtrlar va eksport" })).toHaveCount(0);
  // Hisobot rejimi — xuddi shu slaydlar + ilova jadvallari
  await page.mouse.move(420, 420);
  await page.getByRole("button", { name: "Hisobot rejimi" }).click();
  await expect(page).toHaveURL(/mode=report/);
  expect(await page.locator("section.pres-slide h2").count()).toBeGreaterThanOrEqual(5);
  await expect(page.getByText(/^Jadval \(ilova\)/).first()).toBeVisible();
  for (const f of ["xlsx", "csv"]) {
    const r = await context.request.get(`${BASE}/api/v1/presentation/export?format=${f}`, { timeout: API_TIMEOUT });
    expect(r.status()).toBe(200);
    expect(r.headers()["content-type"]).toContain(f === "xlsx" ? "spreadsheetml" : "text/csv");
  }
  expect(errors).toEqual([]);
});

test("taqdimot: klaviatura (→ Space ← End Home 1–9 P G Esc), raqam va progress", async ({ page, context }) => {
  await loginAs(context, { role: "leadership" });
  await openOk(page, "/presentation");
  const c = counter(page);
  await expect(c).toContainText(/^01 \/ \d+/);
  const total = Number((await c.innerText()).match(/\/\s*(\d+)/)![1]);
  expect(total).toBeGreaterThanOrEqual(6);
  const at = (n: number) => new RegExp(`^${String(n).padStart(2, "0")} /`);
  await page.keyboard.press("ArrowRight");
  await expect(c).toContainText(at(2));
  await expect(page).toHaveURL(/slide=2/);
  await page.keyboard.press(" ");
  await expect(c).toContainText(at(3));
  await page.keyboard.press("ArrowLeft");
  await expect(c).toContainText(at(2));
  await page.keyboard.press("End");
  await expect(c).toContainText(at(total));
  await expect(page.getByRole("progressbar", { name: "Taqdimot jarayoni" })).toHaveAttribute("aria-valuenow", String(total));
  await page.keyboard.press("Home");
  await expect(c).toContainText(at(1));
  await page.keyboard.press("4");
  await expect(c).toContainText(at(4));
  await page.keyboard.press("p");
  await expect(page.getByRole("button", { name: /Avto-o'tishni to'xtatish/ })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("p");
  await page.keyboard.press("g");
  await expect(page.getByRole("dialog", { name: "Slaydlar" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Slaydlar" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/mode=report/);
});

test("dekan: faqat o'z fakulteti (begona fakultet so'rovi e'tiborsiz), filtr qulflangan; tyutor → 404", async ({ page, context, data }) => {
  await loginAs(context, { role: "dean", faculty: data.facultyA });
  await openOk(page, `/presentation?faculty=${data.facultyB}`);
  await page.mouse.move(400, 400);
  await page.getByRole("button", { name: "Filtrlar va eksport" }).click();
  await expect(page.getByText(/^Fakultet: /).first()).toBeVisible();
  const csv = await context.request.get(`${BASE}/api/v1/presentation/export?format=csv&faculty=${data.facultyB}`, { timeout: API_TIMEOUT });
  expect(csv.status()).toBe(200);
  const text = await csv.text();
  const fac = text.split("\r\n\r\n").find((s) => s.startsWith("Fakultetlar"))!;
  expect(fac.trim().split("\r\n")).toHaveLength(3); // sarlavha + ustunlar + bitta fakultet
  await loginAs(context, { role: "tutor", tutor: data.tutorA.id });
  await expectNotFound(page, "/presentation");
  const r = await context.request.get(`${BASE}/api/v1/presentation/export?format=csv`, { timeout: API_TIMEOUT });
  expect(r.status()).toBe(404);
});
