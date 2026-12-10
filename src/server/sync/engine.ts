/**
 * B1 — sahifalab yuklash va upsert umumiy mexanizmi (§10.2 algoritmi).
 *  - sahifalar KETMA-KET (parallel emas); har so'rov `hemisFetch` limitatoridan o'tadi;
 *  - sahifa = alohida tranzaksiya; xato bo'lsa sahifa element-ma-element (SAVEPOINT) qayta yoziladi, yomon element → `sync_errors`;
 *  - `INSERT … ON CONFLICT (hemis_id) DO UPDATE` — idempotent;
 *  - to'liq (full) run'da ko'rilmaganlar `hemis_active=false` (demo yozuvlari — manfiy hemis_id — tegilmaydi).
 */
import "server-only";
import { and, eq, getTableColumns, gt, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import type { z } from "zod";
import type { DB } from "../../db/client";
import { departments } from "../../db/schema/org";
import { issueExcerpt } from "./schemas";
import { heartbeat, recordError, type RunHandle } from "./run";
import type { DataEndpoint, HemisDataSource, QueryParams } from "./source";
import type { SyncCounters } from "./types";
import { errorCode } from "./util";

export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export type Exec = DB | Tx;

export type SyncCtx = {
  db: DB;
  source: HemisDataSource;
  run: RunHandle;
  counters: SyncCounters;
  signal?: AbortSignal;
};

export class SyncAbortedError extends Error {
  readonly code = "ABORTED";
  readonly retryable = true;
  constructor() {
    super("Sinxron to'xtatildi (worker stop)");
    this.name = "SyncAbortedError";
  }
}

/**
 * Barcha sahifalarni ketma-ket o'qiydi. `onPage` har sahifa uchun (tranzaksiyani o'zi boshqaradi).
 * Sahifalar soni birinchi javobdan olinadi (1..pageCount). `onPage` `false` qaytarsa — keyingi sahifalar so'ralmaydi.
 */
export async function forEachPage(
  ctx: SyncCtx,
  endpoint: DataEndpoint,
  params: QueryParams,
  onPage: (items: unknown[], page: number) => Promise<void | boolean>,
): Promise<void> {
  let page = 1;
  let pageCount = 1;
  let more: void | boolean = true;
  do {
    if (ctx.signal?.aborted) throw new SyncAbortedError();
    const p = await ctx.source.listPage(endpoint, params, page);
    pageCount = p.pageCount;
    ctx.counters.itemsSeen += p.items.length;
    more = await onPage(p.items, page);
    ctx.counters.pagesDone++;
    await heartbeat(ctx.db, ctx.run.id, ctx.counters);
    page++;
  } while (more !== false && page <= pageCount);
}

/** zod bilan tekshirish: yaroqlilari qaytadi, yaroqsizlari `sync_errors` ga (qiymatsiz). */
export async function parseItems<S extends z.ZodType>(ctx: SyncCtx, schema: S, items: unknown[], page: number): Promise<{ raw: unknown; item: z.infer<S> }[]> {
  const out: { raw: unknown; item: z.infer<S> }[] = [];
  for (const raw of items) {
    const r = schema.safeParse(raw);
    if (r.success) {
      out.push({ raw, item: r.data });
      continue;
    }
    ctx.counters.errorsCount++;
    const ex = issueExcerpt(raw, r.error);
    await recordError(ctx.db, ctx.run.id, { page, hemisId: typeof ex.id === "number" ? ex.id : Number(ex.id) || null, code: "VALIDATION", excerpt: ex });
  }
  return out;
}

/**
 * Sahifani yozish: avval butun sahifa bitta tranzaksiyada; xato bo'lsa — har element alohida (SAVEPOINT),
 * yiqilganlari `sync_errors` ga. Qaytaradi: yozilgan elementlar soni.
 */
export async function writePage<R extends object>(
  ctx: SyncCtx,
  page: number,
  rows: R[],
  write: (tx: Exec, rows: R[]) => Promise<void>,
): Promise<number> {
  if (rows.length === 0) return 0;
  try {
    await ctx.db.transaction(async (tx) => write(tx, rows));
    ctx.counters.itemsUpserted += rows.length;
    return rows.length;
  } catch {
    // Diqqat: tranzaksiya ichida tashqi `ctx.db` chaqirilmaydi (PGlite — bitta ulanish → deadlock); xatolar keyin yoziladi.
    let ok = 0;
    const failed: { hemisId: number | null; code: string }[] = [];
    await ctx.db.transaction(async (tx) => {
      for (const r of rows) {
        try {
          await tx.transaction(async (sp) => write(sp, [r]));
          ok++;
        } catch (e) {
          const h = (r as { hemisId?: unknown; studentHemisId?: unknown; groupHemisId?: unknown });
          const id = h.hemisId ?? h.studentHemisId ?? h.groupHemisId;
          failed.push({ hemisId: typeof id === "number" ? id : null, code: dbErrorCode(e) });
        }
      }
    });
    for (const f of failed) {
      ctx.counters.errorsCount++;
      await recordError(ctx.db, ctx.run.id, { page, hemisId: f.hemisId, code: f.code });
    }
    ctx.counters.itemsUpserted += ok;
    return ok;
  }
}

/** Postgres xato kodi (23505 …) — xabar matni (qiymatlar bo'lishi mumkin) yozilmaydi. */
function dbErrorCode(e: unknown): string {
  const c = (e as { cause?: { code?: unknown }; code?: unknown } | null) ?? null;
  const code = c?.cause?.code ?? c?.code;
  return typeof code === "string" ? `DB_${code}` : errorCode(e);
}

/** `ON CONFLICT DO UPDATE SET col = excluded.col` (berilgan TS kalitlari uchun). */
export function excludedSet<T extends PgTable>(table: T, keys: readonly string[]): Record<string, SQL> {
  const cols = getTableColumns(table) as Record<string, { name: string }>;
  const set: Record<string, SQL> = {};
  for (const k of keys) {
    const col = cols[k];
    if (!col) throw new Error(`excludedSet: ${k}`);
    set[k] = sql.raw(`excluded."${col.name}"`);
  }
  return set;
}

type HemisCacheTable = PgTable & { hemisId: AnyPgColumn; hemisActive: AnyPgColumn; syncedAt: AnyPgColumn };

/**
 * To'liq run yakunida: shu run'da ko'rilmagan (synced_at < run boshi) faol HEMIS yozuvlari → `hemis_active=false`.
 * Xavfsizlik (`guarded`, run `partial`, hech narsa o'chirilmaydi): run'da element xatolari bo'lsa (§10.2 "partial bo'lsa — yo'q")
 * yoki ko'rilmaganlar faollarning yarmidan ko'p bo'lsa (HEMIS bo'sh/qisman javob bergan).
 */
export async function deactivateUnseen(ctx: SyncCtx, table: HemisCacheTable): Promise<{ deactivated: number; guarded: boolean }> {
  if (ctx.counters.errorsCount > 0) return { deactivated: 0, guarded: true };
  const real = and(eq(table.hemisActive, true), gt(table.hemisId, 0));
  const notSeen = and(real, or(isNull(table.syncedAt), lt(table.syncedAt, ctx.run.startedAt)));
  const [{ stale }] = await ctx.db.select({ stale: sql<number>`count(*)::int` }).from(table as PgTable).where(notSeen);
  if (stale === 0) return { deactivated: 0, guarded: false };
  const [{ active }] = await ctx.db.select({ active: sql<number>`count(*)::int` }).from(table as PgTable).where(real);
  if (stale * 2 > active) return { deactivated: 0, guarded: true };
  const n = await ctx.db.execute(
    sql`update ${table} set ${sql.identifier("hemis_active")} = false, ${sql.identifier("updated_at")} = now() where ${notSeen}`,
  );
  const count = affected(n) ?? stale;
  ctx.counters.itemsDeactivated += count;
  return { deactivated: count, guarded: false };
}

function affected(res: unknown): number | null {
  const r = res as { rowCount?: unknown; affectedRows?: unknown } | null;
  const v = r?.rowCount ?? r?.affectedRows;
  return typeof v === "number" ? v : null;
}

/** Bo'linmalar indeksi: hemis_id → {uuid, kind, parent uuid}; fakultetni topish (yuqoriga yurish). */
export type DeptIndex = { idOf(hemisId: number | null): string | null; facultyOf(hemisId: number | null): string | null };

export async function loadDeptIndex(db: Exec): Promise<DeptIndex> {
  const rows = await db.select({ id: departments.id, hemisId: departments.hemisId, kind: departments.kind, parentId: departments.parentId }).from(departments);
  const byHemis = new Map(rows.map((r) => [r.hemisId, r]));
  const byId = new Map(rows.map((r) => [r.id, r]));
  return {
    idOf: (h) => (h === null ? null : (byHemis.get(h)?.id ?? null)),
    facultyOf(h) {
      if (h === null) return null;
      let cur = byHemis.get(h);
      for (let i = 0; cur && i < 10; i++) {
        if (cur.kind === "faculty") return cur.id;
        cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      }
      return null;
    },
  };
}
