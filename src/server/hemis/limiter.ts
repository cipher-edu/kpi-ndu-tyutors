/**
 * HEMIS chiquvchi limitator — YAGONA va JARAYONLARARO (BRIEF "HEMIS rate-limit — DIREKTOR QOIDALARI" 1, 4).
 *
 * Holat Postgres'da (`hemis_rate_state`, `hemis_rate_leases`): web va worker jarayonlari bitta hisoblagichni bo'lishadi.
 * HEMIS limiti IP bo'yicha — shuning uchun holat bitta kalitda (`hemis`): Backend, OAuth va Tutor API chaqiruvlari
 * BIR XIL 2 rps / 1 parallel va BIR XIL circuit breaker'ni bo'lishadi. `bucket` faqat jurnal yorlig'i.
 *  - Tezlik: ruxsat faqat `now ≥ next_slot_at` bo'lganda beriladi va `next_slot_at = now + 1000/MAX_RPS·1.05` ga suriladi
 *    (SELECT … FOR UPDATE ichida) — istalgan 1 s oynada boshlangan so'rovlar ≤ MAX_RPS.
 *  - Parallellik: amaldagi ijaralar (`hemis_rate_leases`, muddati bilan) soni ≤ MAX_CONCURRENCY. Jarayon o'lsa ijara
 *    `leaseMs` dan keyin o'zi bo'shaydi.
 *  - Circuit breaker: 429 → bucket `paused_until = now + max(Retry-After, 60 s)` — BARCHA jarayonlarda pauza;
 *    1 daqiqada 10 ta 5xx/timeout → 60 s pauza.
 * Standart: HEMIS_MAX_RPS=2, HEMIS_MAX_CONCURRENCY=1 (HEMIS limiti 10 rps/IP ning 20%i).
 */
import "server-only";
import { and, count, eq, gt, lte } from "drizzle-orm";
import { db as defaultDb, type DB } from "../../db/client";
import { hemisRateLeases, hemisRateState } from "../../db/schema/auth";
import { HemisError } from "./errors";

/** Jurnal yorlig'i (holat emas). */
export type HemisBucket = "backend" | "oauth" | "tutor_api";

export type LimiterOptions = {
  /** Holat kaliti (standart `hemis` — IP bo'yicha yagona). Testlar izolyatsiya uchun boshqasini beradi. */
  key?: string;
  maxRps?: number;
  maxConcurrency?: number;
  /** Ijara muddati (so'rov timeout'idan katta). */
  leaseMs?: number;
  /** 429 dan keyingi eng kam pauza (BRIEF: ≥ 60 s). Faqat testlar kamaytiradi. */
  minPauseMs?: number;
  /** 5xx/timeout oynasi va chegarasi (§10.1: 1 daq / 10 ta → 60 s). */
  failWindowMs?: number;
  failThreshold?: number;
  failPauseMs?: number;
  /** Parallellik to'la bo'lganda qayta tekshirish oralig'i. */
  pollMs?: number;
  db?: DB;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

export type Lease = { id: string; startAt: number; release: () => Promise<void> };

const envInt = (name: string, def: number, min: number, max: number) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n >= min ? Math.min(max, n) : def;
};

