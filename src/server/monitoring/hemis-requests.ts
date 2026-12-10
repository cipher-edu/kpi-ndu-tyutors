/**
 * B3 · "HEMIS so'rovlari/daq + oxirgi 429" (BRIEF qoida 8, ARCHITECTURE §9.2 `GET /settings/hemis-requests?minutes=60`, I-39).
 *
 * Faqat LOKAL o'qish: `hemis_request_log` agregati + `hemis_rate_state` (circuit holati). HEMIS chaqirilmaydi (BRIEF 2).
 * `server/hemis` import qilinmaydi (§3.1 import qoidasi) — limit qiymatlari env'dan B2 `limiterDefaults()` bilan bir xil
 * qoidada o'qiladi (B2 `settings/index` dan eksport qilsa — shunga o'tamiz, B3.md).
 * Javobda token/sarlavha/PII yo'q: jurnalning o'zida endpoint tozalangan (B2 `sanitizeEndpoint`), bu yerda query ham kesiladi.
 */
import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db as defaultDb } from "../../db/client";
import { parseInput } from "../http/validation";
import { requirePermission } from "../rbac";
import type { Actor } from "../http/service";

/** F3 `HemisRequestsDto` (src/components/settings/types.ts) bilan bir xil shakl (+ `pauseReason`). */
export type HemisRequestsDto = {
  windowMinutes: number;
  perMinute: { at: string; total: number; rate429: number; errors5xx: number }[];
  currentRps: number;
  peakRps: number;
  limitRps: number;
  maxConcurrency: number;
  last429At: string | null;
  circuit: "closed" | "open";
  pausedUntil: string | null;
  pauseReason: string | null;
  top: { path: string; count: number; avgMs: number; rate429: number }[];
};

export const HemisRequestsQuery = z.object({
  minutes: z.coerce.number().int().min(5).max(1440).default(60),
});
export type HemisRequestsQuery = z.infer<typeof HemisRequestsQuery>;

/** Limitator holat kaliti (B2 `limiter.ts`: IP bo'yicha yagona `hemis`). */
const RATE_KEY = "hemis";
const TOP_N = 10;

const envNum = (name: string, def: number, min: number, max: number) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n >= min ? Math.min(max, n) : def;
};
/** B2 `limiterDefaults()` bilan aynan bir xil qoida (HEMIS_MAX_RPS 2, ≤ 8; HEMIS_MAX_CONCURRENCY 1, ≤ 4). */
export function hemisLimits() {
  return { limitRps: envNum("HEMIS_MAX_RPS", 2, 0.1, 8), maxConcurrency: envNum("HEMIS_MAX_CONCURRENCY", 1, 1, 4) };
}

type Exec = { execute(q: ReturnType<typeof sql>): PromiseLike<unknown> };

function rows(res: unknown): Record<string, unknown>[] {
  if (Array.isArray(res)) return res as Record<string, unknown>[];
  const r = (res as { rows?: unknown } | null)?.rows;
  return Array.isArray(r) ? (r as Record<string, unknown>[]) : [];
}
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const iso = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Agregat. `minutes` oynasi daqiqa chegarasiga tekislanadi: oxirgi (joriy) daqiqa ham kiradi, bo'sh daqiqalar 0 bilan.
 * Ruxsat: `integrations.read` (superadmin/admin).
 */
export async function getHemisRequests(
  actor: Actor,
  input: Partial<HemisRequestsQuery> | URLSearchParams = {},
  opts: { now?: Date; db?: Exec } = {},
): Promise<HemisRequestsDto> {
  requirePermission(actor, "integrations.read");
  const raw = input instanceof URLSearchParams ? Object.fromEntries(input) : input;
  const { minutes } = parseInput(HemisRequestsQuery, raw);
  const db: Exec = opts.db ?? (defaultDb as unknown as Exec);
  const now = opts.now ?? new Date();
  const nowMin = Math.floor(now.getTime() / 60_000);
  const firstMin = nowMin - minutes + 1;
  const from = new Date(firstMin * 60_000).toISOString();
  const lastMinuteFrom = new Date(now.getTime() - 60_000).toISOString();
  const nowIso = now.toISOString();

  const [perMin, peak, cur, top, state, last429Log] = await Promise.all([
    db.execute(sql`
      select floor(extract(epoch from at) / 60)::bigint as m,
             count(*)::int as total,
             (count(*) filter (where rate_limited))::int as r429,
             (count(*) filter (where status is null or status >= 500))::int as e5
        from hemis_request_log
       where at >= ${from}::timestamptz and at <= ${nowIso}::timestamptz
       group by 1`),
    db.execute(sql`
      select coalesce(max(c), 0)::int as peak from (
        select count(*) as c from hemis_request_log
         where at >= ${from}::timestamptz and at <= ${nowIso}::timestamptz
         group by floor(extract(epoch from at))) s`),
    db.execute(sql`
      select count(*)::int as c from hemis_request_log
       where at > ${lastMinuteFrom}::timestamptz and at <= ${nowIso}::timestamptz`),
    db.execute(sql`
      select split_part(endpoint, '?', 1) as path,
             count(*)::int as c,
             coalesce(round(avg(duration_ms)), 0)::int as avg_ms,
             (count(*) filter (where rate_limited))::int as r429
        from hemis_request_log
       where at >= ${from}::timestamptz and at <= ${nowIso}::timestamptz
       group by 1
       order by 2 desc, 1 asc
       limit ${TOP_N}`),
    db.execute(sql`select paused_until, pause_reason, last_429_at from hemis_rate_state where bucket = ${RATE_KEY} limit 1`),
    db.execute(sql`select max(at) as at from hemis_request_log where rate_limited`),
  ]);

  const byMin = new Map<number, Record<string, unknown>>();
  for (const r of rows(perMin)) byMin.set(num(r.m), r);
  const perMinute: HemisRequestsDto["perMinute"] = [];
  for (let m = firstMin; m <= nowMin; m++) {
    const r = byMin.get(m);
    perMinute.push({ at: new Date(m * 60_000).toISOString(), total: num(r?.total), rate429: num(r?.r429), errors5xx: num(r?.e5) });
  }

  const st = rows(state)[0];
  const pausedUntil = iso(st?.paused_until);
  const open = pausedUntil !== null && new Date(pausedUntil).getTime() > now.getTime();
  const fromState = iso(st?.last_429_at);
  const fromLog = iso(rows(last429Log)[0]?.at);
  const last429At = [fromState, fromLog].filter((x): x is string => !!x).sort().at(-1) ?? null;

  return {
    windowMinutes: minutes,
    perMinute,
    currentRps: round2(num(rows(cur)[0]?.c) / 60),
    peakRps: num(rows(peak)[0]?.peak),
    ...hemisLimits(),
    last429At,
    circuit: open ? "open" : "closed",
    pausedUntil: open ? pausedUntil : null,
    pauseReason: open ? ((st?.pause_reason as string | null) ?? null) : null,
    top: rows(top).map((r) => ({ path: String(r.path), count: num(r.c), avgMs: num(r.avg_ms), rate429: num(r.r429) })),
  };
}
