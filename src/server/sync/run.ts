/**
 * B1 — sinxron run hayot sikli va qulf.
 *
 * "Bir vaqtda bitta sinxron" (BRIEF 3): `sync_runs_single_running_uq` (UNIQUE ((true)) WHERE status='running') —
 * jarayonlararo qulf Postgres'da; ikkinchi `INSERT … ON CONFLICT DO NOTHING` hech narsa qaytarmaydi → `SyncBusyError`.
 * Jarayon o'lsa: heartbeat `STALE_RUN_MS` dan eski `running` run `failed (stale)` qilinadi va qulf bo'shaydi.
 */
import "server-only";
import { and, eq, lt, sql } from "drizzle-orm";
import type { DB } from "../../db/client";
import { syncCursors, syncErrors, syncRuns } from "../../db/schema/hemis";
import { STALE_RUN_MS, type SyncCounters, type SyncMode, type SyncResource, type SyncTrigger } from "./types";

/** Boshqa sinxron ishlayapti — job keyinroq qayta urinadi (worker `retryAfterMs` ni hurmat qiladi). */
export class SyncBusyError extends Error {
  readonly code = "SYNC_BUSY";
  readonly retryable = true;
  readonly retryAfterMs: number;
  constructor(retryAfterMs = 60_000) {
    super("Boshqa HEMIS sinxroni ishlamoqda");
    this.name = "SyncBusyError";
    this.retryAfterMs = retryAfterMs;
  }
}

export type RunHandle = { id: string; startedAt: Date };

export async function recoverStaleRuns(db: DB, now = new Date(), staleMs = STALE_RUN_MS): Promise<number> {
  const cutoff = new Date(now.getTime() - staleMs);
  const rows = await db
    .update(syncRuns)
    .set({ status: "failed", error: "stale", finishedAt: now })
    .where(and(eq(syncRuns.status, "running"), lt(sql`coalesce(${syncRuns.heartbeatAt}, ${syncRuns.startedAt}, ${syncRuns.createdAt})`, cutoff)))
    .returning({ id: syncRuns.id });
  return rows.length;
}

export async function startRun(
  db: DB,
  p: { resource: SyncResource | "all"; mode: SyncMode; trigger: SyncTrigger; jobId?: string | null; triggeredBy?: string | null; cursorFrom?: Date | null },
): Promise<RunHandle> {
  await recoverStaleRuns(db);
  const now = new Date();
  const [row] = await db
    .insert(syncRuns)
    .values({
      resource: p.resource,
      mode: p.mode,
      trigger: p.trigger,
      jobId: p.jobId ?? null,
      triggeredBy: p.triggeredBy ?? null,
      status: "running",
      cursorFrom: p.cursorFrom ?? null,
      startedAt: now,
      heartbeatAt: now,
    })
    .onConflictDoNothing()
    .returning({ id: syncRuns.id });
  if (!row) throw new SyncBusyError();
  return { id: row.id, startedAt: now };
}

export async function heartbeat(db: DB, runId: string, c: SyncCounters): Promise<void> {
  await db
    .update(syncRuns)
    .set({ ...c, heartbeatAt: new Date() })
    .where(eq(syncRuns.id, runId));
}

export async function finishRun(
  db: DB,
  runId: string,
  status: "success" | "partial" | "failed" | "cancelled",
  c: SyncCounters,
  extra: { error?: string | null; cursorTo?: Date | null } = {},
): Promise<void> {
  await db
    .update(syncRuns)
    .set({ ...c, status, error: extra.error ?? null, cursorTo: extra.cursorTo ?? null, finishedAt: new Date(), heartbeatAt: new Date() })
    .where(eq(syncRuns.id, runId));
}

export async function recordError(
  db: DB,
  runId: string,
  e: { page?: number | null; hemisId?: number | null; code: string; message?: string | null; excerpt?: Record<string, unknown> | null },
): Promise<void> {
  await db.insert(syncErrors).values({
    runId,
    page: e.page ?? null,
    hemisId: e.hemisId ?? null,
    code: e.code,
    message: e.message ? e.message.slice(0, 500) : null,
    payloadExcerpt: e.excerpt ?? null,
  });
}

export async function getCursor(db: DB, resource: string) {
  const [row] = await db.select().from(syncCursors).where(eq(syncCursors.resource, resource));
  return row ?? null;
}

export async function saveCursor(db: DB, resource: string, patch: { lastSuccessCursor?: Date; lastFullAt?: Date }): Promise<void> {
  await db
    .insert(syncCursors)
    .values({ resource, ...patch })
    .onConflictDoUpdate({ target: syncCursors.resource, set: { ...patch, updatedAt: new Date() } });
}
