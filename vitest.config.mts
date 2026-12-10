import { defineConfig, configDefaults } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    // e2e = Playwright (npm run test:e2e); *.int.ts = A2 public API (o'z configi bilan)
    // D-64d: testlar `.data/pglite` (dev server) va tashqi DATABASE_URL ni ochmaydi — xotiradagi PGlite
    setupFiles: ["./tests/setup/isolate-db.ts"],
    testTimeout: 20000,
    hookTimeout: 30000,
    exclude: [...configDefaults.exclude, "tests/e2e/**", ".next/**", ".next-qa/**", ".data/**"],
  },
});
