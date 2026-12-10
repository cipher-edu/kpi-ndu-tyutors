/**
 * B1 sync testlari: xotiradagi PGlite + haqiqiy `drizzle/` migratsiyalari.
 *   vi.mock("server-only", () => ({}));
 *   vi.mock("@/db/client", async () => (await import("./_syncdb")).createSyncTestDb());
 */
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migratePgliteClient } from "../../../src/db/migrate";
import * as schema from "../../../src/db/schema";

export async function createSyncTestDb() {
  const client = new PGlite();
  await migratePgliteClient(client);
  const db = drizzle(client, { schema });
  return { db, __client: client };
}

/** Soxta HEMIS javobi (`hemisFetch` ga `fetchImpl` sifatida beriladi — limitator/jurnal baribir ishlaydi). */
export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export function backendPage(items: unknown[], page = 1, pageCount = 1) {
  return { success: true, error: null, data: { items, pagination: { totalCount: items.length, pageSize: 200, pageCount, page } } };
}
