/**
 * B1 — vitest global setup (D-64d): testlar HECH QACHON dev server ochgan `.data/pglite` ni yoki tashqi Postgres'ni ochmaydi.
 *  - `PGLITE_DIR` → `memory://` (mock qilinmagan `@/db/client` ham xotiradagi PGlite'ga tushadi);
 *  - `DATABASE_URL` → bo'sh (shell/.env dagi haqiqiy baza ishlatilmaydi).
 * Alohida test `vi.stubEnv(...)` bilan o'zgartirishi mumkin (o'z ichida).
 */
import path from "node:path";

const dir = process.env.PGLITE_DIR?.trim() ?? "";
// faqat xotira yoki .data/ dan TASHQARIDAGI vaqtinchalik katalog ruxsat (masalan scratch'dagi migratsiya sinovi)
const insideData = dir !== "" && !dir.startsWith("memory://") && path.resolve(process.cwd(), dir).startsWith(path.resolve(process.cwd(), ".data"));
if (!dir || insideData) process.env.PGLITE_DIR = "memory://";
process.env.DATABASE_URL = "";
