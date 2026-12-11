/**
 * E2E (W4, QA): ishlayotgan dev serverga qarshi (webServer YO'Q — server alohida `npm run dev` bilan ishlaydi).
 * Ishga tushirish: `E2E_DEV_TOKEN_FILE=<fayl> npx playwright test -c tests/e2e/playwright.config.ts`
 * (yoki `E2E_DEV_TOKEN=<token>`). Token — `DEV_SYNC_TOKEN` qiymati; dev-login (`/api/dev/login-as`) uchun.
 * Testlar FAQAT o'qiydi (ma'lumot yozuvchi amal yo'q; CSV eksport — faqat yuklab olish).
 */
import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3200";

export default defineConfig({
  testDir: ".",
  testMatch: /.*\.spec\.ts$/,
  // Dev server sahifalarni birinchi marta kompilyatsiya qiladi — sekin; parallel yuklama servereni bo'g'adi.
  workers: 1,
  fullyParallel: false,
  timeout: 420_000,
  expect: { timeout: 30_000 },
  retries: 0,
  reporter: [["list"]],
  outputDir: "../../test-results/e2e",
  use: {
    ...devices["Desktop Chrome"],
    baseURL,
    navigationTimeout: 240_000,
    actionTimeout: 20_000,
    trace: "retain-on-failure",
    locale: "uz-UZ",
    timezoneId: "Asia/Tashkent",
  },
  projects: [
    { name: "chromium", testIgnore: /visits-(form|d126)\.spec\.ts$/ },
    // D-119: tashrif formasi jonli kamerasi — FAQAT shu spec uchun Chromium soxta kamera (oqim) va avtomatik ruxsat oynasi.
    {
      name: "visits-camera",
      testMatch: /visits-(form|d126)\.spec\.ts$/,
      use: { launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } },
    },
  ],
});
