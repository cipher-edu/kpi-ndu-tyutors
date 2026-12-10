/**
 * B1 — `npm run db:migrate`: `drizzle/` dagi migratsiyalarni qo'llaydi.
 * DATABASE_URL bo'lsa — PostgreSQL (pg), aks holda PGlite (`PGLITE_DIR` yoki `.data/pglite`).
 * `client.ts` dan foydalanmaydi (u `server-only` — tsx ostida import qilinmaydi). Ulanish satri logga yozilmaydi.
 */
import path from "node:path";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import type { PGlite } from "@electric-sql/pglite";

export const MIGRATIONS_FOLDER = path.resolve(process.cwd(), "drizzle");

/** PGlite instansiga migratsiyalarni qo'llash (testlar ham shuni ishlatadi). */
export async function migratePgliteClient(client: PGlite, migrationsFolder = MIGRATIONS_FOLDER): Promise<void> {
  await migratePglite(drizzlePglite(client), { migrationsFolder });
}

/** Env bo'yicha bazani ochib migratsiya qiladi. Qaytaradi: qaysi drayver ishlatilgani. */
export async function runMigrations(migrationsFolder = MIGRATIONS_FOLDER): Promise<"pg" | "pglite"> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: url, max: 1 });
    try {
      await migratePg(drizzlePg(pool), { migrationsFolder });
    } finally {
      await pool.end();
    }
    return "pg";
  }
  // I-38: prod'da jim PGlite'ga migratsiya qilinmaydi
  if (process.env.NODE_ENV === "production") throw new Error("DATABASE_URL o'rnatilmagan (production'da PGlite ishlatilmaydi)");
  const { PGlite } = await import("@electric-sql/pglite");
  const client = new PGlite(process.env.PGLITE_DIR || ".data/pglite");
  try {
    await migratePgliteClient(client, migrationsFolder);
  } finally {
    await client.close();
  }
  return "pglite";
}

if (process.argv[1] && /migrate\.ts$/.test(process.argv[1])) {
  runMigrations()
    .then((kind) => console.log(`[migrate] OK (${kind})`))
    .catch((e: unknown) => {
      console.error("[migrate] xato:", e instanceof Error ? e.message : String(e));
      process.exit(1);
    });
}
