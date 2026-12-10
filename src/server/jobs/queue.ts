/**
 * B3 · PostgreSQL navbati (§11): enqueue (dedupe), claim (`FOR UPDATE SKIP LOCKED`), complete/fail (backoff, max_attempts=5),
 * eskirgan qulflarni tiklash. Jadval `jobs` (§6 #63) — B1 sxemasi; bu modul faqat SQL ustun nomlariga tayanadi.
 *
 * Dedupe semantikasi: B1 partial unique indeksi `jobs_dedupe_active_uq (dedupe_key) WHERE dedupe_key IS NOT NULL AND
 * status IN ('queued','running')` — bir kalitga bitta FAOL ish; tugagan ish (done/failed) kalitini tarix uchun saqlaydi va
 * keyingi run'ni bloklamaydi. `ON CONFLICT` shu predikat bilan (oddiy UNIQUE bo'lsa ham mos keladi).
 */
import { sql } from "drizzle-orm";
import { redactSecrets } from "../http/redact";
import type { EnqueueInput, EnqueueResult, JobRow, JobStatus, SqlExecutor } from "./types";

export const DEFAULT_MAX_ATTEMPTS = 5;
const MAX_ERROR_LEN = 1000;
const MAX_RESULT_BYTES = 64 * 1024;

/** Drayverga bog'liq bo'lmagan qatorlar: pg `{rows}`, PGlite `{rows}`, ba'zi drayverlar — massiv. */
export function rowsOf(res: unknown): Record<string, unknown>[] {
  if (Array.isArray(res)) return res as Record<string, unknown>[];
  if (res && typeof res === "object" && Array.isArray((res as { rows?: unknown }).rows)) {
    return (res as { rows: Record<string, unknown>[] }).rows;
  }
  return [];
}

function toDate(v: unknown): Date | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
}

function parseJson(v: unknown): unknown {
  if (typeof v !== "string") return v ?? null;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}

export function mapJobRow(r: Record<string, unknown>): JobRow {
  return {
    id: String(r.id),
    kind: String(r.kind),
    payload: parseJson(r.payload),
    dedupeKey: (r.dedupe_key as string | null) ?? null,
    runAt: toDate(r.run_at) ?? new Date(0),
    status: r.status as JobStatus,
    attempts: Number(r.attempts ?? 0),
    maxAttempts: Number(r.max_attempts ?? DEFAULT_MAX_ATTEMPTS),
    lockedBy: (r.locked_by as string | null) ?? null,
    lockedAt: toDate(r.locked_at),
    lastError: (r.last_error as string | null) ?? null,
    startedAt: toDate(r.started_at),
    finishedAt: toDate(r.finished_at),
    result: parseJson(r.result),
  };
}

function jsonParam(v: unknown): string {
  return JSON.stringify(v === undefined ? null : v);
}

/**
 * Ishni navbatga qo'yadi. `dedupeKey` bilan faol ish bo'lsa — yangisi qo'shilmaydi, mavjudining id'si qaytadi (`created:false`).
 */
export async function enqueue(db: SqlExecutor, input: EnqueueInput): Promise<EnqueueResult> {
  const maxAttempts = input.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 20) throw new Error("maxAttempts must be 1..20");
  const runAt = input.runAt ? sql`${input.runAt.toISOString()}::timestamptz` : sql`now()`;
  const dedupe = input.dedupeKey ?? null;

  for (let i = 0; i < 3; i++) {
    const ins = rowsOf(
      await db.execute(sql`
        INSERT INTO jobs (kind, payload, dedupe_key, run_at, status, attempts, max_attempts)
        VALUES (${input.kind}, ${jsonParam(input.payload ?? {})}::jsonb, ${dedupe}, ${runAt}, 'queued', 0, ${maxAttempts})
        ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL AND status IN ('queued', 'running') DO NOTHING
        RETURNING id`),
    );
    if (ins[0]) return { id: String(ins[0].id), created: true };
    if (dedupe === null) break; // bo'lishi mumkin emas, lekin cheksiz sikldan saqlanamiz
    const ex = rowsOf(await db.execute(sql`SELECT id FROM jobs WHERE dedupe_key = ${dedupe} AND status IN ('queued', 'running') LIMIT 1`));
    if (ex[0]) return { id: String(ex[0].id), created: false };
    // oraliqda mavjud ish yakunlanib kalit bo'shadi — qayta urinamiz
  }
  throw new Error("enqueue: could not insert job");
}

/**
 * Bitta tayyor ishni egallaydi (`FOR UPDATE SKIP LOCKED` — bir nechta worker xavfsiz). `kinds` — shu worker biladigan turlar.
 * `attempts` shu yerda oshiriladi.
 */
