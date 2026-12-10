/**
 * B3 servis testlari: xotiradagi PGlite + B1 haqiqiy migratsiyasi (`drizzle/`).
 *   vi.mock("server-only", () => ({}));
 *   vi.mock("@/db/client", async () => (await import("./_db")).createTestDb());
 * Sintetik ma'lumot (PII yo'q, soxta qiymatlar).
 */
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { drizzle } from "drizzle-orm/pglite";
import { migratePgliteClient } from "../../../src/db/migrate";
import * as schema from "../../../src/db/schema";

export async function createTestDb() {
  const client = new PGlite({ extensions: { btree_gist } });
  await migratePgliteClient(client);
  const db = drizzle(client, { schema });
  return { db, __client: client };
}