export function limiterDefaults() {
  return {
    // HEMIS ruxsati 10 rps/IP — 8 dan oshirish taqiqlanadi (boshqa tizimlar uchun zaxira).
    maxRps: envInt("HEMIS_MAX_RPS", 2, 0.1, 8),
    maxConcurrency: envInt("HEMIS_MAX_CONCURRENCY", 1, 1, 4),
  };
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function createHemisLimiter(opts: LimiterOptions = {}) {
  const d = limiterDefaults();
  const maxRps = opts.maxRps ?? d.maxRps;
  const maxConcurrency = opts.maxConcurrency ?? d.maxConcurrency;
  // 5% + 2 ms zaxira: tarmoq/DB tranzaksiya tebranishi 1 s oynada MAX_RPS dan oshirmasin.
  const intervalMs = Math.ceil((1000 / maxRps) * 1.05) + 2;
  // ≥ 2 × HEMIS_TIMEOUT_MAX_MS (http.ts, 30 s) — ijara so'rovdan oldin tugamaydi (I-44).
  const leaseMs = opts.leaseMs ?? 60_000;
  const minPauseMs = opts.minPauseMs ?? 60_000;
  const failWindowMs = opts.failWindowMs ?? 60_000;
  const failThreshold = opts.failThreshold ?? 10;
  const failPauseMs = opts.failPauseMs ?? 60_000;
  const pollMs = opts.pollMs ?? 50;
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? realSleep;
  const db = () => opts.db ?? defaultDb;
  const KEY = opts.key ?? "hemis";

  async function ensureRow() {
    await db().insert(hemisRateState).values({ bucket: KEY }).onConflictDoNothing();
  }

  type Attempt = { ok: true; leaseId: string; startAt: number } | { ok: false; waitMs: number; paused: boolean };

  async function tryReserve(): Promise<Attempt> {
    const bucket = KEY;
    return db().transaction(async (tx) => {
      const [st] = await tx.select().from(hemisRateState).where(eq(hemisRateState.bucket, bucket)).for("update");
      const t = now();
      if (st?.pausedUntil && st.pausedUntil.getTime() > t) {
        return { ok: false as const, waitMs: st.pausedUntil.getTime() - t, paused: true };
      }
      await tx.delete(hemisRateLeases).where(and(eq(hemisRateLeases.bucket, bucket), lte(hemisRateLeases.expiresAt, new Date(t))));
      const [c] = await tx
        .select({ n: count() })
        .from(hemisRateLeases)
        .where(and(eq(hemisRateLeases.bucket, bucket), gt(hemisRateLeases.expiresAt, new Date(t))));
      if (Number(c?.n ?? 0) >= maxConcurrency) return { ok: false as const, waitMs: pollMs, paused: false };
      const slot = st?.nextSlotAt?.getTime() ?? t;
      // Slot hali kelmagan — kutib QAYTA so'raymiz (ruxsat faqat haqiqiy boshlanish paytida beriladi:
      // timer kechikishi keyingi so'rovlarni bir-biriga yaqinlashtirmaydi).
      if (slot > t) return { ok: false as const, waitMs: slot - t, paused: false };
      await tx
        .update(hemisRateState)
        .set({ nextSlotAt: new Date(t + intervalMs), updatedAt: new Date(t) })
        .where(eq(hemisRateState.bucket, bucket));
      const [lease] = await tx
        .insert(hemisRateLeases)
        .values({ bucket, acquiredAt: new Date(t), expiresAt: new Date(t + leaseMs) })
        .returning({ id: hemisRateLeases.id });
      return { ok: true as const, leaseId: lease.id, startAt: t };
    });
  }

  /**
   * Navbatga turadi va ruxsat berilgan paytda qaytadi. `maxWaitMs` dan ko'p kutish kerak bo'lsa (masalan interaktiv login
   * paytida circuit ochiq) — HemisError(CIRCUIT_OPEN) — so'rov HEMIS'ga YUBORILMAYDI.
   */
  async function acquire(o: { maxWaitMs?: number } = {}): Promise<Lease> {
    const maxWaitMs = o.maxWaitMs ?? Infinity;
    const started = now();
    await ensureRow();
    for (;;) {
      const a = await tryReserve();
      if (a.ok) {
        const id = a.leaseId;
        return { id, startAt: a.startAt, release: () => releaseLease(id) };
      }
      if (now() - started + a.waitMs > maxWaitMs) {
        throw new HemisError("CIRCUIT_OPEN", { retryable: true, retryAfterMs: a.waitMs });
      }
      await sleep(a.waitMs);
    }
  }

  async function releaseLease(id: string) {
    await db().delete(hemisRateLeases).where(eq(hemisRateLeases.id, id));
  }

  /** Limitator ichida bajarish (ijara har doim bo'shatiladi). */
  async function run<T>(fn: () => Promise<T>, o: { maxWaitMs?: number } = {}): Promise<T> {
    const lease = await acquire(o);
    try {
      return await fn();
    } finally {
      await lease.release();
    }
  }

  /** 429: BARCHA jarayonlarda pauza `max(Retry-After, minPause)`. Pauza faqat uzayadi (qisqarmaydi). */
  async function reportRateLimited(retryAfterMs?: number | null): Promise<number> {
    const bucket = KEY;
    await ensureRow();
    const t = now();
    const pause = Math.max(minPauseMs, retryAfterMs ?? 0);
    const until = t + pause;
    await db().transaction(async (tx) => {
      const [st] = await tx.select().from(hemisRateState).where(eq(hemisRateState.bucket, bucket)).for("update");
      const cur = st?.pausedUntil?.getTime() ?? 0;
      await tx
        .update(hemisRateState)
        .set({
          pausedUntil: new Date(Math.max(cur, until)),
          pauseReason: "429",
          last429At: new Date(t),
          updatedAt: new Date(t),
        })
        .where(eq(hemisRateState.bucket, bucket));
    });
    return pause;
  }

  /** 5xx/timeout/tarmoq: oynada `failThreshold` ga yetsa — `failPauseMs` pauza. */
  async function reportFailure(): Promise<boolean> {
    const bucket = KEY;
    await ensureRow();
    const t = now();
    return db().transaction(async (tx) => {
      const [st] = await tx.select().from(hemisRateState).where(eq(hemisRateState.bucket, bucket)).for("update");
      const inWindow = st?.failWindowStart && t - st.failWindowStart.getTime() < failWindowMs;
      const n = inWindow ? (st!.failCount ?? 0) + 1 : 1;
      const trip = n >= failThreshold;
      await tx
        .update(hemisRateState)
        .set({
          failWindowStart: inWindow ? st!.failWindowStart : new Date(t),
          failCount: trip ? 0 : n,
          ...(trip ? { pausedUntil: new Date(t + failPauseMs), pauseReason: "5xx" } : {}),
          updatedAt: new Date(t),
        })
        .where(eq(hemisRateState.bucket, bucket));
      return trip;
    });
  }

  async function status() {
    const bucket = KEY;
    const [st] = await db().select().from(hemisRateState).where(eq(hemisRateState.bucket, bucket));
    const t = now();
    return {
      key: bucket,
      paused: !!st?.pausedUntil && st.pausedUntil.getTime() > t,
      pausedUntil: st?.pausedUntil ?? null,
      pauseReason: st?.pauseReason ?? null,
      last429At: st?.last429At ?? null,
      maxRps,
      maxConcurrency,
    };
  }

  /** Faqat superadmin qo'lda (Sozlamalar → Integratsiyalar) yoki testlar. */
  async function resetPause() {
    const bucket = KEY;
    await db().update(hemisRateState).set({ pausedUntil: null, pauseReason: null, failCount: 0 }).where(eq(hemisRateState.bucket, bucket));
  }

  return { acquire, run, reportRateLimited, reportFailure, status, resetPause, maxRps, maxConcurrency, intervalMs };
}

export type HemisLimiter = ReturnType<typeof createHemisLimiter>;

const g = globalThis as unknown as { __hemisLimiter?: HemisLimiter };
/** Jarayon bo'yicha yagona nusxa (holat baribir DB'da). */
export function hemisLimiter(): HemisLimiter {
  return (g.__hemisLimiter ??= createHemisLimiter());
}