export async function claimNext(db: SqlExecutor, workerId: string, kinds: readonly string[]): Promise<JobRow | null> {
  if (!kinds.length) return null;
  const kindList = sql.join(
    kinds.map((k) => sql`${k}`),
    sql`, `,
  );
  const rows = rowsOf(
    await db.execute(sql`
      UPDATE jobs SET status = 'running', attempts = attempts + 1, locked_by = ${workerId}, locked_at = now(), started_at = now()
      WHERE id = (
        SELECT id FROM jobs
        WHERE status = 'queued' AND run_at <= now() AND kind IN (${kindList})
        ORDER BY run_at, id
        FOR UPDATE SKIP LOCKED
        LIMIT 1
      )
      RETURNING *`),
  );
  return rows[0] ? mapJobRow(rows[0]) : null;
}

export async function completeJob(db: SqlExecutor, job: Pick<JobRow, "id">, workerId: string, result?: unknown): Promise<void> {
  let res = jsonParam(result ?? null);
  if (res.length > MAX_RESULT_BYTES) res = JSON.stringify({ truncated: true });
  await db.execute(sql`
    UPDATE jobs SET status = 'done', finished_at = now(), result = ${res}::jsonb, last_error = NULL,
                    locked_by = NULL, locked_at = NULL
    WHERE id = ${job.id} AND status = 'running' AND locked_by = ${workerId}`);
}

export type BackoffOptions = { baseMs?: number; maxMs?: number; jitter?: number; random?: () => number };

/** Eksponensial backoff: `base · 2^(attempt−1)`, `max` bilan cheklangan, ±jitter. attempt ≥ 1. */
export function backoffMs(attempt: number, o: BackoffOptions = {}): number {
  const base = o.baseMs ?? 30_000;
  const max = o.maxMs ?? 30 * 60_000;
  const jitter = o.jitter ?? 0.2;
  const rnd = o.random ?? Math.random;
  const raw = Math.min(max, base * 2 ** Math.max(0, attempt - 1));
  const j = raw * jitter * (rnd() * 2 - 1);
  return Math.max(0, Math.round(raw + j));
}

export function sanitizeError(e: unknown): string {
  const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  return redactSecrets(msg).slice(0, MAX_ERROR_LEN);
}

/**
 * Xato: urinishlar qolgan bo'lsa `queued` + backoff, aks holda (yoki `permanent`) — `failed`.
 * Qaytaradi: yangi holat.
 */
export async function failJob(
  db: SqlExecutor,
  job: Pick<JobRow, "id" | "attempts" | "maxAttempts">,
  workerId: string,
  error: unknown,
  opts: { permanent?: boolean; backoff?: BackoffOptions; minDelayMs?: number } = {},
): Promise<JobStatus> {
  const msg = sanitizeError(error);
  if (opts.permanent || job.attempts >= job.maxAttempts) {
    await db.execute(sql`
      UPDATE jobs SET status = 'failed', finished_at = now(), last_error = ${msg},
                      locked_by = NULL, locked_at = NULL
      WHERE id = ${job.id} AND status = 'running' AND locked_by = ${workerId}`);
    return "failed";
  }
  const delay = Math.max(opts.minDelayMs ?? 0, backoffMs(job.attempts, opts.backoff));
  await db.execute(sql`
    UPDATE jobs SET status = 'queued', run_at = now() + (${delay} * interval '1 millisecond'), last_error = ${msg},
                    locked_by = NULL, locked_at = NULL
    WHERE id = ${job.id} AND status = 'running' AND locked_by = ${workerId}`);
  return "queued";
}

/**
 * Worker yiqilganda `running` da qolib ketgan ishlar: `locked_at` `staleMs` dan eski bo'lsa qayta navbatga
 * (urinishlar tugagan bo'lsa — `failed`). Qaytaradi: tiklangan ishlar soni.
 */
export async function recoverStaleJobs(db: SqlExecutor, staleMs: number): Promise<number> {
  const rows = rowsOf(
    await db.execute(sql`
      UPDATE jobs SET
        status = CASE WHEN attempts >= max_attempts THEN 'failed' ELSE 'queued' END,
        finished_at = CASE WHEN attempts >= max_attempts THEN now() ELSE finished_at END,
        last_error = 'stale lock recovered', locked_by = NULL, locked_at = NULL
      WHERE status = 'running' AND locked_at < now() - (${staleMs} * interval '1 millisecond')
      RETURNING id`),
  );
  return rows.length;
}

export async function getJob(db: SqlExecutor, id: string): Promise<JobRow | null> {
  const rows = rowsOf(await db.execute(sql`SELECT * FROM jobs WHERE id = ${id}`));
  return rows[0] ? mapJobRow(rows[0]) : null;
}
