/**
 * B3 · Worker sikli (§11). Faqat alohida Node jarayonida (`src/worker.ts`, `npm run worker`) ishlaydi — Next.js ichida emas.
 * `setInterval` ishlatilmaydi: ketma-ket `await sleep()` sikli (bitta vaqtda bitta ish, ustma-ust tushmaydi).
 *
 * Har iteratsiya: maintenance pauzasi → scheduler tik (daqiqada 1) → eskirgan qulflarni tiklash (5 daqiqada 1)
 * → bitta ishni egallash va bajarish. HEMIS xatolari: `retryable:false` → darhol `failed`; 429/circuit → kamida 60 s kutish
 * (BRIEF "HEMIS rate-limit" 4-qoida; asosiy limitator B2 `hemisFetch` da).
 */
import { claimNext, completeJob, failJob, recoverStaleJobs, sanitizeError, type BackoffOptions } from "./queue";
import { getJobDefinition, registeredKinds } from "./registry";
import { createSchedulerState, DEFAULT_SCHEDULE, tickScheduler, type ScheduleEntry, type ScheduleSource, type SchedulerState } from "./scheduler";
import { PermanentJobError, type JobRow, type SqlExecutor } from "./types";

export type WorkerLogger = (level: "info" | "warn" | "error", msg: string, extra?: Record<string, unknown>) => void;

export type WorkerOptions = {
  db: SqlExecutor;
  workerId: string;
  signal: AbortSignal;
  /** Bo'sh navbatda kutish (ms). Standart 2000. */
  pollMs?: number;
  /** `running` qulfi shundan eski bo'lsa tiklanadi. Standart 30 daqiqa. */
  staleMs?: number;
  /** Qo'shimcha jadval manbalari (B1: `app_settings.sync.schedule`). */
  scheduleSources?: ScheduleSource[];
  /** B3 standart jadvali o'rniga (testlar uchun). */
  baseSchedule?: readonly ScheduleEntry[];
  /** Maintenance (§11: "Maintenance'da worker pauza"). B2 `settings` beradi; standart — `MAINTENANCE_MODE=1`. */
  isPaused?: (db: SqlExecutor) => Promise<boolean>;
  /** Feature flag tekshiruvi (B2 `settings`). Ulanmagan bo'lsa — flagli ishlar bajarilmaydi (xavfsiz standart). */
  isFlagEnabled?: (db: SqlExecutor, flag: string) => Promise<boolean>;
  backoff?: BackoffOptions;
  now?: () => Date;
  log?: WorkerLogger;
};

const defaultLog: WorkerLogger = (level, msg, extra) => {
  const line = JSON.stringify({ level, time: new Date().toISOString(), msg, ...(extra ?? {}) });
  if (level === "error") process.stderr.write(`[worker] ${line}\n`);
  else process.stdout.write(`[worker] ${line}\n`);
};

export const envPaused = async (): Promise<boolean> => process.env.MAINTENANCE_MODE === "1";

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(done, ms);
    function done() {
      clearTimeout(t);
      signal?.removeEventListener("abort", done);
      resolve();
    }
    signal?.addEventListener("abort", done, { once: true });
  });
}

/** HEMIS/tashqi xatolar uchun qayta urinish siyosati (duck-typing: B2 `HemisError(code, status, retryable)`). */
export function retryPolicy(e: unknown): { permanent: boolean; minDelayMs: number } {
  if (e instanceof PermanentJobError) return { permanent: true, minDelayMs: 0 };
  if (e && typeof e === "object") {
    const o = e as { retryable?: unknown; code?: unknown; status?: unknown; retryAfterMs?: unknown };
    const ra = typeof o.retryAfterMs === "number" && o.retryAfterMs > 0 ? o.retryAfterMs : 0;
    if (o.code === "RATE_LIMITED" || o.code === "CIRCUIT_OPEN" || o.code === "CAPTCHA_REQUIRED" || o.status === 429) {
      return { permanent: false, minDelayMs: Math.max(60_000, ra) };
    }
    if (o.retryable === false) return { permanent: true, minDelayMs: 0 };
    if (ra) return { permanent: false, minDelayMs: ra };
  }
  return { permanent: false, minDelayMs: 0 };
}

export type RunOnceResult = { job: JobRow; outcome: "done" | "skipped" | "queued" | "failed" } | null;

