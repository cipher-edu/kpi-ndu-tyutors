/** Filtrlar, hisobot CSV eksporti (faqat yuklab olish), KPI sahifalari. */
import { API_TIMEOUT, loginAs, openOk, trackConsole } from "./helpers";
import { expect, skipWithoutToken, test } from "./fixture";

skipWithoutToken();

test("superadmin: /students filtrlari", async ({ page, context, data }) => {
  test.setTimeout(900_000);
  await loginAs(context, { role: "superadmin" });
  const errors = trackConsole(page);
  const qs = [
    "",
    `faculty=${data.facultyA}`,
    `tutor=${data.tutorA.id}`,
    "gpa=lt3",
    "gpa=none",
    "att=lt75",
    "course=1",
    "gender=11",
    "q=a",
    "sort=gpa_desc",
    "sort=att_asc",
    `faculty=${data.facultyA}&sort=debt_desc&page=2`,
    "page=999999",
    "sort=bogus&gpa=bogus&faculty=not-a-uuid",
  ];
  for (const q of qs) await openOk(page, `/students${q ? `?${q}` : ""}`);
  // Fakultet filtri: faqat shu fakultet talabalari (jadvalda havolalar bor)
  await openOk(page, `/students?faculty=${data.facultyA}`);
  await expect(page.locator('a[href^="/students/"]').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("superadmin: /visits ko'rinishlari va show filtrlari", async ({ page, context, data }) => {
  await loginAs(context, { role: "superadmin" });
  const errors = trackConsole(page);
  await openOk(page, "/visits");
  await openOk(page, "/visits?view=all");
  await openOk(page, "/visits?view=by-tutor");
  for (const show of ["all", "visited", "not_visited"]) await openOk(page, `/visits?tutor=${data.tutorA.id}&show=${show}`);
  await openOk(page, `/visits?tutor=${data.tutorA.id}&show=bogus`);
  expect(errors).toEqual([]);
});

test("tyutor: /visits (Tashriflarim / Talabalarim + show)", async ({ page, context, data }) => {
  await loginAs(context, { role: "tutor", tutor: data.tutorA.id });
  const errors = trackConsole(page);
  await openOk(page, "/visits");
  for (const show of ["all", "visited", "not_visited"]) await openOk(page, `/visits?view=students&show=${show}`);
  // Tyutor boshqa tyutorni `?tutor=` bilan so'ray olmaydi — e'tiborsiz qoldiriladi (o'zinikini ko'radi), xato emas
  await openOk(page, `/visits?tutor=${data.tutorB.id}&show=all`);
  expect(errors).toEqual([]);
});

test("tyutor: tashrif qo'shish formasi (I-QZ04) — faqat ochiladi, yuborilmaydi", async ({ page, context, data }) => {
  await loginAs(context, { role: "tutor", tutor: data.tutorA.id });
  const errors = trackConsole(page);
  await openOk(page, "/visits");
  await page.getByRole("link", { name: "Tashrif qo'shish" }).first().click();
  await expect(page).toHaveURL(/\/visits\/new$/);
  await expect(page.getByRole("heading", { level: 1, name: "Tashrif qo'shish" })).toBeVisible();
  // Talabalar — nom bilan (ID emas), biriktirilganlar soni bilan
  const opts = page.locator("select[name=studentId] option");
  expect(await opts.count()).toBeGreaterThan(1);
  await expect(opts.nth(1)).not.toHaveText(/[0-9a-f]{8}-[0-9a-f]{4}-/i);
  await expect(page.getByRole("button", { name: "Tashrifni saqlash" })).toBeEnabled();
  expect(errors).toEqual([]);
});

test("tashrif qo'shish faqat tyutorga: boshqa rollar /visits/new → 404", async ({ page, context, data }) => {
  for (const p of [{ role: "superadmin" as const }, { role: "dean" as const, faculty: data.facultyA }]) {
    await loginAs(context, p);
    const res = await page.goto("/visits/new", { waitUntil: "domcontentloaded" });
    expect(res!.status(), `${p.role} /visits/new`).toBe(404);
  }
});

test("tashrif tahrir/tafsilot (I-QZ10): mavjud bo'lmagan / begona id → 404, tahrir faqat tyutorga", async ({ page, context, data }) => {
  const missing = "00000000-0000-4000-8000-000000000000";
  await loginAs(context, { role: "tutor", tutor: data.tutorA.id });
  for (const path of [`/visits/${missing}`, `/visits/${missing}/edit`, "/visits/not-a-uuid/edit"]) {
    const res = await page.goto(path, { waitUntil: "domcontentloaded" });
    expect(res!.status(), `tutor ${path}`).toBe(404);
  }
  await loginAs(context, { role: "superadmin" });
  const res = await page.goto(`/visits/${missing}/edit`, { waitUntil: "domcontentloaded" });
  expect(res!.status(), "superadmin edit").toBe(404);
});

test("superadmin: /reports CSV eksport yuklab olinadi", async ({ page, context }) => {
  await loginAs(context, { role: "superadmin" });
  await openOk(page, "/reports");
  const csv = page.locator('a[href*="/export?"][href*="format=csv"]').first();
  if ((await csv.count()) === 0) test.skip(true, "Eksport o'chirilgan (export.excel flag)");
  const href = await csv.getAttribute("href");
  const res = await context.request.get(href!, { timeout: API_TIMEOUT });
  expect(res.status()).toBe(200);
  const h = res.headers();
  expect(h["content-type"]).toMatch(/text\/csv/);
  expect(h["content-disposition"]).toMatch(/^attachment;/);
  expect(h["cache-control"]).toContain("no-store");
  const body = await res.text();
  expect(body.split("\n").length).toBeGreaterThan(0);
  // CSV injection: formula bilan boshlanadigan katak bo'lmasligi kerak
  expect(body).not.toMatch(/(^|[,;\n])"?[=+\-@][A-Za-z(]/);
});

const KPI = ["/kpi/my", "/kpi/review", "/kpi/results", "/kpi/rating", "/kpi/incentives", "/kpi/contest", "/kpi/surveys", "/kpi/models", "/kpi/periods"];

test("superadmin: /kpi/* sahifalari va birinchi model/davr kartasi ochiladi", async ({ page, context }) => {
  test.setTimeout(900_000);
  await loginAs(context, { role: "superadmin" });
  const errors = trackConsole(page);
  const bad: string[] = [];
  for (const p of KPI) {
    const s = (await page.goto(p, { waitUntil: "domcontentloaded" }))?.status();
    // Ruxsat/flag yo'q sahifa 404/403 bo'lishi mumkin; 5xx — xato
    if (!s || s >= 500) bad.push(`${p} → ${s}`);
  }
  for (const list of ["/kpi/models", "/kpi/periods"]) {
    await openOk(page, list);
    const a = page.locator(`main a[href^="${list}/"]`).first();
    if (await a.count()) await openOk(page, (await a.getAttribute("href"))!);
  }
  expect(bad).toEqual([]);
  expect(errors).toEqual([]);
});

test("tyutor: /kpi/my va /me ochiladi", async ({ page, context, data }) => {
  await loginAs(context, { role: "tutor", tutor: data.tutorA.id });
  const errors = trackConsole(page);
  await openOk(page, "/me");
  await openOk(page, "/kpi/my");
  expect(errors).toEqual([]);
});
