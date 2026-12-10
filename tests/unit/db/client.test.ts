/**
 * B1 — I-38: `db` lazy (importda ulanish ochilmaydi) + production'da DATABASE_URL majburiy (fail fast).
 * I-45: `dbDriver()` — worker start ogohlantirishi uchun (B3). Sirlar yo'q; PGlite — xotirada (`memory://`).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const g = globalThis as unknown as { __db?: unknown };

async function freshClient() {
  vi.resetModules();
  return import("@/db/client");
}

beforeEach(() => {
  delete g.__db;
});
afterEach(async () => {
  const real = g.__db as { $client?: { close?: () => Promise<void> } } | undefined;
  await real?.$client?.close?.();
  delete g.__db;
  vi.unstubAllEnvs();
});

describe("db client (I-38)", () => {
  it("import ulanish ochmaydi (production + DATABASE_URL yo'q ham import xatosiz)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_URL", "");
    const m = await freshClient();
    expect(m.db).toBeDefined();
    expect(g.__db).toBeUndefined();
  });

  it("production + DATABASE_URL yo'q → birinchi murojaatda DbConfigError (jim PGlite emas)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_URL", "   ");
    const m = await freshClient();
    expect(() => m.db.select).toThrow(m.DbConfigError);
    expect(() => m.getDb()).toThrow(/DATABASE_URL/);
    expect(g.__db).toBeUndefined();
  });

  it("dbDriver: URL bor → pg; dev'da yo'q → pglite; prod'da yo'q → xato", async () => {
    const { dbDriver, DbConfigError } = await freshClient();
    expect(dbDriver({ NODE_ENV: "production", DATABASE_URL: "postgres://fake@localhost/fake" } as NodeJS.ProcessEnv)).toBe("pg");
    expect(dbDriver({ NODE_ENV: "development" } as NodeJS.ProcessEnv)).toBe("pglite");
    expect(dbDriver({ NODE_ENV: "test" } as NodeJS.ProcessEnv)).toBe("pglite");
    expect(() => dbDriver({ NODE_ENV: "production" } as NodeJS.ProcessEnv)).toThrow(DbConfigError);
  });

  it("dev: birinchi murojaatda PGlite yaratiladi, bitta instans, proksi so'rov bajaradi", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("PGLITE_DIR", "memory://");
    const m = await freshClient();
    expect(g.__db).toBeUndefined();
    const { sql } = await import("drizzle-orm");
    const r = (await m.db.execute(sql`select 1 as one`)) as unknown as { rows: { one: number }[] };
    expect(r.rows[0].one).toBe(1);
    expect(g.__db).toBeDefined();
    expect(m.getDb()).toBe(g.__db);
    const tx = await m.db.transaction(async (t) => (await t.execute(sql`select 2 as two`)) as unknown as { rows: { two: number }[] });
    expect(tx.rows[0].two).toBe(2);
    expect(Object.getPrototypeOf(m.db)).toBe(Object.getPrototypeOf(m.getDb()));
  });
});