/** Bitta ishni egallab bajaradi. Navbat bo'sh bo'lsa `null`. */
export async function runOnce(opts: WorkerOptions): Promise<RunOnceResult> {
  const log = opts.log ?? defaultLog;
  const job = await claimNext(opts.db, opts.workerId, registeredKinds());
  if (!job) return null;
  const def = getJobDefinition(job.kind);
  const t0 = Date.now();
  try {
    if (!def) throw new PermanentJobError(`unknown job kind: ${job.kind}`);
    if (def.flag) {
      const enabled = opts.isFlagEnabled ? await opts.isFlagEnabled(opts.db, def.flag) : false;
      if (!enabled) {
        await completeJob(opts.db, job, opts.workerId, { skipped: "feature_disabled", flag: def.flag });
        log("info", "job skipped (flag off)", { id: job.id, kind: job.kind, flag: def.flag });
        return { job, outcome: "skipped" };
      }
    }
    let payload: unknown = job.payload;
    if (def.parse) {
      try {
        payload = def.parse(job.payload);
      } catch (e) {
        throw new PermanentJobError(`invalid payload: ${sanitizeError(e)}`);
      }
    }
    const result = await def.handler(payload, {
      job,
      db: opts.db,
      workerId: opts.workerId,
      signal: opts.signal,
      log: (msg, extra) => log("info", msg, { id: job.id, kind: job.kind, ...(extra ?? {}) }),
    });
    await completeJob(opts.db, job, opts.workerId, result ?? null);
    log("info", "job done", { id: job.id, kind: job.kind, ms: Date.now() - t0, attempt: job.attempts });
    return { job, outcome: "done" };
  } catch (e) {
    const pol = retryPolicy(e);
    const status = await failJob(opts.db, job, opts.workerId, e, { ...pol, backoff: opts.backoff });
    log(status === "failed" ? "error" : "warn", "job error", {
      id: job.id,
      kind: job.kind,
      attempt: job.attempts,
      maxAttempts: job.maxAttempts,
      next: status,
      error: sanitizeError(e),
    });
    return { job, outcome: status === "failed" ? "failed" : "queued" };
  }
}

async function loadSchedule(opts: WorkerOptions, log: WorkerLogger): Promise<ScheduleEntry[]> {
  const out: ScheduleEntry[] = [...(opts.baseSchedule ?? DEFAULT_SCHEDULE)];
  for (const src of opts.scheduleSources ?? []) {
    try {
      out.push(...(await src(opts.db)));
    } catch (e) {
      log("warn", "schedule source failed", { error: sanitizeError(e) });
    }
  }
  // faqat shu worker biladigan turlar (handler yo'q ishni navbatga qo'ymaymiz)
  const known = new Set<string>(registeredKinds());
  return out.filter((e) => known.has(e.kind));
}

/** Asosiy sikl — `signal` abort bo'lguncha. */
export async function runWorker(opts: WorkerOptions): Promise<void> {
  const log = opts.log ?? defaultLog;
  const now = opts.now ?? (() => new Date());
  const pollMs = opts.pollMs ?? 2000;
  const staleMs = opts.staleMs ?? 30 * 60_000;
  const isPaused = opts.isPaused ?? envPaused;
  const sched: SchedulerState = createSchedulerState();
  let lastRecover = 0;
  log("info", "worker started", { workerId: opts.workerId, kinds: registeredKinds() });

  while (!opts.signal.aborted) {
    try {
      if (await isPaused(opts.db)) {
        await sleep(Math.max(pollMs, 10_000), opts.signal);
        continue;
      }
      const t = now();
      const r = await tickScheduler(opts.db, t, await loadSchedule(opts, log), sched);
      if (!r.skipped && (r.enqueued.length || r.deduped.length)) log("info", "scheduler tick", { ...r });
      if (t.getTime() - lastRecover > 5 * 60_000) {
        lastRecover = t.getTime();
        const n = await recoverStaleJobs(opts.db, staleMs);
        if (n) log("warn", "stale jobs recovered", { count: n });
      }
      const done = await runOnce(opts);
      if (!done) await sleep(pollMs, opts.signal);
    } catch (e) {
      log("error", "worker loop error", { error: sanitizeError(e) });
      await sleep(Math.max(pollMs, 5000), opts.signal);
    }
  }
  log("info", "worker stopped", { workerId: opts.workerId });
}
