/**
 * S-W4-01: nonce'li CSP — har rolning asosiy sahifalari, ommaviy so'rovnoma (/s/[token]), login va HEMIS OAuth start
 * CSP buzilishisiz ishlaydi (`securitypolicyviolation` hodisasi va konsolda "Content Security Policy" yo'q).
 * HEMIS'ga so'rov YUBORILMAYDI: talaba kartochkasi (HEMIS attendance-list) ochilmaydi; OAuth start redirect'i kuzatilmaydi.
 */
import type { Page } from "@playwright/test";
import { API_TIMEOUT, BASE, loginAs, openOk, type LoginParams } from "./helpers";
import { expect, skipWithoutToken, test } from "./fixture";

skipWithoutToken();

/** CSP buzilishlarini yig'adi: brauzer hodisasi (init script) + konsol xabarlari. */
async function trackCsp(page: Page): Promise<() => Promise<string[]>> {
  const consoleHits: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy|Content-Security-Policy/i.test(m.text())) consoleHits.push(`${page.url()} :: ${m.text().slice(0, 300)}`);
  });
  await page.addInitScript(() => {
    const w = window as unknown as { __csp?: string[] };
    w.__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => w.__csp!.push(`${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`));
  });
  const all: string[] = [];
  return async () => {
    const inPage = await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? []).catch(() => []);
    all.push(...inPage.map((v) => `${page.url()} :: ${v}`));
    return [...consoleHits, ...all];
  };
}

/** Sahifani ochadi, CSP sarlavhasi va nonce'li skriptlarni tekshiradi, gidratsiya tugashini kutadi. */
async function openCsp(page: Page, path: string, collect: () => Promise<string[]>, sink: string[], expectStatus = 200): Promise<void> {
  const res = await page.goto(path, { waitUntil: "load" });
  expect(res, path).not.toBeNull();
  expect(res!.status(), `${path} status`).toBe(expectStatus);
  const csp = res!.headers()["content-security-policy"] ?? "";
  expect(csp, `${path} CSP`).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
  // Server HTML'idagi barcha <script> teglarida nonce bor (runtime qo'shganlari — 'strict-dynamic' bilan ruxsat).
  const html = await res!.text().catch(() => "");
  const unsigned = (html.match(/<script\b[^>]*>/gi) ?? []).filter((t) => !/\snonce="/i.test(t));
  expect(unsigned, `${path}: nonce'siz <script>`).toEqual([]);
  await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {});
  sink.push(...(await collect()));
}

const ROLE_PAGES: { p: (d: { facultyA: string; tutorA: string }) => LoginParams; pages: (d: { tutorA: string }) => string[] }[] = [
  {
    p: () => ({ role: "superadmin" }),
    pages: (d) => ["/dashboard/overview", "/students", "/tutors", `/tutors/${d.tutorA}`, "/visits", "/kpi/periods", "/kpi/models", "/kpi/results", "/reports", "/settings", "/monitoring/students"],
  },
  { p: (d) => ({ role: "dean", faculty: d.facultyA }), pages: (d) => ["/dashboard/overview", "/students", "/tutors", `/tutors/${d.tutorA}`, "/visits", "/reports"] },
  { p: (d) => ({ role: "tutor", tutor: d.tutorA }), pages: () => ["/me", "/visits", "/kpi/my"] },
  { p: () => ({ role: "leadership" }), pages: () => ["/dashboard/overview", "/kpi/results", "/reports"] },
  { p: () => ({ role: "commission_chair" }), pages: () => ["/kpi/review"] },
];

for (const rp of ROLE_PAGES) {
  test(`CSP: ${rp.p({ facultyA: "-", tutorA: "-" }).role} sahifalari buzilishsiz`, async ({ page, context, data }) => {
    test.setTimeout(900_000);
    const me = await loginAs(context, rp.p({ facultyA: data.facultyA, tutorA: data.tutorA.id }));
    const collect = await trackCsp(page);
    const violations: string[] = [];
    await openCsp(page, me.redirect, collect, violations);
    // /settings → birinchi bo'limga redirect (brauzer kuzatadi, yakuniy javob 200)
    for (const path of rp.pages({ tutorA: data.tutorA.id })) await openCsp(page, path, collect, violations);
    // Mijoz navigatsiyasi (strict-dynamic: chunk'larni nonce'li runtime yuklaydi)
    const link = page.locator("nav.te-nav a[href^='/']").first();
    if (await link.count()) {
      await link.click();
      await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {});
      violations.push(...(await collect()));
    }
    expect(violations, "CSP buzilishlari").toEqual([]);
  });
}

test("CSP: ommaviy sahifalar — /login, /s/[token], HEMIS OAuth start", async ({ browser, playwright }) => {
  const ctx = await browser.newContext({ baseURL: BASE });
  const page = await ctx.newPage();
  const collect = await trackCsp(page);
  const violations: string[] = [];
  await openCsp(page, "/login", collect, violations);
  await expect(page.locator('a[href*="/api/auth/hemis/"]').first()).toBeVisible();
  await openCsp(page, "/s/w4-csp-check-invalid-token", collect, violations);
  await openOk(page, "/login");
  expect(violations, "CSP buzilishlari").toEqual([]);
  await ctx.close();
  // OAuth start: 302 HEMIS'ga (kuzatilmaydi — HEMIS'ga so'rov yo'q); javobda CSP bor, form-action redirect'ga ta'sir qilmaydi (havola).
  const anon = await playwright.request.newContext({ baseURL: BASE, maxRedirects: 0, timeout: API_TIMEOUT });
  const r = await anon.get("/api/auth/hemis/employee/start");
  expect([302, 303, 307]).toContain(r.status());
  expect(r.headers()["content-security-policy"] ?? "").toContain("frame-ancestors 'none'");
  await anon.dispose();
});
