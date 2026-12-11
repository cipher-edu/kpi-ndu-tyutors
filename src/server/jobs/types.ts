/**
 * B3 · Fon ishlari tiplari (ARCHITECTURE §11, D-15).
 * Navbat — PostgreSQL `jobs` jadvali (§6 #63, sxema egasi B1: `src/db/schema/jobs.ts`). Redis yo'q.
 */
import type { SQL } from "drizzle-orm";

/** §11 dagi ish turlari. `sync:<resource>` — B1 handlerlari (resurs nomi §10.2). */
export type JobKind =
  | `sync:${string}`
  | "metrics:build"
  | "anomaly:check"
  | "risk:score"
  | "kpi:nightly-recalc"
  | "kpi:recalc-on-event"
  | "sla:tick"
  | "visits:push"
  | "hemis:tutor-token-refresh"
  | "ai:summary"
  | "report:render"
  | "notify:dispatch"
  /** HEMIS 429 → Telegram ogohlantirish (BRIEF 8, I-39). */
  | "notify:hemis-429"
  /** D-121: Telegram navbati (har daqiqa), monitoring (5 daq), xulosalar (kunlik 06:15). */
  | "notify:outbox"
  | "notify:monitor"
  | "notify:digests"
  | "cleanup";

export type JobStatus = "queued" | "running" | "done" | "failed";

export type JobRow = {
  id: string;
  kind: string;
  payload: unknown;
  dedupeKey: string | null;
  runAt: Date;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  lockedBy: string | null;
  lockedAt: Date | null;
  lastError: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  result: unknown;
};

/**
 * Minimal SQL bajaruvchi: `db` (drizzle pg yoki PGlite) va tranzaksiya obyekti mos keladi.
 * Natija shakli drayverga bog'liq — `rowsOf()` ikkalasini ham o'qiydi.
 */
export interface SqlExecutor {
  execute(query: SQL): PromiseLike<unknown>;
}

export type JobContext = {
  job: JobRow;
  db: SqlExecutor;
  workerId: string;
  /** Worker to'xtatilayotganda abort bo'ladi — uzoq ishlar tekshirib, to'xtashi kerak. */
  signal: AbortSignal;
  log: (msg: string, extra?: Record<string, unknown>) => void;
};

/** Handler natijasi `jobs.result` ga yoziladi (JSON; PII/sir YO'Q). */
export type JobHandler<P = unknown> = (payload: P, ctx: JobContext) => Promise<unknown> | unknown;

export type JobDefinition<P = unknown> = {
  kind: JobKind;
  handler: JobHandler<P>;
  /** Payload'ni zod va h.k. bilan tekshirish (xato → ish darhol `failed`, qayta urinilmaydi). */
  parse?: (payload: unknown) => P;
  /** Standart 5 (§11). */
  maxAttempts?: number;
  /** Feature flag (§14) — o'chiq bo'lsa ish bajarilmaydi, `done` + `{skipped:"feature_disabled"}`. */
  flag?: string;
  /** Egasi (board uchun ma'lumot): "B1" | "B2" | "B3". */
  owner?: "B1" | "B2" | "B3";
};

export type EnqueueInput = {
  kind: JobKind;
  payload?: unknown;
  /** Faol (queued/running) ishlar orasida unikal (B1 partial indeks). Masalan `sync:students`. */
  dedupeKey?: string | null;
  runAt?: Date;
  maxAttempts?: number;
};

export type EnqueueResult = { id: string; created: boolean };

/** Qayta urinib bo'lmaydigan xato (payload noto'g'ri, 4xx va h.k.) — darhol `failed`. */
export class PermanentJobError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentJobError";
  }
}
