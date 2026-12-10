import "server-only";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

/** pg va PGlite uchun bitta umumiy tip (union emas) — `.returning({...})`, tranzaksiyalar ikkalasida bir xil tiplanadi. */
export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;

/**
 * Production: DATABASE_URL (PostgreSQL). Lokal ishlab chiqish: PGlite (Node ichidagi Postgres, .data/pglite).
 * Ikkalasida ham SQL dialekti bir xil — PostgreSQL.
 *
 * I-38: ulanish LAZY — modul importida emas, `db` ga birinchi murojaatda yaratiladi (`next build` PGlite'ni ochmaydi).
 * `NODE_ENV=production` da `DATABASE_URL` yo'q → `DbConfigError` (fail fast): prod jim PGlite'ga (vaqtinchalik disk) yozmaydi.
 *
 * I-45 (DEV, PGlite): PGlite BITTA jarayonli. `npm run dev` va `npm run worker` bir xil `.data/pglite` ni bir vaqtda
 * OCHMASIN — HEMIS limitatori (Postgres jadvallari) jarayonlararo bo'lmay qoladi va baza buzilishi mumkin.
 * Lokal sinxron: dev server ichida (D-61, `/api/dev/sync`) YOKI dev server to'xtatilgan holda `npm run worker`.
 * Ikkalasi bir vaqtda kerak bo'lsa — haqiqiy Postgres (`DATABASE_URL`). Prod (Postgres) da bu muammo yo'q.
 * Worker start ogohlantirishi uchun (B3): `dbDriver() === "pglite"`.
 */
export type DbDriver = "pg" | "pglite";

export class DbConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DbConfigError";
  }
}

/** Qaysi drayver ishlatiladi (ulanish OCHILMAYDI). Prod'da DATABASE_URL yo'q → DbConfigError. */
export function dbDriver(env: NodeJS.ProcessEnv = process.env): DbDriver {
  if (env.DATABASE_URL?.trim()) return "pg";
  if (env.NODE_ENV === "production") {
    throw new DbConfigError("DATABASE_URL o'rnatilmagan (production'da PGlite ishlatilmaydi)");
  }
  return "pglite";
}

function create(): DB {
  if (dbDriver() === "pg") {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Pool } = require("pg") as typeof import("pg");
    return drizzlePg(new Pool({ connectionString: process.env.DATABASE_URL!.trim(), max: 10 }), { schema }) as unknown as DB;
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { PGlite } = require("@electric-sql/pglite") as typeof import("@electric-sql/pglite");
  const pg = new PGlite(process.env.PGLITE_DIR || ".data/pglite");
  const inst = drizzlePglite(pg, { schema }) as unknown as DB;
  // D-64: init muvaffaqiyatsiz bo'lsa (masalan, boshqa jarayon bazani band qilgan) — xato keshda qolmasin,
  // keyingi so'rov qayta ulanadi (aks holda dev server restartgacha har so'rov 500).
  pg.waitReady.catch((e: unknown) => {
    if (g.__db === inst) g.__db = undefined;
    console.error(JSON.stringify({ level: "error", module: "db", event: "pglite_init_failed", error: e instanceof Error ? e.message : "unknown" }));
  });
  return inst;
}

const g = globalThis as unknown as { __db?: DB };

/** Haqiqiy drizzle instansi (birinchi chaqiruvda yaratiladi; dev HMR'da globalThis orqali bitta). */
export function getDb(): DB {
  return (g.__db ??= create());
}

/**
 * Lazy proksi — mavjud `import { db } from "@/db/client"` chaqiruvlari o'zgarmaydi. Funksiyalar haqiqiy instansga
 * bog'lanadi (`db.select`, `db.transaction`, `db.query.x.findMany` …).
 */
export const db: DB = new Proxy({} as DB, {
  get(_t, prop) {
    const real = getDb() as unknown as Record<PropertyKey, unknown>;
    const v = Reflect.get(real, prop, real);
    // `constructor` bog'lanmaydi — drizzle `is()` / `entityKind` statik maydonlari saqlansin
    return typeof v === "function" && prop !== "constructor" ? (v as (...a: unknown[]) => unknown).bind(real) : v;
  },
  has(_t, prop) {
    return Reflect.has(getDb() as object, prop);
  },
  getPrototypeOf() {
    return Reflect.getPrototypeOf(getDb() as object);
  },
});
