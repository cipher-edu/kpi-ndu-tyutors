/**
 * D-125 (C): `FilterBar` (src/components/tutors/UrlControls.tsx) — qidiruv debounce effekti + `loading.tsx` bilan sahifa
 * cheksiz qayta yuklanmasligi. Har sahifada: yuklash → qidiruv/filtr → 60 s kuzatuv; RSC so'rovlari va URL o'zgarishlari
 * sanaladi. Shuningdek `?page=2` filtr effekti tomonidan "1-sahifa"ga qaytarilmasligi. FAQAT o'qiydi.
 */
import type { Page } from "@playwright/test";
import { loginAs } from "./helpers";
import { expect, skipWithoutToken, test } from "./fixture";

skipWithoutToken();

const WATCH_MS = Number(process.env.FILTERBAR_WATCH_MS ?? 60_000);

const trackers = new WeakMap<Page, ReturnType<typeof makeTracker>>();
function track(page: Page) {
  const t = trackers.get(page) ?? makeTracker(page);
  trackers.set(page, t);
  t.rsc = 0;
  t.at.length = 0;
  t.t0 = Date.now();
  return t;
}
function makeTracker(page: Page) {
  const s = { rsc: 0, nav: 0, urls: [] as string[], at: [] as number[], t0: Date.now() };
  page.on("request", (r) => {
    const h = r.headers();
    // Prefetch va dev HMR yangilanishi (boshqa fayl tahriri) hisobga olinmaydi — faqat ilova navigatsiyalari.
    if ((h["rsc"] === "1" || r.url().includes("_rsc=")) && !h["next-router-prefetch"] && !h["next-hmr-refresh"]) {
      s.rsc++;
      s.at.push(Math.round((Date.now() - s.t0) / 100) / 10);
      if (process.env.FILTERBAR_DEBUG) console.log("RSC", Math.round((Date.now() - s.t0) / 100) / 10, r.method(), r.url().replace(/^https?:\/\/[^/]+/, ""), h["next-action"] ? "action" : "", h["next-url"] ?? "");
    }
  });
  page.on("framenavigated", (f) => {
    if (f === page.mainFrame()) {
      s.nav++;
      s.urls.push(f.url().replace(/^https?:\/\/[^/]+/, ""));
    }
  });
  return s;
}

/** URL o'zgarishi (client navigatsiya `history.replaceState`) — `framenavigated` chiqmasligi mumkin, shuning uchun polling. */
async function urlChanges(page: Page, ms: number): Promise<string[]> {
  const seen: string[] = [page.url()];
  const end = Date.now() + ms;
  while (Date.now() < end) {
    await page.waitForTimeout(250);
    const u = page.url();
    if (u !== seen[seen.length - 1]) seen.push(u);
  }
  return seen.map((u) => u.replace(/^https?:\/\/[^/]+/, ""));
}

async function hydrated(page: Page) {
  await page.waitForFunction(() => {
    const b = document.querySelector('[role="search"]');
    return !!b && Object.keys(b).some((k) => k.startsWith("__react"));
  });
}

type Case = { path: string; role: "superadmin" | "tutor"; search?: string; select?: boolean };

async function check(page: Page, c: Case) {
  const s = track(page);
  await page.goto(c.path);
  await page.locator("main h1").first().waitFor();
  await page.waitForTimeout(1500);
  if (!(await page.locator('[role="search"]').count())) {
    console.log(JSON.stringify({ path: c.path, skipped: "FilterBar yo'q (bo'sh holat)" }));
    return;
  }
  await hydrated(page);
  if (c.search && !(await page.locator('[role="search"] input[type="search"]').count())) c = { ...c, search: undefined };
  if (c.search) {
    await page.locator('[role="search"] input[type="search"]').first().fill(c.search);
  }
  if (c.select) {
    const sel = page.locator('[role="search"] select').first();
    if (await sel.count()) {
      const val = await sel.evaluate((el) => (el as HTMLSelectElement).options[1]?.value ?? "");
      if (val) await sel.selectOption(val);
    }
  }
  const t0 = { rsc: s.rsc };
  const urls = await urlChanges(page, WATCH_MS);
  const rsc = s.rsc - t0.rsc;
  console.log(JSON.stringify({ path: c.path, rscIn60s: rsc, urlChanges: urls.length - 1, urls: urls.slice(0, 6), rscAt: s.at }));
  // Qidiruv + filtr → 1–2 navigatsiya kutiladi; cheksiz tsikl — o'nlab.
  expect(rsc, `${c.path}: 60 s ichida RSC so'rovlari`).toBeLessThanOrEqual(4);
  expect(urls.length - 1, `${c.path}: URL o'zgarishlari`).toBeLessThanOrEqual(3);
  if (c.search) expect(new URL(page.url()).searchParams.get("q")).toBe(c.search);
}

test("FilterBar: superadmin sahifalari — cheksiz qayta yuklash yo'q", async ({ page, context }) => {
  test.setTimeout(20 * 60_000);
  await loginAs(context, { role: "superadmin" });
  for (const c of [
    { path: "/dashboard/overview", role: "superadmin", select: true },
    { path: "/monitoring/students", role: "superadmin", search: "a", select: true },
    { path: "/applications", role: "superadmin", search: "a" },
    { path: "/visits?view=tutors", role: "superadmin", search: "a" },
  ] satisfies Case[]) {
    if (process.env.FILTERBAR_ONLY && !c.path.startsWith(process.env.FILTERBAR_ONLY)) continue;
    await check(page, c);
  }
});

test("FilterBar: ?page=2 filtr effekti bilan 1-sahifaga qaytmaydi", async ({ page, context }) => {
  test.setTimeout(5 * 60_000);
  await loginAs(context, { role: "superadmin" });
  await page.goto("/monitoring/students");
  await page.locator('[role="search"]').first().waitFor();
  await hydrated(page);
  await page.locator('[role="search"] input[type="search"]').first().fill("a");
  await expect.poll(() => new URL(page.url()).searchParams.get("q"), { timeout: 30_000 }).toBe("a");
  // Sahifalash havolasi (client navigatsiya) — `page=2`.
  const next = page.locator('a[href*="page=2"]').first();
  if (!(await next.count())) test.skip(true, "Sahifalash yo'q (natija kam)");
  await next.click();
  await expect.poll(() => new URL(page.url()).searchParams.get("page"), { timeout: 60_000 }).toBe("2");
  await page.waitForTimeout(5_000);
  expect(new URL(page.url()).searchParams.get("page"), "page=2 saqlanadi").toBe("2");
});

test("FilterBar: tyutor /me/students", async ({ page, context, data }) => {
  test.setTimeout(5 * 60_000);
  await loginAs(context, { role: "tutor", tutor: data.tutorA.id });
  await check(page, { path: "/me/students", role: "tutor", search: "a", select: true });
});
