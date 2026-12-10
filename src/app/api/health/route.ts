/**
 * B3 · `GET /api/health` (ochiq, §9.2; O1 Docker HEALTHCHECK / nginx).
 *   - liveness: DB'siz 200 `{status:"ok"}`;
 *   - `?ready=1`: readiness — `select 1` (3 s timeout), xato → 503 `{status:"unavailable"}`.
 * Javobda versiya, sir yoki ichki xato matni yo'q.
 */
import { json, ok, publicRoute } from "@/server/http";

export const dynamic = "force-dynamic";

async function dbReady(timeoutMs = 3000): Promise<boolean> {
  try {
    const { db } = await import("@/db/client");
    const { sql } = await import("drizzle-orm");
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
    });
    const r = await Promise.race([db.execute(sql`select 1`).then(() => true), timeout]);
    clearTimeout(timer);
    return r;
  } catch {
    return false;
  }
}

export const GET = publicRoute(async ({ url }) => {
  const time = new Date().toISOString();
  if (url.searchParams.get("ready") !== "1") return ok({ status: "ok", time });
  return (await dbReady()) ? ok({ status: "ok", db: "ok", time }) : json({ data: { status: "unavailable", db: "down", time } }, { status: 503 });
});
