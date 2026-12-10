/**
 * B1 — `npm run db:seed`: migratsiyadan KEYIN ishga tushiriladi. Idempotent (prod'da ham xavfsiz). Faqat ma'lumotnoma
 * (flaglar, sozlamalar, metrikalar). Demo seed OLIB TASHLANDI (D-62d) — `--demo` / `SEED_DEMO=1` rad etiladi.
 * DATABASE_URL → PostgreSQL, aks holda PGlite (`PGLITE_DIR` yoki `.data/pglite`). Ulanish satri logga yozilmaydi.
 */
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import type { DB } from "./client";
import * as schema from "./schema";
import { runSeed } from "./seed/index";

async function main() {
  if (process.argv.includes("--demo") || process.env.SEED_DEMO === "1") {
    throw new Error("demo seed olib tashlangan (D-62d): ma'lumotlar faqat HEMIS sinxronidan");
  }

  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: url, max: 1 });
    try {
      return await runSeed(drizzlePg(pool, { schema }) as unknown as DB);
    } finally {
      await pool.end();
    }
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const client = new PGlite(process.env.PGLITE_DIR || ".data/pglite");
  try {
    return await runSeed(drizzlePglite(client, { schema }) as unknown as DB);
  } finally {
    await client.close();
  }
}

main()
  .then((s) => console.log("[seed] OK", JSON.stringify(s)))
  .catch((e: unknown) => {
    console.error("[seed] xato:", e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
