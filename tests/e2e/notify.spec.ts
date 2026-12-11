/**
 * D-121 · Telegram bildirishnomalari va monitoring sahifalari (1440 va 390 px). Telegram'ga so'rov yo'q: bot sozlanmagan
 * holatda "Telegram sozlanmagan" aniq holati ko'rinadi. Faqat o'qish (o'qilgan belgisi — o'z bildirishnomasi).
 */
import { expect, skipWithoutToken, test } from "./fixture";
import { BASE, loginAs, openOk, trackConsole } from "./helpers";

test.describe("D-121 bildirishnomalar va monitoring", () => {
  skipWithoutToken();

  for (const width of [1440, 390]) {
    test(`superadmin: monitoring va profil (${width}px)`, async ({ page, context }) => {
      await page.setViewportSize({ width, height: 900 });
      const errors = trackConsole(page);
      await loginAs(context, { role: "superadmin" });
      await openOk(page, "/settings/monitoring");
      await expect(page.getByRole("heading", { name: "Monitoring va bildirishnomalar", level: 1 })).toBeVisible();
      await expect(page.getByText("Tungi sinxron").first()).toBeVisible();
      await expect(page.getByRole("heading", { name: "Xabar turlari (global)" })).toBeVisible();
      await page.screenshot({ path: `test-results/e2e/d121-monitoring-${width}.png`, fullPage: true });
      await openOk(page, "/settings/profile");
      await expect(page.getByRole("heading", { name: "Profil: Telegram", level: 1 })).toBeVisible();
      await page.screenshot({ path: `test-results/e2e/d121-profile-${width}.png`, fullPage: true });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, "gorizontal skroll yo'q").toBeLessThanOrEqual(1);
      expect(errors).toEqual([]);
    });
  }

  test("tyutor: profil ochiladi, monitoring 404; webhook sirsiz 404", async ({ page, context, data }) => {
    await page.setViewportSize({ width: 390, height: 860 });
    await loginAs(context, { role: "tutor", tutor: data.tutorA.id });
    await openOk(page, "/settings/profile");
    await expect(page.getByText("Kunlik davomat")).toBeVisible();
    const r = await page.goto("/settings/monitoring");
    expect(r?.status()).toBe(404);
    const wh = await context.request.post(`${BASE}/api/telegram/webhook`, { data: { message: { chat: { id: 1, type: "private" }, text: "/start x" } } });
    expect(wh.status()).toBe(404);
    const n = await context.request.get(`${BASE}/api/v1/notifications?size=5`);
    expect(n.status()).toBe(200);
    expect((await n.json()).meta.readTracking).toBe(true);
  });
});
