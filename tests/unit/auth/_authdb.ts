/**
 * B2 testlari uchun xotiradagi PGlite + B1 migratsiyalari (`drizzle/`, `migratePgliteClient`) — haqiqiy DDL tekshiriladi.
 *   vi.mock("server-only", () => ({}));
 *   vi.mock("@/db/client", async () => (await import("../auth/_authdb")).createAuthTestDb());
 */
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migratePgliteClient } from "../../../src/db/migrate";
import * as schema from "../../../src/db/schema";

export async function createAuthTestDb() {
  const client = new PGlite();
  await migratePgliteClient(client);
  const db = drizzle(client, { schema });
  return { db, __client: client };
}
